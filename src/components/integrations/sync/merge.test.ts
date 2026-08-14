import { describe, expect, it } from "vitest";
import type { SaltNetSyncSnapshotV1, SyncUserV1 } from "./type";
import { mergeSaltNetSyncSnapshots } from "./merge";

function createUser(uid: string, remark: string): SyncUserV1 {
    return {
        uid,
        remark,
        divingFish: { name: null },
        inGame: { id: null },
        settings: { manuallyUpdate: false },
        data: { updateTime: null, name: null, rating: null, ratingHistory: [] },
    };
}

function createSnapshot(): SaltNetSyncSnapshotV1 {
    return {
        schemaVersion: 1,
        historyGeneration: "generation-base",
        users: [createUser("user-a", "A"), createUser("user-b", "B")],
        scoreHistory: [],
        favorites: [
            {
                uid: "favorite-a",
                name: "默认收藏",
                charts: [{ i: 1, d: 3 }],
            },
        ],
        appSettings: {
            defaultChartRatingDisplayMode: "简洁",
            showDxScoreInB50: false,
            reverseSongsDifficultyAndVersionTabs: false,
            songsCardTopRightDisplay: "排序",
        },
        nearcadeData: { currentShopId: null, favoriteShopIds: [1], APIKey: null },
    };
}

function createHistoryEvent(batchId: string, achievements: number) {
    return {
        id: `event-${batchId}`,
        schemaVersion: 1 as const,
        generationId: "generation-base",
        batchId,
        userUid: "user-a",
        chartKey: "1-3",
        observedAt: 1_000,
        sequence: 0,
        source: "lxns" as const,
        kind: "initial" as const,
        changedMask: 0,
        state: {
            achievements,
            dxScore: 2_500,
            fc: "fc" as never,
            fs: "fs" as never,
            playCount: 10,
        },
    };
}

