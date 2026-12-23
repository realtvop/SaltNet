import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
    getLatestLXNSOAuthState,
    getLXNSOAuthTransaction,
    LXNS_OAUTH_LIFETIME,
    storeLXNSOAuthTransaction,
    type LXNSOAuthTransaction,
} from "./oauthSession";

function createStorage(): Storage {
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

const state = "a".repeat(86);
const otherState = "b".repeat(86);
function transaction(): LXNSOAuthTransaction {
    return {
        userUid: "user-a",
        codeVerifier: "v".repeat(86),
        clientId: "test-client",
        expiresAt: Date.now() + LXNS_OAUTH_LIFETIME,
    };
}

beforeEach(() => {
    vi.stubGlobal("window", { localStorage: createStorage(), sessionStorage: createStorage() });
});
afterEach(() => vi.unstubAllGlobals());

describe("OAuth transaction storage", () => {
    it("survives replacement of the tab's session storage", () => {
        storeLXNSOAuthTransaction(state, transaction());
        Object.assign(window, { sessionStorage: createStorage() });
        expect(getLXNSOAuthTransaction(state)?.userUid).toBe("user-a");
    });

    it("does not remove a newer request for an unknown state", () => {
        storeLXNSOAuthTransaction(state, transaction());
        expect(getLXNSOAuthTransaction(otherState)).toBeNull();
        expect(getLXNSOAuthTransaction(state)).not.toBeNull();
    });

    it("expires one transaction without removing another", () => {
        storeLXNSOAuthTransaction(state, { ...transaction(), expiresAt: Date.now() - 1 });
        storeLXNSOAuthTransaction(otherState, transaction());
        expect(getLXNSOAuthTransaction(state)).toBeNull();
        expect(getLXNSOAuthTransaction(otherState)).not.toBeNull();
        expect(window.localStorage.length).toBe(1);
    });

    it("discards corrupt storage", () => {
        window.localStorage.setItem(`saltnet:lxns:oauth:${state}`, "not json");
        expect(getLatestLXNSOAuthState()).toBeNull();
        expect(window.localStorage.length).toBe(0);
    });

    it("finds the newest unfinished authorization, also after its code was exchanged", () => {
        storeLXNSOAuthTransaction(otherState, {
            ...transaction(),
            expiresAt: Date.now() + LXNS_OAUTH_LIFETIME - 1000,
        });
        expect(getLatestLXNSOAuthState()).toBe(otherState);
        storeLXNSOAuthTransaction(state, {
            ...transaction(),
            token: {
                auth: { accessToken: "a", refreshToken: "r", tokenType: "Bearer" },
                expiresAt: 1,
            },
        });
        expect(getLatestLXNSOAuthState()).toBe(state);
    });
});
