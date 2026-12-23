import type { UserMap } from "../user/inGame";
import type { MapArea, MapCatalog } from "./type";
import { describe, expect, it } from "vitest";
import catalogJson from "./maps.json";
import {
    formatMapDistance,
    getMapDistancePercent,
    getMapProgress,
    getMapVersionName,
    groupMaps,
    hasMapData,
    isMapStarted,
} from "./progress";

function area(id: number, islandId: number, distances: number[], name = `区域${id}`): MapArea {
    return {
        id,
        name,
        islandId,
        isCollabo: false,
        isInfinity: false,
        rewards: distances.map((distance, index) => ({
            distance,
            type: "title",
            name: `奖励${id}-${index}`,
            id: id * 100 + index,
        })),
    };
}

function userMap(mapId: number, distance: number, extra: Partial<UserMap> = {}): UserMap {
    return { mapId, distance, isLock: false, isClear: false, isComplete: false, ...extra };
}

describe("getMapProgress", () => {
    const tenStops = area(1, 1, [0, 10_000, 30_000, 70_000, 150_000]);

    it("measures progress by distance along the whole area", () => {
        const progress = getMapProgress(tenStops, userMap(1, 50_000));
        expect(progress.obtained).toBe(3);
        expect(progress.next?.distance).toBe(70_000);
        expect(progress.remaining).toBe(20_000);
        expect(progress.isDone).toBe(false);
        expect(progress.endDistance).toBe(150_000);
        expect(progress.percent).toBeCloseTo(100 / 3);
    });

    it("is done at the last reward or when the game says complete", () => {
        expect(getMapProgress(tenStops, userMap(1, 150_000))).toMatchObject({
            isDone: true,
            obtained: 5,
            next: null,
            remaining: 0,
            percent: 100,
        });
        expect(getMapProgress(tenStops, userMap(1, 20_000, { isComplete: true }))).toMatchObject({
            isDone: true,
            next: null,
            percent: 100,
        });
    });

    it("counts the distance before a first reward that is not at the start", () => {
        const infinity = area(2, 50, [500_000, 3_000_000]);
        const progress = getMapProgress(infinity, userMap(2, 300_000));
        expect(progress).toMatchObject({ obtained: 0, remaining: 200_000 });
        expect(progress.percent).toBeCloseTo(10);
    });
});

describe("getMapVersionName", () => {
    it("names areas by CN version, with PRiSM PLUS apart from PRiSM on their shared island", () => {
        expect(getMapVersionName({ id: 500057, islandId: 50 })).toBe("舞萌DX 2025");
        expect(getMapVersionName({ id: 550004, islandId: 50 })).toBe("舞萌DX 2026");
        // An area numbered for the next version can still open on the PRiSM island.
        expect(getMapVersionName({ id: 600059, islandId: 50 })).toBe("舞萌DX 2025");
        expect(getMapVersionName({ id: 600001, islandId: 60 })).toBe("舞萌DX 2027");
        expect(getMapVersionName({ id: 150001, islandId: 10 })).toBe("舞萌DX 2021");
    });
});

