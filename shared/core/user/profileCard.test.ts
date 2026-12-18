import type { UserInfo } from "./inGame";
import type { User } from "./type";
import { describe, expect, it } from "vitest";
import { getProfileCardData } from "./profileCard";

function makeUser(info: Partial<UserInfo> | undefined, data: Partial<User["data"]> = {}): User {
    return {
        divingFish: { name: null },
        inGame: { id: 1 },
        settings: { manuallyUpdate: false },
        data: {
            updateTime: 1,
            name: "ＰＬＡＹＥＲ",
            rating: 15000,
            info: info as UserInfo | undefined,
            ...data,
        },
    };
}

const equipped = { iconId: 1, nameplateId: 2, trophyId: 3, frameId: 4 };

describe("getProfileCardData", () => {
    it("returns the name, rating and equipped ids", () => {
        expect(getProfileCardData(makeUser(equipped))).toEqual({
            name: "ＰＬＡＹＥＲ",
            rating: 15000,
            iconId: 1,
            plateId: 2,
            titleId: 3,
            frameId: 4,
        });
    });

    it("does not need the partner", () => {
        expect(getProfileCardData(makeUser({ ...equipped, partnerId: undefined }))).not.toBeNull();
    });

    it("returns null when any equipped id is missing or invalid", () => {
        for (const field of ["iconId", "nameplateId", "trophyId", "frameId"] as const) {
            for (const value of [undefined, null, 0, -1, 1.5, "2"]) {
                const info = { ...equipped, [field]: value } as unknown as Partial<UserInfo>;
                expect(getProfileCardData(makeUser(info)), `${field}=${value}`).toBeNull();
            }
        }
    });

    it("returns null without info, a name or a rating", () => {
        expect(getProfileCardData(undefined)).toBeNull();
        expect(getProfileCardData(makeUser(undefined))).toBeNull();
        expect(getProfileCardData(makeUser(equipped, { name: null }))).toBeNull();
        expect(getProfileCardData(makeUser(equipped, { name: "  " }))).toBeNull();
        expect(getProfileCardData(makeUser(equipped, { rating: null }))).toBeNull();
        expect(getProfileCardData(makeUser(equipped, { rating: Number.NaN }))).toBeNull();
    });
});