describe("three-way synchronization merge", () => {
    it("automatically merges independent fields, additions, sets, and favorite charts", () => {
        const base = createSnapshot();
        const local = structuredClone(base);
        const cloud = structuredClone(base);
        local.users[0].remark = "本地备注";
        cloud.users[0].settings.manuallyUpdate = true;
        local.users.push(createUser("user-local", "Local"));
        cloud.users.push(createUser("user-cloud", "Cloud"));
        local.appSettings.showDxScoreInB50 = true;
        cloud.appSettings.reverseSongsDifficultyAndVersionTabs = true;
        local.nearcadeData.favoriteShopIds.push(2);
        cloud.nearcadeData.favoriteShopIds.push(3);
        local.favorites[0].charts.push({ i: 2, d: 3 });
        cloud.favorites[0].charts.push({ i: 3, d: 3 });

        const result = mergeSaltNetSyncSnapshots(base, local, cloud);

        expect(result.conflicts).toEqual([]);
        expect(result.snapshot.users.find(user => user.uid === "user-a")).toMatchObject({
            remark: "本地备注",
            settings: { manuallyUpdate: true },
        });
        expect(new Set(result.snapshot.users.map(user => user.uid))).toEqual(
            new Set(["user-a", "user-b", "user-local", "user-cloud"])
        );
        expect(result.snapshot.appSettings).toMatchObject({
            showDxScoreInB50: true,
            reverseSongsDifficultyAndVersionTabs: true,
        });
        expect(new Set(result.snapshot.nearcadeData.favoriteShopIds)).toEqual(new Set([1, 2, 3]));
        expect(result.snapshot.favorites[0].charts).toEqual([
            { i: 1, d: 3 },
            { i: 3, d: 3 },
            { i: 2, d: 3 },
        ]);
    });

    it("reports divergent field edits in one conflict collection", () => {
        const base = createSnapshot();
        const local = structuredClone(base);
        const cloud = structuredClone(base);
        local.users[0].remark = "本地";
        cloud.users[0].remark = "云端";
        local.appSettings.songsCardTopRightDisplay = "无";
        cloud.appSettings.songsCardTopRightDisplay = "游玩次数";

        const result = mergeSaltNetSyncSnapshots(base, local, cloud);

        expect(result.conflicts.map(item => item.path)).toEqual([
            "users.user-a.remark",
            "appSettings.songsCardTopRightDisplay",
        ]);
        expect(result.snapshot.users[0].remark).toBe("云端");
        expect(result.snapshot.appSettings.songsCardTopRightDisplay).toBe("游玩次数");

        const localPreferred = mergeSaltNetSyncSnapshots(base, local, cloud, "local");
        expect(localPreferred.conflicts.map(item => item.id)).toEqual(
            result.conflicts.map(item => item.id)
        );
        expect(localPreferred.snapshot.users[0].remark).toBe("本地");
        expect(localPreferred.snapshot.appSettings.songsCardTopRightDisplay).toBe("无");
    });

    it("treats delete-versus-edit as a real conflict", () => {
        const base = createSnapshot();
        const local = structuredClone(base);
        const cloud = structuredClone(base);
        local.users.shift();
        cloud.users[0].remark = "云端修改";

        const result = mergeSaltNetSyncSnapshots(base, local, cloud);

        expect(result.conflicts).toHaveLength(1);
        expect(result.conflicts[0]).toMatchObject({
            path: "users.user-a",
            kind: "delete-edit",
        });
        expect(result.snapshot.users.some(user => user.uid === "user-a")).toBe(true);
        expect(
            mergeSaltNetSyncSnapshots(base, local, cloud, "local").snapshot.users.some(
                user => user.uid === "user-a"
            )
        ).toBe(false);
    });

    it("unions append-only history and detects different content for one logical event", () => {
        const base = createSnapshot();
        const local = structuredClone(base);
        const cloud = structuredClone(base);
        local.scoreHistory.push(createHistoryEvent("local", 100));
        cloud.scoreHistory.push(createHistoryEvent("cloud", 99));

        const merged = mergeSaltNetSyncSnapshots(base, local, cloud);
        expect(merged.conflicts).toEqual([]);
        expect(new Set(merged.snapshot.scoreHistory.map(event => event.batchId))).toEqual(
            new Set(["local", "cloud"])
        );

        base.scoreHistory = [createHistoryEvent("preserved", 100)];
        local.scoreHistory = [];
        cloud.scoreHistory = [...base.scoreHistory, createHistoryEvent("cloud-later", 99)];
        const missingCopy = mergeSaltNetSyncSnapshots(base, local, cloud);
        expect(missingCopy.conflicts).toEqual([]);
        expect(new Set(missingCopy.snapshot.scoreHistory.map(event => event.batchId))).toEqual(
            new Set(["preserved", "cloud-later"])
        );

        local.scoreHistory = [createHistoryEvent("same", 100)];
        cloud.scoreHistory = [createHistoryEvent("same", 99)];
        const conflict = mergeSaltNetSyncSnapshots(base, local, cloud);
        expect(conflict.conflicts).toHaveLength(1);
        expect(conflict.conflicts[0].kind).toBe("history-event");
        expect(conflict.snapshot.scoreHistory[0].state.achievements).toBe(99);
    });

    it("lets a history reset defeat stale old-generation appends", () => {
        const base = createSnapshot();
        const local = structuredClone(base);
        const cloud = structuredClone(base);
        local.scoreHistory.push(createHistoryEvent("offline", 100));
        cloud.historyGeneration = "generation-cleared";
        cloud.scoreHistory = [];

        const result = mergeSaltNetSyncSnapshots(base, local, cloud);

        expect(result.conflicts).toEqual([]);
        expect(result.snapshot.historyGeneration).toBe("generation-cleared");
        expect(result.snapshot.scoreHistory).toEqual([]);
    });

    it("reports divergent resets and incompatible reorderings", () => {
        const base = createSnapshot();
        base.users.push(createUser("user-c", "C"));
        const local = structuredClone(base);
        const cloud = structuredClone(base);
        local.historyGeneration = "generation-local";
        local.scoreHistory = [];
        cloud.historyGeneration = "generation-cloud";
        cloud.scoreHistory = [];
        local.users = [local.users[1], local.users[0], local.users[2]];
        cloud.users = [cloud.users[0], cloud.users[2], cloud.users[1]];

        const result = mergeSaltNetSyncSnapshots(base, local, cloud);

        expect(result.conflicts.map(item => item.kind)).toEqual(["order", "history-generation"]);
        expect(result.snapshot.users.map(user => user.uid)).toEqual(["user-a", "user-c", "user-b"]);
        expect(result.snapshot.historyGeneration).toBe("generation-cloud");

        const localPreferred = mergeSaltNetSyncSnapshots(base, local, cloud, "local");
        expect(localPreferred.snapshot.users.map(user => user.uid)).toEqual([
            "user-b",
            "user-a",
            "user-c",
        ]);
        expect(localPreferred.snapshot.historyGeneration).toBe("generation-local");
    });
});
