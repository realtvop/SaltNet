import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { User } from "@core/user/type";

const mocks = vi.hoisted(() => ({
    shared: { users: [] as User[], usersLoaded: Promise.resolve(), persistUsers: vi.fn() },
    confirm: vi.fn(),
    snackbar: vi.fn(),
    reset: vi.fn(),
}));
vi.mock("@/components/app/shared", () => ({ useShared: () => mocks.shared }));
vi.mock("@/components/app/router", () => ({ markDialogOpen: vi.fn(), markDialogClosed: vi.fn() }));
vi.mock("mdui", () => ({ confirm: mocks.confirm, snackbar: mocks.snackbar }));
vi.mock("@/components/data/user/scoreHistory", () => ({
    createUserUid: () => "created-user",
    deleteScoreHistoryForUser: vi.fn(),
    drainAndDiscardScoreHistoryForUser: vi.fn(),
    resetUserForNewIdentity: mocks.reset,
}));
vi.mock("@/components/data/user/update/updateUser", () => ({ cancelPendingUserUpdates: vi.fn() }));

import { completeLXNSOAuth, initLXNSOAuth } from "./oauth";
import { getLatestLXNSOAuthState, getLXNSOAuthTransaction } from "./oauthSession";

function storage(): Storage {
    const data = new Map<string, string>();
    return {
        get length() {
            return data.size;
        },
        key: index => [...data.keys()][index] ?? null,
        getItem: key => data.get(key) ?? null,
        setItem: (key, value) => {
            data.set(key, value);
        },
        removeItem: key => {
            data.delete(key);
        },
        clear: () => data.clear(),
    };
}
function user(uid: string): User {
    return {
        uid,
        divingFish: { name: null },
        inGame: { id: null },
        settings: { manuallyUpdate: false },
        data: { updateTime: null, name: null, rating: null },
        lxns: { id: null, name: null, auth: null },
    };
}
function tokenResponse(): Response {
    return new Response(
        JSON.stringify({
            access_token: `e30.${btoa(JSON.stringify({ id: 123, name: "test", exp: 2000000000 }))}.test`,
            refresh_token: "test-refresh",
            token_type: "Bearer",
            expires_in: 900,
        })
    );
}
async function start(index = 0) {
    return (await initLXNSOAuth(index)).state;
}

beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("VITE_LXNS_OAUTH_CLIENT_ID", "test-client");
    vi.stubGlobal("window", { localStorage: storage(), sessionStorage: storage(), crypto, btoa });
    vi.stubGlobal(
        "fetch",
        vi.fn().mockImplementation(async () => tokenResponse())
    );
    mocks.shared.users = [user("user-a"), user("user-b")];
    mocks.shared.persistUsers.mockResolvedValue(undefined);
    mocks.confirm.mockResolvedValue(undefined);
});
afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
});

