import type { FavoriteList, User } from "@core/user/type";
import type { SaltNetSyncSnapshotV1 } from ".";
import type { AppSettings } from "@/components/app/appSettings";
import type { ScoreHistoryEventV1 } from "@/components/data/user/scoreHistory";
import type { NearcadeData } from "@/components/integrations/nearcade/type";
import { ComboStatus, SyncStatus } from "@core/mai/types";
import "fake-indexeddb/auto";
// eslint-disable-next-line perfectionist/sort-imports -- localForage detects IndexedDB at import time
import localForage from "localforage";
import { beforeEach, describe, expect, it } from "vitest";
import {
    appendScoreHistoryBatch,
    exportScoreHistoryEvents,
    getActiveScoreHistoryGeneration,
    resetScoreHistoryDatabaseForTests,
} from "@/components/data/user/scoreHistory";
import {
    createLocalSyncSnapshot,
    parseSaltNetSyncSnapshot,
    recoverPendingLocalSyncSnapshot,
    replaceLocalSyncSnapshot,
} from ".";

const APP_SETTINGS: AppSettings = {
    defaultChartRatingDisplayMode: "完整",
    showDxScoreInB50: true,
    reverseSongsDifficultyAndVersionTabs: true,
    songsCardTopRightDisplay: "游玩次数",
};

function createUser(uid = "user-1"): User & { uid: string } {
    return {
        uid,
        remark: "主账号",
        divingFish: { name: "fish", importToken: "diving-fish-secret" },
        lxns: {
            name: "lxns",
            id: 123,
            auth: {
                accessToken: "lxns-access",
                refreshToken: "lxns-refresh",
                tokenType: "Bearer",
            },
        },
        inGame: { id: 12_345_678, enabled: true, useFastUpdate: false },
        settings: { manuallyUpdate: false },
        data: { updateTime: 1_000, name: "PLAYER", rating: 15_000 },
    };
}

function createEvent(generationId: string): ScoreHistoryEventV1 {
    return {
        id: "event-1",
        schemaVersion: 1,
        generationId,
        batchId: "batch-1",
        userUid: "user-1",
        chartKey: "10001-3",
        observedAt: 1_000,
        sequence: 0,
        source: "lxns",
        kind: "initial",
        changedMask: 0,
        state: {
            achievements: 100.5,
            dxScore: 2_500,
            fc: ComboStatus.FullCombo,
            fs: SyncStatus.FullSync,
            playCount: 10,
        },
    };
}

function createSnapshot(generationId = "cloud-generation"): SaltNetSyncSnapshotV1 {
    return {
        schemaVersion: 1,
        historyGeneration: generationId,
        users: [createUser()],
        scoreHistory: [createEvent(generationId)],
        favorites: [
            {
                uid: "favorite-1",
                name: "同步收藏",
                charts: [{ i: 10_001, d: 3 }],
            },
        ],
        appSettings: APP_SETTINGS,
        nearcadeData: {
            currentShopId: 42,
            favoriteShopIds: [42, 84],
            APIKey: "nearcade-secret",
        },
    };
}

beforeEach(async () => {
    await resetScoreHistoryDatabaseForTests();
    await localForage.clear();
});

