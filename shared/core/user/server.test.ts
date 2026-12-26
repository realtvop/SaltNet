import type { User } from "./type";
import { describe, expect, it } from "vitest";
import { chooseSyncSource } from "../sync/sync";
import { getUserServer } from "./type";

function user(server?: string): User {
    return { server, inGame: { enabled: true }, divingFish: {}, data: {} } as unknown as User;
}

describe("the server of a user", () => {
    it("is the CN server unless a known one is stored", () => {
        expect(getUserServer(null)).toBe("cn");
        expect(getUserServer(user())).toBe("cn");
        expect(getUserServer(user("other"))).toBe("cn");
        expect(getUserServer(user("intl"))).toBe("intl");
    });

    it("keeps CN score sources away from users on other servers", () => {
        expect(chooseSyncSource(user())).toBe("inGame");
        expect(chooseSyncSource(user("intl"))).toBeNull();
    });
});
