import type { DivingFishOAuthRequest, DivingFishOAuthResponse } from "./oauth";
import type { DivingFishAuth } from "./type";
import { describe, expect, it } from "vitest";
import {
    DivingFishOAuthError,
    isDivingFishAccessTokenFresh,
    pollDivingFishDeviceToken,
    refreshDivingFishAuth,
    revokeDivingFishAuth,
    startDivingFishDeviceAuthorization,
} from "./oauth";

function transportReturning(...responses: DivingFishOAuthResponse[]) {
    const requests: DivingFishOAuthRequest[] = [];
    const transport = async (request: DivingFishOAuthRequest) => {
        requests.push(request);
        const response = responses.shift();
        if (!response) throw new Error("unexpected request");
        return response;
    };
    return { transport, requests };
}

const AUTH: DivingFishAuth = {
    accessToken: "old-access",
    refreshToken: "old-refresh",
    expiresAt: 0,
    userId: "42",
    username: "df-user",
};

describe("startDivingFishDeviceAuthorization", () => {
    it("reads the device authorization", async () => {
        const { transport, requests } = transportReturning({
            status: 200,
            body: {
                device_code: "device",
                user_code: "ABCD-EFGH",
                verification_uri: "https://auth.diving-fish.com/device",
                verification_uri_complete:
                    "https://auth.diving-fish.com/device?user_code=ABCD-EFGH",
                expires_in: 600,
                interval: 5,
            },
        });

        const result = await startDivingFishDeviceAuthorization(transport, "SaltNet · 玩家", 1000);

        expect(requests).toEqual([{ kind: "deviceAuthorize", bindingLabel: "SaltNet · 玩家" }]);
        expect(result).toEqual({
            deviceCode: "device",
            userCode: "ABCD-EFGH",
            verificationUri: "https://auth.diving-fish.com/device",
            verificationUriComplete: "https://auth.diving-fish.com/device?user_code=ABCD-EFGH",
            expiresAt: 601_000,
            interval: 5,
        });
    });

    it("falls back to the plain verification page and a 5 second interval", async () => {
        const { transport } = transportReturning({
            status: 200,
            body: {
                device_code: "d",
                user_code: "u",
                verification_uri: "https://v",
                expires_in: 60,
            },
        });
        const result = await startDivingFishDeviceAuthorization(transport, null, 0);
        expect(result.verificationUriComplete).toBe("https://v");
        expect(result.interval).toBe(5);
    });

    it("rejects an incomplete answer and passes on OAuth errors", async () => {
        const { transport } = transportReturning(
            { status: 200, body: { device_code: "d" } },
            { status: 400, body: { error: "invalid_scope" } }
        );
        await expect(startDivingFishDeviceAuthorization(transport, null)).rejects.toThrow(
            "水鱼返回的配对信息不完整，请重试"
        );
        await expect(startDivingFishDeviceAuthorization(transport, null)).rejects.toMatchObject({
            oauthError: "invalid_scope",
        });
    });
});

describe("pollDivingFishDeviceToken", () => {
    it("keeps polling while the user has not answered", async () => {
        const { transport, requests } = transportReturning(
            { status: 400, body: { error: "authorization_pending" } },
            { status: 400, body: { error: "slow_down" } },
            { status: 429, body: {} }
        );
        expect(await pollDivingFishDeviceToken(transport, "device")).toEqual({
            status: "pending",
        });
        expect(await pollDivingFishDeviceToken(transport, "device")).toEqual({
            status: "slowDown",
        });
        expect(await pollDivingFishDeviceToken(transport, "device")).toEqual({
            status: "slowDown",
        });
        expect(requests[0]).toEqual({ kind: "deviceToken", deviceCode: "device" });
    });

    it("returns the authorization once granted", async () => {
        const { transport } = transportReturning({
            status: 200,
            body: {
                access_token: "access",
                refresh_token: "refresh",
                expires_in: 900,
                token_type: "Bearer",
                sub: "42",
            },
        });
        expect(await pollDivingFishDeviceToken(transport, "device", () => 1000)).toEqual({
            status: "authorized",
            auth: {
                accessToken: "access",
                refreshToken: "refresh",
                expiresAt: 901_000,
                userId: "42",
                username: null,
            },
        });
    });

    it("throws a readable error when the user refuses or the code expires", async () => {
        const { transport } = transportReturning(
            { status: 400, body: { error: "access_denied" } },
            { status: 400, body: { error: "expired_token" } }
        );
        await expect(pollDivingFishDeviceToken(transport, "d")).rejects.toThrow(
            "你在水鱼拒绝了授权"
        );
        await expect(pollDivingFishDeviceToken(transport, "d")).rejects.toThrow(
            "配对码已过期，请重新获取"
        );
    });
});

describe("refreshDivingFishAuth", () => {
    it("rotates both tokens and keeps the account details", async () => {
        const { transport, requests } = transportReturning({
            status: 200,
            body: { access_token: "new-access", refresh_token: "new-refresh", expires_in: 900 },
        });
        expect(await refreshDivingFishAuth(transport, AUTH, () => 0)).toEqual({
            accessToken: "new-access",
            refreshToken: "new-refresh",
            expiresAt: 900_000,
            userId: "42",
            username: "df-user",
        });
        expect(requests).toEqual([{ kind: "refresh", refreshToken: "old-refresh" }]);
    });

    it("reports invalid_grant so the caller can drop the authorization", async () => {
        const { transport } = transportReturning({
            status: 400,
            body: { error: "invalid_grant" },
        });
        const error = await refreshDivingFishAuth(transport, AUTH).catch(e => e);
        expect(error).toBeInstanceOf(DivingFishOAuthError);
        expect(error.oauthError).toBe("invalid_grant");
    });

    it("rejects a response without a new refresh token", async () => {
        const { transport } = transportReturning({
            status: 200,
            body: { access_token: "a", expires_in: 900 },
        });
        await expect(refreshDivingFishAuth(transport, AUTH)).rejects.toThrow(
            "水鱼授权响应缺少有效的令牌，请重新授权"
        );
    });
});

describe("revokeDivingFishAuth", () => {
    it("sends the refresh token and ignores failures", async () => {
        const requests: DivingFishOAuthRequest[] = [];
        await revokeDivingFishAuth(async request => {
            requests.push(request);
            throw new Error("offline");
        }, AUTH);
        expect(requests).toEqual([{ kind: "revoke", refreshToken: "old-refresh" }]);
    });
});

describe("isDivingFishAccessTokenFresh", () => {
    it("treats tokens within a minute of expiry as stale", () => {
        expect(isDivingFishAccessTokenFresh({ ...AUTH, expiresAt: 120_000 }, 0)).toBe(true);
        expect(isDivingFishAccessTokenFresh({ ...AUTH, expiresAt: 60_000 }, 0)).toBe(false);
        expect(isDivingFishAccessTokenFresh(null, 0)).toBe(false);
    });
});
