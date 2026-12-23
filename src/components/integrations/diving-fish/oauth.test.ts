import type { DivingFishAuth } from "@core/integrations/diving-fish/type";
import type { User } from "@core/user/type";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const storage = vi.hoisted(() => ({ users: null as User[] | null }));
vi.mock("localforage", () => ({
    default: { getItem: vi.fn(async () => storage.users) },
}));

const { backendDivingFishTransport, ensureFreshDivingFishAuth } = await import("./oauth");

const STALE: DivingFishAuth = {
    accessToken: "stale-access",
    refreshToken: "refresh-1",
    expiresAt: 0,
    userId: "42",
    username: "df-user",
};

function user(auth: DivingFishAuth | null = STALE): User {
    return {
        uid: "user-a",
        divingFish: { name: null, auth },
        inGame: { id: null },
        settings: { manuallyUpdate: false },
        data: { updateTime: null, name: null, rating: null },
    };
}

function jsonResponse(body: unknown, status = 200) {
    return new Response(JSON.stringify(body), { status });
}

beforeEach(() => {
    vi.stubEnv("VITE_API_URL", "https://primary.test");
    vi.stubEnv("VITE_API_FALLBACK_URL", "https://fallback.test");
    storage.users = null;
});

afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
});

describe("backendDivingFishTransport", () => {
    it("posts to the relay route and passes the answer through", async () => {
        const fetch = vi.fn().mockResolvedValue(jsonResponse({ error: "slow_down" }, 400));
        vi.stubGlobal("fetch", fetch);

        const result = await backendDivingFishTransport({ kind: "deviceToken", deviceCode: "d" });

        expect(result).toEqual({ status: 400, body: { error: "slow_down" } });
        expect(fetch).toHaveBeenCalledTimes(1);
        expect(fetch).toHaveBeenCalledWith("https://primary.test/divingFishDeviceToken", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ deviceCode: "d" }),
        });
    });

    it("tries the fallback address only when the primary one gave no answer", async () => {
        const fetch = vi
            .fn()
            .mockRejectedValueOnce(new TypeError("offline"))
            .mockResolvedValueOnce(jsonResponse({ device_code: "d" }));
        vi.stubGlobal("fetch", fetch);

        await backendDivingFishTransport({ kind: "deviceAuthorize", bindingLabel: null });

        expect(fetch.mock.calls.map(call => call[0])).toEqual([
            "https://primary.test/divingFishDeviceAuthorize",
            "https://fallback.test/divingFishDeviceAuthorize",
        ]);
    });

    it("never sends a refresh token a second time", async () => {
        const fetch = vi.fn().mockRejectedValue(new TypeError("offline"));
        vi.stubGlobal("fetch", fetch);

        await expect(
            backendDivingFishTransport({ kind: "refresh", refreshToken: "refresh-1" })
        ).rejects.toThrow("连接 SaltNet 服务失败，请稍后重试");
        expect(fetch).toHaveBeenCalledTimes(1);
    });
});

describe("ensureFreshDivingFishAuth", () => {
    it("leaves a fresh token alone", async () => {
        const fetch = vi.fn();
        vi.stubGlobal("fetch", fetch);
        const target = user({ ...STALE, expiresAt: Date.now() + 10 * 60_000 });

        await ensureFreshDivingFishAuth(target, vi.fn());

        expect(fetch).not.toHaveBeenCalled();
    });

    it("refreshes once for concurrent callers and saves the new pair", async () => {
        const fetch = vi.fn().mockResolvedValue(
            jsonResponse({
                access_token: "access-2",
                refresh_token: "refresh-2",
                expires_in: 900,
            })
        );
        vi.stubGlobal("fetch", fetch);
        const persist = vi.fn(async () => undefined);
        const target = user();

        await Promise.all([
            ensureFreshDivingFishAuth(target, persist),
            ensureFreshDivingFishAuth(target, persist),
        ]);

        expect(fetch).toHaveBeenCalledTimes(1);
        expect(JSON.parse(fetch.mock.calls[0]![1].body)).toEqual({ refreshToken: "refresh-1" });
        expect(target.divingFish.auth).toMatchObject({
            accessToken: "access-2",
            refreshToken: "refresh-2",
            userId: "42",
            username: "df-user",
        });
        expect(persist).toHaveBeenCalledTimes(1);
    });

    it("adopts a pair another tab already rotated instead of replaying the old one", async () => {
        const fetch = vi.fn();
        vi.stubGlobal("fetch", fetch);
        const rotated = {
            ...STALE,
            accessToken: "other-tab-access",
            refreshToken: "refresh-2",
            expiresAt: Date.now() + 10 * 60_000,
        };
        storage.users = [user(rotated)];
        const target = user();

        await ensureFreshDivingFishAuth(target, vi.fn());

        expect(fetch).not.toHaveBeenCalled();
        expect(target.divingFish.auth).toEqual(rotated);
    });

    it("drops an authorization Diving Fish no longer accepts", async () => {
        vi.stubGlobal(
            "fetch",
            vi.fn().mockResolvedValue(jsonResponse({ error: "invalid_grant" }, 400))
        );
        const persist = vi.fn(async () => undefined);
        const target = user();

        await expect(ensureFreshDivingFishAuth(target, persist)).rejects.toThrow(
            "水鱼授权已失效，请重新授权"
        );
        expect(target.divingFish.auth).toBeNull();
        expect(persist).toHaveBeenCalledTimes(1);
    });
});
