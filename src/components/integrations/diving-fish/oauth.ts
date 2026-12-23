import type {
    DivingFishDeviceAuthorization,
    DivingFishDevicePoll,
    DivingFishOAuthRequest,
    DivingFishOAuthResponse,
    DivingFishOAuthTransport,
} from "@core/integrations/diving-fish/oauth";
import type { DivingFishAuth } from "@core/integrations/diving-fish/type";
import type { User } from "@core/user/type";
import {
    DivingFishOAuthError,
    isDivingFishAccessTokenFresh,
    pollDivingFishDeviceToken,
    refreshDivingFishAuth,
    revokeDivingFishAuth,
    startDivingFishDeviceAuthorization,
} from "@core/integrations/diving-fish/oauth";
import { SaltAPIEndpoints } from "@core/integrations/saltnet/client";
import localForage from "localforage";

export { DivingFishOAuthError };
export type { DivingFishDeviceAuthorization, DivingFishDevicePoll };

const ENDPOINTS: Record<DivingFishOAuthRequest["kind"], SaltAPIEndpoints> = {
    deviceAuthorize: SaltAPIEndpoints.DivingFishDeviceAuthorize,
    deviceToken: SaltAPIEndpoints.DivingFishDeviceToken,
    refresh: SaltAPIEndpoints.DivingFishRefreshToken,
    revoke: SaltAPIEndpoints.DivingFishRevoke,
};

function requestBody(request: DivingFishOAuthRequest): Record<string, string | null> {
    switch (request.kind) {
        case "deviceAuthorize":
            return { bindingLabel: request.bindingLabel };
        case "deviceToken":
            return { deviceCode: request.deviceCode };
        case "refresh":
        case "revoke":
            return { refreshToken: request.refreshToken };
    }
}

async function post(baseUrl: string, request: DivingFishOAuthRequest): Promise<Response> {
    return fetch(`${baseUrl}/${ENDPOINTS[request.kind]}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(requestBody(request)),
    });
}

/**
 * Relays the request through the SaltNet backend, because `auth.diving-fish.com` sends no CORS
 * headers. Any HTTP answer is returned as it is, OAuth errors included. Only a request that never
 * got an answer goes to the fallback address, and never a refresh: the backend may have spent the
 * refresh token already, and replaying a spent one revokes the authorization.
 */
export const backendDivingFishTransport: DivingFishOAuthTransport = async request => {
    const primary = import.meta.env.VITE_API_URL;
    const fallback = import.meta.env.VITE_API_FALLBACK_URL;
    let response: Response;
    try {
        response = await post(primary, request);
    } catch {
        if (request.kind === "refresh" || !fallback || fallback === primary) {
            throw new DivingFishOAuthError("连接 SaltNet 服务失败，请稍后重试");
        }
        response = await post(fallback, request).catch(() => {
            throw new DivingFishOAuthError("连接 SaltNet 服务失败，请稍后重试");
        });
    }
    const body: unknown = await response.json().catch(() => ({}));
    return { status: response.status, body } satisfies DivingFishOAuthResponse;
};

export function startDivingFishPairing(
    bindingLabel: string | null
): Promise<DivingFishDeviceAuthorization> {
    return startDivingFishDeviceAuthorization(backendDivingFishTransport, bindingLabel);
}

export function pollDivingFishPairing(deviceCode: string): Promise<DivingFishDevicePoll> {
    return pollDivingFishDeviceToken(backendDivingFishTransport, deviceCode);
}

export function revokeDivingFishPairing(auth: DivingFishAuth): Promise<void> {
    return revokeDivingFishAuth(backendDivingFishTransport, auth);
}

async function readStoredAuth(uid: string): Promise<DivingFishAuth | null> {
    try {
        const users = await localForage.getItem<User[]>("users");
        return users?.find(user => user.uid === uid)?.divingFish?.auth ?? null;
    } catch {
        return null;
    }
}

async function withRefreshLock<T>(uid: string, task: () => Promise<T>): Promise<T> {
    // Web Locks span tabs and workers; browsers without them still share the in-tab promise.
    if (typeof navigator !== "undefined" && navigator.locks?.request) {
        return navigator.locks.request(`saltnet:diving-fish-refresh:${uid}`, task);
    }
    return task();
}

const refreshes = new Map<string, Promise<void>>();

/**
 * Makes sure `user.divingFish.auth` holds an access token that is good for a while, refreshing it
 * if needed and saving the result through `persist`. Refreshes of one user never overlap, within a
 * tab or across tabs, and a token another tab already rotated is adopted instead of refreshed. An
 * authorization Diving Fish no longer accepts is removed; that error is thrown so the caller can
 * tell the user.
 */
export function ensureFreshDivingFishAuth(user: User, persist: () => Promise<void>): Promise<void> {
    if (!user.uid || !user.divingFish?.auth || isDivingFishAccessTokenFresh(user.divingFish.auth)) {
        return Promise.resolve();
    }
    const uid = user.uid;
    const running = refreshes.get(uid);
    if (running) return running;
    const refresh = withRefreshLock(uid, async () => {
        const current = user.divingFish.auth;
        if (!current) return;
        const stored = await readStoredAuth(uid);
        if (stored && stored.refreshToken !== current.refreshToken) {
            // Another tab rotated it; the stored pair is the only one still valid.
            user.divingFish.auth = { ...stored, username: stored.username ?? current.username };
            if (isDivingFishAccessTokenFresh(user.divingFish.auth)) return;
        }
        const latest = user.divingFish.auth!;
        try {
            user.divingFish.auth = await refreshDivingFishAuth(backendDivingFishTransport, latest);
        } catch (error) {
            if (error instanceof DivingFishOAuthError && error.oauthError === "invalid_grant") {
                user.divingFish.auth = null;
                await persist();
            }
            throw error;
        }
        await persist();
    }).finally(() => refreshes.delete(uid));
    refreshes.set(uid, refresh);
    return refresh;
}