describe("saltNet synchronization snapshots", () => {
    it("restores maps, equipped profile items and game favorites", async () => {
        const snapshot = createSnapshot();
        const data = snapshot.users[0].data;
        data.maps = [
            {
                mapId: 12,
                distance: 123,
                isLock: false,
                isClear: true,
                isComplete: false,
                unlockFlag: 1,
            },
        ];
        data.favorites = { 1: [42], 10: [23] };
        data.favoriteMusics = [{ id: 10001, orderId: 1 }];
        data.info = {
            lastDataVersion: "1",
            lastRomVersion: "1",
            banState: 0,
            iconId: 3,
            totalAwake: 0,
            dispRate: 1,
            nameplateId: 2,
            trophyId: 5,
            frameId: 6,
            partnerId: 7,
        };
        await replaceLocalSyncSnapshot(snapshot);
        expect((await localForage.getItem<User[]>("users"))?.[0].data).toEqual(data);
    });

    it("captures all user-generated stores and complete score history", async () => {
        await appendScoreHistoryBatch({
            batchId: "captured-batch",
            userUid: "user-1",
            source: "lxns",
            candidates: [
                {
                    chartKey: "10001-3",
                    observedAt: 1_000,
                    kind: "initial",
                    changedMask: 0,
                    before: null,
                    previousObservedAt: null,
                    after: createEvent("default").state,
                },
            ],
        });
        const favorites: FavoriteList[] = [
            { uid: "favorite-1", name: "同步收藏", charts: [{ i: 10_001, d: 3 }] },
        ];
        const nearcadeData: NearcadeData = {
            currentShopId: 42,
            favoriteShopIds: [42],
            APIKey: "nearcade-secret",
        };

        const snapshot = await createLocalSyncSnapshot({
            users: [createUser()],
            favorites,
            appSettings: APP_SETTINGS,
            nearcadeData,
        });

        expect(snapshot).toMatchObject({
            schemaVersion: 1,
            historyGeneration: "default",
            users: [
                {
                    uid: "user-1",
                    divingFish: { importToken: "diving-fish-secret" },
                    lxns: { auth: { refreshToken: "lxns-refresh" } },
                },
            ],
            favorites,
            appSettings: APP_SETTINGS,
            nearcadeData,
        });
        expect(snapshot.scoreHistory).toHaveLength(1);
        expect(snapshot.scoreHistory[0].batchId).toBe("captured-batch");
    });

    it("replaces all synchronized stores and preserves the cloud history generation", async () => {
        const snapshot = createSnapshot();
        await replaceLocalSyncSnapshot(snapshot);

        expect(await localForage.getItem("users")).toEqual(snapshot.users);
        expect(await localForage.getItem("favorites")).toEqual(snapshot.favorites);
        expect(await localForage.getItem("appSettings")).toEqual(snapshot.appSettings);
        expect(await localForage.getItem("nearcadeData")).toEqual(snapshot.nearcadeData);
        expect(await getActiveScoreHistoryGeneration()).toBe("cloud-generation");
        const events = await exportScoreHistoryEvents();
        expect(events).toHaveLength(1);
        expect(events[0]).toMatchObject({
            generationId: "cloud-generation",
            batchId: "batch-1",
            userUid: "user-1",
        });
    });

    it("replays a pending whole-dataset replacement after an interrupted write", async () => {
        const snapshot = createSnapshot("recovered-generation");
        await localForage.setItem("saltnetSyncPendingSnapshotV1", {
            version: 1,
            snapshot,
        });
        await localForage.setItem("users", [createUser("stale-user")]);

        await expect(recoverPendingLocalSyncSnapshot()).resolves.toBe(true);
        expect(await localForage.getItem("users")).toEqual(snapshot.users);
        expect(await getActiveScoreHistoryGeneration()).toBe("recovered-generation");
        expect(await localForage.getItem("saltnetSyncPendingSnapshotV1")).toBeNull();
        await expect(recoverPendingLocalSyncSnapshot()).resolves.toBe(false);
    });

    it("rejects malformed identities and references before replacing local data", async () => {
        const existing = [createUser("existing-user")];
        await localForage.setItem("users", existing);
        const duplicate = createSnapshot();
        duplicate.users.push({ ...createUser(), remark: "duplicate" });

        expect(() => parseSaltNetSyncSnapshot(duplicate)).toThrow("用户数据包含重复 uid");
        await expect(replaceLocalSyncSnapshot(duplicate)).rejects.toThrow("用户数据包含重复 uid");
        expect(await localForage.getItem("users")).toEqual(existing);

        const unknownHistoryUser = createSnapshot();
        unknownHistoryUser.scoreHistory[0].userUid = "unknown-user";
        expect(() => parseSaltNetSyncSnapshot(unknownHistoryUser)).toThrow("成绩历史事件字段无效");
    });

    it("normalizes missing app-setting fields without accepting invalid favorites", () => {
        const snapshot = createSnapshot();
        const legacySettings = {
            ...snapshot,
            appSettings: { showDxScoreInB50: true },
        };
        expect(parseSaltNetSyncSnapshot(legacySettings).appSettings).toEqual({
            defaultChartRatingDisplayMode: "简洁",
            showDxScoreInB50: true,
            reverseSongsDifficultyAndVersionTabs: false,
            songsCardTopRightDisplay: "排序",
        });

        const invalidFavorite = createSnapshot();
        invalidFavorite.favorites[0].charts = [{ i: 10_001, d: 9 as never }];
        expect(() => parseSaltNetSyncSnapshot(invalidFavorite)).toThrow("同步收藏夹数据结构无效");
    });
});
