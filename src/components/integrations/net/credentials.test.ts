import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { User } from "@core/user/type";

const mocks = vi.hoisted(() => ({ getItem: vi.fn(), setItem: vi.fn() }));
vi.mock("localforage", () => ({ default: mocks }));

const SAVED = { sid: "player", password: "secret" };

function user(uid: string, server: User["server"] = "intl"): User {
    return {
        uid,
        server,
        divingFish: { name: null },
        inGame: { id: null },
        settings: { manuallyUpdate: false },
        data: { updateTime: null, name: null, rating: null },
    };
}

async function load(stored: Record<string, typeof SAVED> | null = null) {
    mocks.getItem.mockResolvedValue(stored);
    const credentials = await import("./credentials");
    await credentials.segaIdsLoaded;
    return credentials;
}

beforeEach(() => {
    vi.resetModules();
    vi.stubEnv("VITE_NET_RELAY_URL", "http://localhost:8788");
    mocks.setItem.mockReset().mockResolvedValue(undefined);
});
afterEach(() => vi.unstubAllEnvs());

describe("saved SEGA IDs", () => {
    it("are stored under the user's uid and leave the user untouched", async () => {
        const { getSegaId, setSegaId, usesSegaId } = await load();
        const player = user("a");
        expect(usesSegaId(player)).toBe(false);
        await setSegaId("a", { ...SAVED });
        expect(getSegaId(player)).toEqual(SAVED);
        expect(usesSegaId(player)).toBe(true);
        expect(mocks.setItem).toHaveBeenCalledWith("segaIdCredentials", { a: SAVED });
        expect(JSON.stringify(player)).not.toContain(SAVED.password);
    });

    it("are forgotten when cleared", async () => {
        const { getSegaId, setSegaId } = await load({ a: SAVED });
        await setSegaId("a", null);
        expect(getSegaId(user("a"))).toBeNull();
        expect(mocks.setItem).toHaveBeenLastCalledWith("segaIdCredentials", {});
    });

    it("are forgotten with their user", async () => {
        const { getSegaId, keepSegaIdsOf } = await load({ a: SAVED, b: SAVED });
        await keepSegaIdsOf([user("b")]);
        expect(getSegaId(user("a"))).toBeNull();
        expect(mocks.setItem).toHaveBeenCalledWith("segaIdCredentials", { b: SAVED });
    });

    it("are used only for international users in a build with the relay", async () => {
        const { usesSegaId } = await load({ a: SAVED });
        expect(usesSegaId(user("a"))).toBe(true);
        expect(usesSegaId(user("a", "cn"))).toBe(false);
        vi.stubEnv("VITE_NET_RELAY_URL", "");
        vi.resetModules();
        expect((await load({ a: SAVED })).usesSegaId(user("a"))).toBe(false);
    });
});