describe("LXNS OAuth round trip", () => {
    it("waits for the new user to be persisted before returning the authorization URL", async () => {
        let release!: () => void;
        mocks.shared.persistUsers.mockReturnValueOnce(
            new Promise<void>(resolve => {
                release = resolve;
            })
        );
        let completed = false;
        const starting = initLXNSOAuth(0).then(authorization => {
            completed = true;
            return authorization;
        });
        await vi.waitFor(() => expect(mocks.shared.persistUsers).toHaveBeenCalled());
        expect(completed).toBe(false);
        expect(window.localStorage.length).toBe(0);
        release();
        const { url, state } = await starting;
        const params = new URL(url).searchParams;
        expect(params.get("code_challenge_method")).toBe("S256");
        expect(params.get("redirect_uri")).toBe("urn:ietf:wg:oauth:2.0:oob");
        expect(params.get("state")).toBe(state);
    });

    it("binds the original uid after user reordering", async () => {
        const state = await start();
        mocks.shared.users.reverse();
        await completeLXNSOAuth(state, " test-code\n");
        expect(mocks.shared.users.find(user => user.uid === "user-a")?.lxns?.id).toBe(123);
        expect(mocks.shared.users.find(user => user.uid === "user-b")?.lxns?.id).toBeNull();
        expect(getLXNSOAuthTransaction(state)).toBeNull();
        expect(mocks.shared.persistUsers).toHaveBeenCalledTimes(2);
    });

    it("sends the pasted code with the original client even if configuration changes", async () => {
        const state = await start();
        vi.stubEnv("VITE_LXNS_OAUTH_CLIENT_ID", "other-client");
        await completeLXNSOAuth(state, "test-code");
        const body = new URLSearchParams(vi.mocked(fetch).mock.calls[0][1]!.body as string);
        expect(body.get("client_id")).toBe("test-client");
        expect(body.get("code")).toBe("test-code");
        expect(body.get("redirect_uri")).toBe("urn:ietf:wg:oauth:2.0:oob");
    });

    it("rejects an unknown authorization and keeps the others", async () => {
        const first = await start();
        const second = await start(1);
        await expect(completeLXNSOAuth("x".repeat(86), "test-code")).rejects.toThrow("已过期");
        expect(getLXNSOAuthTransaction(first)).not.toBeNull();
        expect(getLXNSOAuthTransaction(second)).not.toBeNull();
        expect(fetch).not.toHaveBeenCalled();
    });

    it("asks for the code again when nothing usable was pasted", async () => {
        const state = await start();
        await expect(completeLXNSOAuth(state, " ")).rejects.toThrow("请粘贴落雪显示的授权码");
        expect(fetch).not.toHaveBeenCalled();
        expect(getLXNSOAuthTransaction(state)).not.toBeNull();
    });

    it("can be retried after a network failure", async () => {
        const state = await start();
        vi.mocked(fetch).mockRejectedValueOnce(new TypeError("Failed to fetch"));
        await expect(completeLXNSOAuth(state, "test-code")).rejects.toThrow("Failed to fetch");
        await completeLXNSOAuth(getLatestLXNSOAuthState()!, "test-code");
        expect(fetch).toHaveBeenCalledTimes(2);
        expect(getLXNSOAuthTransaction(state)).toBeNull();
    });

    it("deduplicates simultaneous completion of the same authorization", async () => {
        const state = await start();
        const first = completeLXNSOAuth(state, "test-code");
        const second = completeLXNSOAuth(state, "test-code");
        expect(first).toBe(second);
        await Promise.all([first, second]);
        expect(fetch).toHaveBeenCalledTimes(1);
    });

    it("reuses an exchanged token when saving the user fails, without redeeming the code again", async () => {
        const state = await start();
        mocks.shared.persistUsers.mockRejectedValueOnce(
            new Error("storage temporarily unavailable")
        );
        await expect(completeLXNSOAuth(state, "test-code")).rejects.toThrow(
            "storage temporarily unavailable"
        );
        expect(getLXNSOAuthTransaction(state)?.token?.auth.refreshToken).toBe("test-refresh");
        await completeLXNSOAuth(getLatestLXNSOAuthState()!, "test-code");
        expect(fetch).toHaveBeenCalledTimes(1);
        expect(getLXNSOAuthTransaction(state)).toBeNull();
    });

    it("rejects a removed user instead of binding another user at the old index", async () => {
        const state = await start();
        mocks.shared.users.shift();
        await expect(completeLXNSOAuth(state, "test-code")).rejects.toThrow("已被删除");
        expect(fetch).not.toHaveBeenCalled();
        expect(mocks.shared.users[0].lxns?.id).toBeNull();
    });

    it("lets the user paste again after LXNS rejects the code", async () => {
        const state = await start();
        vi.mocked(fetch).mockResolvedValueOnce(
            new Response(JSON.stringify({ error: "invalid_grant" }), { status: 400 })
        );
        await expect(completeLXNSOAuth(state, "wrong-code")).rejects.toThrow("授权码无效或已过期");
        await completeLXNSOAuth(state, "test-code");
        expect(mocks.shared.users[0].lxns?.id).toBe(123);
    });

    it("does not change identity if the user cancels the confirmation", async () => {
        mocks.shared.users[0].lxns!.id = 456;
        const state = await start();
        mocks.confirm.mockRejectedValueOnce(new Error("cancel"));
        await expect(completeLXNSOAuth(state, "test-code")).rejects.toThrow("已取消");
        expect(mocks.shared.users[0].lxns?.id).toBe(456);
        expect(mocks.reset).not.toHaveBeenCalled();
        expect(getLXNSOAuthTransaction(state)).toBeNull();
    });
});