describe("groupMaps", () => {
    const areas = [
        area(1, 1, [0, 6800], "启程区域"),
        area(100001, 10, [0, 630_000], "咻哇咻哇区域"),
        area(550001, 50, [0, 900_000], "七彩区域"),
        area(550003, 50, [0, 2_000_000], "7sRef区域4"),
        area(500057, 50, [0, 750_000], "Arcaea区域3"),
    ];
    const users = [
        userMap(1, 6800, { isClear: true }),
        userMap(100001, 120_000),
        userMap(550001, 268_000),
        userMap(550003, 2_000_000),
        userMap(500057, 0),
        userMap(999999, 50_000),
    ];

    it("leaves out unstarted and unknown areas and puts newer versions first", () => {
        const groups = groupMaps(areas, [...users, userMap(500057, 0, { isLock: true })]);
        expect(groups.map(group => [group.name, group.items.map(item => item.area.id)])).toEqual([
            ["舞萌DX 2026", [550003, 550001]],
            ["舞萌DX 2021", [100001]],
            ["舞萌DX", [1]],
        ]);
    });

    it("keeps areas the player ran in even when the client has locked them", () => {
        const locked = userMap(500057, 750_000, { isLock: true, isComplete: true });
        const groups = groupMaps(areas, [...users.filter(user => user.mapId !== 500057), locked]);
        expect(groups.find(group => group.name === "舞萌DX 2025")?.items).toEqual([
            { area: areas[4], progress: getMapProgress(areas[4], locked) },
        ]);
        expect(isMapStarted(userMap(1, 3000, { isLock: true }))).toBe(true);
    });

    it("filters by state and searches area and reward names", () => {
        const ids = (groups: ReturnType<typeof groupMaps>) =>
            groups.flatMap(group => group.items.map(item => item.area.id));
        expect(ids(groupMaps(areas, users, { filter: "running" }))).toEqual([550001, 100001]);
        expect(ids(groupMaps(areas, users, { filter: "done" }))).toEqual([550003, 1]);
        expect(ids(groupMaps(areas, users, { query: "7SREF" }))).toEqual([550003]);
        expect(ids(groupMaps(areas, users, { query: "qicai" }))).toEqual([550001]);
        expect(
            ids(
                groupMaps(areas, users, {
                    query: "中文名",
                    rewardName: reward => (reward.id === 10000101 ? "中文名" : reward.name),
                })
            )
        ).toEqual([100001]);
    });

    it("lists every area without progress when there is no user area data", () => {
        for (const missing of [undefined, null, []]) {
            const groups = groupMaps(areas, missing, { filter: "done" });
            expect(
                groups.map(group => [group.name, group.items.map(item => item.area.id)])
            ).toEqual([
                ["舞萌DX 2026", [550003, 550001]],
                ["舞萌DX 2025", [500057]],
                ["舞萌DX 2021", [100001]],
                ["舞萌DX", [1]],
            ]);
            expect(groups.flatMap(group => group.items).every(item => item.progress === null)).toBe(
                true
            );
        }
        expect(
            groupMaps(areas, undefined, { query: "arcaea" }).flatMap(group => group.items)
        ).toEqual([{ area: areas[4], progress: null }]);
        expect(hasMapData([])).toBe(false);
        expect(isMapStarted(userMap(1, 0, { isClear: true }))).toBe(true);
    });
});

describe("getMapDistancePercent", () => {
    it("places distances to scale and clamps past the end", () => {
        const stops = area(1, 1, [0, 10_000, 30_000, 70_000, 150_000]);
        expect(getMapDistancePercent(stops, 0)).toBe(0);
        expect(getMapDistancePercent(stops, 30_000)).toBe(20);
        expect(getMapDistancePercent(stops, 150_000)).toBe(100);
        expect(getMapDistancePercent(stops, 200_000)).toBe(100);
        expect(getMapDistancePercent(area(2, 1, [0]), 0)).toBe(100);
    });
});

describe("formatMapDistance", () => {
    it("shows fewer decimals for longer distances and never rounds up", () => {
        expect(formatMapDistance(12)).toBe("0.012 km");
        expect(formatMapDistance(4350)).toBe("4.35 km");
        expect(formatMapDistance(6800)).toBe("6.8 km");
        expect(formatMapDistance(56_789)).toBe("56.7 km");
        expect(formatMapDistance(630_000)).toBe("630 km");
        expect(formatMapDistance(100_000_000)).toBe("100,000 km");
    });
});

describe("maps.json", () => {
    const catalog = catalogJson as MapCatalog;

    it("lists each area once with rewards sorted by distance", () => {
        const ids = catalog.maps.map(map => map.id);
        expect(new Set(ids).size).toBe(ids.length);
        expect(ids).toEqual([...ids].sort((a, b) => a - b));
        for (const map of catalog.maps) {
            expect(map.name).not.toBe("");
            expect(map.rewards.length).toBeGreaterThan(0);
            const distances = map.rewards.map(reward => reward.distance);
            expect(distances).toEqual([...distances].sort((a, b) => a - b));
        }
    });

    it("puts every area under a known CN version", () => {
        for (const map of catalog.maps) {
            expect(getMapVersionName(map), map.name).not.toBe("其他");
        }
    });

    it("gives every item reward an ID", () => {
        for (const reward of catalog.maps.flatMap(map => map.rewards)) {
            if (["present", "gate", "key"].includes(reward.type)) continue;
            expect(reward.id, `${reward.type} ${reward.name}`).toBeGreaterThan(0);
        }
    });
});
