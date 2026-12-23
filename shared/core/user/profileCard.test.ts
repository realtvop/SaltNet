import type { UserInfo, UserItem } from "./inGame";
import type { User } from "./type";
import { describe, expect, it } from "vitest";
import { CollectionKind } from "../collection/type";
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

const equipped = { iconId: 101, nameplateId: 102, trophyId: 103, frameId: 104 };

function ownedItems(kind: CollectionKind, ids: number[]): UserItem[] {
    return ids.map(itemId => ({ itemKind: kind, itemId, stock: 1, isValid: true }));
}

function itemsOf(lists: Partial<Record<CollectionKind, number[]>>): UserItem[][] {
    const items: Record<number, UserItem[]> = {};
    for (const [kind, ids] of Object.entries(lists))
        items[Number(kind)] = ownedItems(Number(kind) as CollectionKind, ids);
    return items as unknown as UserItem[][];
}

describe("getProfileCardData", () => {
    it("returns the name, rating and equipped ids", () => {
        expect(getProfileCardData(makeUser(equipped))).toEqual({
            name: "ＰＬＡＹＥＲ",
            rating: 15000,
            iconId: 101,
            plateId: 102,
            titleId: 103,
            frameId: 104,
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

    describe("random equipment", () => {
        const items = itemsOf({
            [CollectionKind.Icon]: [10, 11, 12],
            [CollectionKind.Plate]: [21, 22, 23],
            [CollectionKind.Title]: [31, 32],
            [CollectionKind.Frame]: [41],
        });

        it("draws from the owned collections of each kind", () => {
            const user = makeUser(
                { iconId: 2, nameplateId: 2, trophyId: 2, frameId: 2 },
                { items }
            );
            const first = getProfileCardData(user, { random: () => 0 });
            expect(first).toMatchObject({ iconId: 11, plateId: 21, titleId: 31, frameId: 41 });
            const last = getProfileCardData(user, { random: () => 0.999 });
            expect(last).toMatchObject({ iconId: 12, plateId: 23, titleId: 32, frameId: 41 });
        });

        it("never draws icon 10 and only draws what can be shown", () => {
            const user = makeUser({ ...equipped, iconId: 2, nameplateId: 2 }, { items });
            const card = getProfileCardData(user, {
                random: () => 0,
                isKnown: (kind, id) => kind !== CollectionKind.Plate || id === 23,
            });
            expect(card).toMatchObject({ iconId: 11, plateId: 23 });
        });

        it("draws from the owned favorites and falls back to the default without any", () => {
            const favorites = { [CollectionKind.Plate]: [22, 99], [CollectionKind.Title]: [99] };
            const user = makeUser(
                { ...equipped, nameplateId: 3, trophyId: 3 },
                { items, favorites }
            );
            expect(getProfileCardData(user, { random: () => 0.9 })).toMatchObject({
                plateId: 22,
                titleId: 1,
            });
        });

        it("draws each kind with its own number", () => {
            const user = makeUser(
                { iconId: 2, nameplateId: 2, trophyId: 2, frameId: 2 },
                { items }
            );
            const card = getProfileCardData(user, {
                random: kind => (kind === CollectionKind.Plate ? 0.5 : 0),
            });
            expect(card).toMatchObject({ iconId: 11, plateId: 22, titleId: 31 });
        });

        it("returns null when the lists a draw needs were never synced", () => {
            expect(getProfileCardData(makeUser({ ...equipped, iconId: 2 }))).toBeNull();
            expect(getProfileCardData(makeUser({ ...equipped, frameId: 3 }, { items }))).toBeNull();
        });

        it("draws the same until the next sync by default", () => {
            const many = itemsOf({
                [CollectionKind.Icon]: [],
                [CollectionKind.Plate]: [],
                [CollectionKind.Title]: Array.from({ length: 50 }, (_, index) => index + 11),
                [CollectionKind.Frame]: [],
            });
            const draw = (updateTime: number) =>
                getProfileCardData(
                    makeUser({ ...equipped, trophyId: 2 }, { items: many, updateTime })
                )?.titleId;
            expect(draw(1)).toBe(draw(1));
            const draws = new Set(Array.from({ length: 20 }, (_, index) => draw(index + 1)));
            expect(draws.size).toBeGreaterThan(1);
        });
    });
});
