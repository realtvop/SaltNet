import { describe, expect, it } from "vitest";
import { ComboStatus, SyncStatus } from "@/components/data/maiTypes";
import type { SaltNetSyncSnapshotV1 } from "./type";
import { applySyncMutations, createSyncMutations } from "./mutations";

function createSnapshot(): SaltNetSyncSnapshotV1 {
    return {
        schemaVersion: 1,
        historyGeneration: "generation-base",
        users: [
            {
                uid: "user-a",
                remark: "A",
                divingFish: { name: null },
                inGame: { id: null },
                settings: { manuallyUpdate: false },
                data: { updateTime: null, name: null, rating: null },
            },
            {
                uid: "user-b",
                remark: "B",
                divingFish: { name: null },
                inGame: { id: null },
                settings: { manuallyUpdate: false },
                data: { updateTime: null, name: null, rating: null },
            },
        ],
        scoreHistory: [],
        favorites: [
            { uid: "favorite-a", name: "A", charts: [] },
            { uid: "favorite-b", name: "B", charts: [] },
        ],
        appSettings: {
            defaultChartRatingDisplayMode: "简洁",
            showDxScoreInB50: false,
            reverseSongsDifficultyAndVersionTabs: false,
            songsCardTopRightDisplay: "排序",
        },
        nearcadeData: { currentShopId: null, favoriteShopIds: [], APIKey: null },
    };
}

function createEvent(generationId: string, batchId: string) {
    return {
        id: "non-canonical-local-id",
        schemaVersion: 1 as const,
        generationId,
        batchId,
        userUid: "user-b",
        chartKey: "1-3",
        observedAt: 1_000,
        sequence: 0,
        source: "lxns" as const,
        kind: "initial" as const,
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

describe("synchronization mutations", () => {
    it("creates a minimal ordered batch that reconstructs the target snapshot", () => {
        const base = createSnapshot();
        const target = structuredClone(base);
        target.users.shift();
        target.users[0].remark = "updated";
        target.users.push({
            ...structuredClone(target.users[0]),
            uid: "user-c",
            remark: "new",
        });
        target.favorites[0].name = "renamed";
        target.favorites.reverse();
        target.appSettings.showDxScoreInB50 = true;
        target.nearcadeData.currentShopId = 42;
        target.scoreHistory.push(createEvent("generation-base", "new-batch"));

        const mutations = createSyncMutations(base, target);

        expect(mutations.map(mutation => mutation.type)).toEqual([
            "user.delete",
            "user.upsert",
            "user.upsert",
            "users.reorder",
            "favorite.upsert",
            "favorites.reorder",
            "settings.patch",
            "nearcade.patch",
            "history.append",
        ]);
        expect(applySyncMutations(base, mutations)).toEqual(applySyncMutations(target, []));
    });

    it("expresses a history clear as a generation reset before new events", () => {
        const base = createSnapshot();
        base.scoreHistory = [createEvent("generation-base", "old")];
        const target = structuredClone(base);
        target.historyGeneration = "generation-cleared";
        target.scoreHistory = [createEvent("generation-cleared", "after-clear")];

        const mutations = createSyncMutations(base, target);

        expect(mutations.map(mutation => mutation.type)).toEqual([
            "history.reset",
            "history.append",
        ]);
        expect(applySyncMutations(base, mutations)).toEqual(applySyncMutations(target, []));
    });

    it("never turns a missing same-generation history event into a deletion", () => {
        const base = createSnapshot();
        base.scoreHistory = [createEvent("generation-base", "preserved")];
        const incompleteCopy = structuredClone(base);
        incompleteCopy.scoreHistory = [];

        const mutations = createSyncMutations(base, incompleteCopy);

        expect(mutations).toEqual([]);
        expect(applySyncMutations(base, mutations).scoreHistory).toHaveLength(1);
    });

    it("rejects invalid reorder and stale history generations", () => {
        const base = createSnapshot();
        expect(() =>
            applySyncMutations(base, [{ type: "users.reorder", userUids: ["user-a"] }])
        ).toThrow("排序与当前对象集合不一致");
        expect(() =>
            applySyncMutations(base, [
                {
                    type: "history.append",
                    generationId: "old-generation",
                    events: [createEvent("old-generation", "stale")],
                },
            ])
        ).toThrow("成绩历史世代已经变化");
    });
});
