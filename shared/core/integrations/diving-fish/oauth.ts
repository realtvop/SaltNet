import type { DivingFishAuth } from "./type";

/**
 * Diving Fish account authorization through the OAuth device flow, for a public client (no
 * client_secret). The requests go through a transport: the web app relays them through the SaltNet
 * backend, because `auth.diving-fish.com` sends no CORS headers; a Node caller can post to the
 * authorization server directly.
 */

export type DivingFishOAuthRequest =
    | { kind: "deviceAuthorize"; bindingLabel: string | null }
    | { kind: "deviceToken"; deviceCode: string }
    | { kind: "refresh"; refreshToken: string }
    | { kind: "revoke"; refreshToken: string };

/** The authorization server's HTTP status and JSON body, passed on unchanged. */
export interface DivingFishOAuthResponse {
    status: number;
    body: unknown;
}

export type DivingFishOAuthTransport = (
    request: DivingFishOAuthRequest
) => Promise<DivingFishOAuthResponse>;

export class DivingFishOAuthError extends Error {
    constructor(
        message: string,
        /** The OAuth `error` code, such as `invalid_grant`; empty when there was none. */
        readonly oauthError: string = ""
    ) {
        super(message);
    }
}

/** Access tokens count as expired this long before they really do. */
export const DIVING_FISH_EXPIRY_BUFFER_MS = 60_000;

export interface DivingFishDeviceAuthorization {
    deviceCode: string;
    userCode: string;
    verificationUri: string;
    /** The verification page with the code filled in; falls back to `verificationUri`. */
    verificationUriComplete: string;
    /** Epoch milliseconds when the device code expires. */
    expiresAt: number;
    /** Seconds to wait between polls. */
    interval: number;
}

export type DivingFishDevicePoll =
    | { status: "pending" }
    | { status: "slowDown" }
    | { status: "authorized"; auth: DivingFishAuth };

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null;
}

function nonEmptyString(value: unknown): string | null {
    return typeof value === "string" && value ? value : null;
}

function positiveNumber(value: unknown): number | null {
    return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
}

const OAUTH_ERROR_MESSAGES: Record<string, string> = {
    access_denied: "你在水鱼拒绝了授权",
    expired_token: "配对码已过期，请重新获取",
    invalid_grant: "水鱼授权已失效，请重新授权",
    invalid_client: "水鱼应用配置有误，请联系 SaltNet 维护者",
    invalid_scope: "水鱼应用的权限配置有误，请联系 SaltNet 维护者",
    consent_required: "需要在水鱼重新授权",
};

function oauthErrorOf(response: DivingFishOAuthResponse): DivingFishOAuthError {
    const body = isRecord(response.body) ? response.body : {};
    const code = nonEmptyString(body.error) ?? "";
    const description = nonEmptyString(body.error_description);
    const message =
        OAUTH_ERROR_MESSAGES[code] ??
        (response.status === 429
            ? "请求水鱼过于频繁，请稍后再试"
            : `水鱼授权失败：${description ?? (code || `HTTP ${response.status}`)}`);
    return new DivingFishOAuthError(message, code);
}

function readTokenResponse(
    response: DivingFishOAuthResponse,
    now: number,
    previous?: DivingFishAuth
): DivingFishAuth {
    const body = isRecord(response.body) ? response.body : {};
    const accessToken = nonEmptyString(body.access_token);
    const refreshToken = nonEmptyString(body.refresh_token);
    const expiresIn = positiveNumber(body.expires_in);
    if (!accessToken || !refreshToken || !expiresIn) {
        throw new DivingFishOAuthError("水鱼授权响应缺少有效的令牌，请重新授权");
    }
    return {
        accessToken,
        refreshToken,
        expiresAt: now + expiresIn * 1000,
        userId: nonEmptyString(body.sub) ?? previous?.userId ?? null,
        username: previous?.username ?? null,
    };
}

export async function startDivingFishDeviceAuthorization(
    transport: DivingFishOAuthTransport,
    bindingLabel: string | null,
    now: number = Date.now()
): Promise<DivingFishDeviceAuthorization> {
    const response = await transport({ kind: "deviceAuthorize", bindingLabel });
    if (response.status < 200 || response.status >= 300) throw oauthErrorOf(response);
    const body = isRecord(response.body) ? response.body : {};
    const deviceCode = nonEmptyString(body.device_code);
    const userCode = nonEmptyString(body.user_code);
    const verificationUri = nonEmptyString(body.verification_uri);
    const expiresIn = positiveNumber(body.expires_in);
    if (!deviceCode || !userCode || !verificationUri || !expiresIn) {
        throw new DivingFishOAuthError("水鱼返回的配对信息不完整，请重试");
    }
    return {
        deviceCode,
        userCode,
        verificationUri,
        verificationUriComplete: nonEmptyString(body.verification_uri_complete) ?? verificationUri,
        expiresAt: now + expiresIn * 1000,
        interval: positiveNumber(body.interval) ?? 5,
    };
}

/**
 * Polls once for the tokens of a device authorization. `pending` and `slowDown` mean poll again
 * (after `interval`, plus 5 seconds more for `slowDown`); every other failure is thrown.
 */
export async function pollDivingFishDeviceToken(
    transport: DivingFishOAuthTransport,
    deviceCode: string,
    now: () => number = Date.now
): Promise<DivingFishDevicePoll> {
    const response = await transport({ kind: "deviceToken", deviceCode });
    if (response.status >= 200 && response.status < 300) {
        return { status: "authorized", auth: readTokenResponse(response, now()) };
    }
    const error = oauthErrorOf(response);
    if (error.oauthError === "authorization_pending") return { status: "pending" };
    if (error.oauthError === "slow_down" || response.status === 429) {
        return { status: "slowDown" };
    }
    throw error;
}

/**
 * Exchanges the refresh token for a new pair. The old refresh token is void once this succeeds, so
 * save the result before anything else can read the old one.
 */
export async function refreshDivingFishAuth(
    transport: DivingFishOAuthTransport,
    auth: DivingFishAuth,
    now: () => number = Date.now
): Promise<DivingFishAuth> {
    const response = await transport({ kind: "refresh", refreshToken: auth.refreshToken });
    if (response.status < 200 || response.status >= 300) throw oauthErrorOf(response);
    return readTokenResponse(response, now(), auth);
}

/** Best effort: a failed revocation leaves a token that expires on its own. */
export async function revokeDivingFishAuth(
    transport: DivingFishOAuthTransport,
    auth: DivingFishAuth
): Promise<void> {
    await transport({ kind: "revoke", refreshToken: auth.refreshToken }).catch(() => undefined);
}

export function isDivingFishAccessTokenFresh(
    auth: DivingFishAuth | null | undefined,
    now: number = Date.now()
): auth is DivingFishAuth {
    return Boolean(auth?.accessToken) && auth!.expiresAt - DIVING_FISH_EXPIRY_BUFFER_MS > now;
}
