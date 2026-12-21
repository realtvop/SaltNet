import type { SaltNetSyncSnapshotV1 } from "./type";
import { describe, expect, it } from "vitest";
import {
    applyRows,
    batchRows,
    diffEntities,
    entitiesToSnapshot,
    snapshotToEntities,
} from "./entities";

function createSnapshot(): SaltNetSyncSnapshotV1 {
    const user = (uid: string) => ({
        uid,
        remark: uid,
        divingFish: { name: null },
        inGame: { id: null },
        settings: { manuallyUpdate: false },
        data: { updateTime: null, name: null, rating: null, ratingHistory: [] },
    });
    return {
        schemaVersion: 1,
        historyGeneration: "generation-a",
        users: [user("user-b"), user("user-a")],
        scoreHistory: [],
        favorites: [{ uid: "favorite-a", name: "默认收藏", charts: [{ i: 1, d: 3 }] }],
        appSettings: {
            defaultChartRatingDisplayMode: "简洁",
            showDxScoreInB50: false,
            reverseSongsDifficultyAndVersionTabs: false,
            songsCardTopRightDisplay: "排序",
        },
        nearcadeData: { currentShopId: null, favoriteShopIds: [], APIKey: null },
    };
}

describe("sync entities", () => {
    it("round-trips a snapshot and keeps the user order", () => {
        const snapshot = createSnapshot();
        const rows = diffEntities(new Map(), snapshotToEntities(snapshot));

        const restored = entitiesToSnapshot(applyRows(new Map(), rows));

        expect(restored.users.map(user => user.uid)).toEqual(["user-b", "user-a"]);
        expect(diffEntities(snapshotToEntities(snapshot), snapshotToEntities(restored))).toEqual(
            []
        );
    });

    it("sends only what changed and tombstones deletions", () => {
        const base = createSnapshot();
        const target = createSnapshot();
        target.favorites = [];
        target.appSettings.showDxScoreInB50 = true;

        const rows = diffEntities(snapshotToEntities(base), snapshotToEntities(target));

        expect(rows.map(row => [row.kind, row.key, row.deleted])).toEqual([
            ["meta", "settings", false],
            ["meta", "favoriteOrder", false],
            ["favorite", "favorite-a", true],
        ]);
        expect(entitiesToSnapshot(applyRows(snapshotToEntities(base), rows)).favorites).toEqual([]);
    });

    it("splits large entities without breaking characters and limits each batch", () => {
        const snapshot = createSnapshot();
        snapshot.users[0].remark = `x${"😀".repeat(400_000)}`;
        const rows = diffEntities(new Map(), snapshotToEntities(snapshot));

        for (const row of rows) {
            expect(row.body.length).toBeLessThanOrEqual(300_000);
            expect(new TextDecoder().decode(new TextEncoder().encode(row.body))).toBe(row.body);
        }
        for (const batch of batchRows(rows)) {
            expect(batch.length).toBeLessThanOrEqual(30);
            expect(batch.reduce((total, row) => total + row.body.length, 0)).toBeLessThanOrEqual(
                600_000
            );
        }
        expect(entitiesToSnapshot(applyRows(new Map(), rows)).users[0].remark).toBe(
            snapshot.users[0].remark
        );
    });

    it("rejects a partial multi-row entity", () => {
        const rows = diffEntities(new Map(), snapshotToEntities(createSnapshot()));
        const broken = { ...rows[0], parts: 2 };

        expect(() => applyRows(new Map(), [broken])).toThrow("分块不完整");
    });
});
