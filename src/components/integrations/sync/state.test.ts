import type { SaltNetSyncSnapshotV1 } from "./type";
import "fake-indexeddb/auto";
// eslint-disable-next-line perfectionist/sort-imports -- localForage detects IndexedDB at import time
import localForage from "localforage";
import { beforeEach, describe, expect, it } from "vitest";
import {
    acknowledgeSyncOperation,
    clearSyncClientState,
    createEmptySyncClientState,
    createSyncBinding,
    enqueueSyncOperation,
    formatSyncAccountIdInput,
    loadSyncClientState,
    normalizeSyncAccountId,
    normalizeSyncServiceUrl,
    rebaseSyncOperations,
    saveSyncClientState,
    setSyncBaseline,
} from "./state";

function createSnapshot(): SaltNetSyncSnapshotV1 {
    return {
        schemaVersion: 1,
        historyGeneration: "default",
        users: [],
        scoreHistory: [],
        favorites: [],
        appSettings: {
            defaultChartRatingDisplayMode: "简洁",
            showDxScoreInB50: false,
            reverseSongsDifficultyAndVersionTabs: false,
            songsCardTopRightDisplay: "排序",
        },
        nearcadeData: { currentShopId: null, favoriteShopIds: [], APIKey: null },
    };
}

describe("formatSyncAccountIdInput", () => {
    it.each([
        ["ab12cd34", "AB12-CD34"],
        ["AB12CD34", "AB12-CD34"],
        ["ab12-cd34", "AB12-CD34"],
        ["AB12-CD34", "AB12-CD34"],
        [" Ab12-cD34\n", "AB12-CD34"],
        ["ＡＢ１２－ＣＤ３４", "AB12-CD34"],
        ["AB12-CD345", "AB12-CD34"],
        ["ab12", "AB12"],
        ["AB12-", "AB12"],
        ["ab12c", "AB12-C"],
        ["", ""],
    ])("formats %j as %j", (input, expected) => {
        expect(formatSyncAccountIdInput(input)).toBe(expected);
    });
});

beforeEach(async () => {
    await localForage.clear();
});

describe("durable synchronization client state", () => {
    it("normalizes binding input and keeps authentication separate from account authorization", () => {
        expect(normalizeSyncServiceUrl("https://sync.example/worker/")).toBe(
            "https://sync.example/worker"
        );
        expect(normalizeSyncAccountId("abcd1234")).toBe("ABCD-1234");
        expect(
            createSyncBinding({
                serviceUrl: "https://sync.example/",
                accountId: "abcd-1234",
                accessToken: " deployment-secret ",
            })
        ).toEqual({
            serviceUrl: "https://sync.example",
            accountId: "ABCD-1234",
            authentication: { kind: "deployment-token", accessToken: "deployment-secret" },
            accountAuthorization: { kind: "none" },
        });
        expect(() => normalizeSyncServiceUrl("javascript:alert(1)")).toThrow(
            "必须使用 HTTP 或 HTTPS"
        );
    });

    it("persists the base snapshot, local secret, and ordered pending operations", async () => {
        const binding = createSyncBinding({
            serviceUrl: "https://sync.example",
            accountId: "ABCD-1234",
            accessToken: "deployment-secret",
        });
        let state = setSyncBaseline(
            createEmptySyncClientState(),
            binding,
            4,
            createSnapshot(),
            100
        );
        state = enqueueSyncOperation(
            state,
            [{ type: "settings.patch", values: { showDxScoreInB50: true } }],
            200
        );
        state = enqueueSyncOperation(
            state,
            [{ type: "nearcade.patch", values: { currentShopId: 42 } }],
            300
        );
        await saveSyncClientState(state);

        const restored = await loadSyncClientState();
        expect(restored.binding?.authentication.accessToken).toBe("deployment-secret");
        expect(restored.baseRevision).toBe(4);
        expect(restored.pendingOperations.map(operation => operation.baseRevision)).toEqual([4, 5]);
        expect(
            new Set(restored.pendingOperations.map(operation => operation.operationId)).size
        ).toBe(2);
    });

    it("acknowledges only the queue head and rebases remaining operations", () => {
        const binding = createSyncBinding({
            serviceUrl: "https://sync.example",
            accountId: "ABCD-1234",
            accessToken: "deployment-secret",
        });
        let state = setSyncBaseline(createEmptySyncClientState(), binding, 4, createSnapshot());
        state = enqueueSyncOperation(state, [
            { type: "settings.patch", values: { showDxScoreInB50: true } },
        ]);
        state = enqueueSyncOperation(state, [
            { type: "nearcade.patch", values: { currentShopId: 42 } },
        ]);
        const [first, second] = state.pendingOperations;

        expect(() =>
            acknowledgeSyncOperation(state, second.operationId, 5, createSnapshot())
        ).toThrow("队首不一致");
        state = acknowledgeSyncOperation(state, first.operationId, 5, createSnapshot(), 500);
        expect(state.baseRevision).toBe(5);
        expect(state.pendingOperations).toHaveLength(1);
        expect(state.pendingOperations[0]).toMatchObject({
            operationId: second.operationId,
            baseRevision: 5,
        });
        expect(state.lastSyncedAt).toBe(500);

        const oldId = state.pendingOperations[0].operationId;
        state = rebaseSyncOperations(state, 9, createSnapshot());
        expect(state.baseRevision).toBe(9);
        expect(state.pendingOperations[0].baseRevision).toBe(9);
        expect(state.pendingOperations[0].operationId).not.toBe(oldId);
    });

    it("rejects incomplete state and can remove local credentials", async () => {
        const empty = createEmptySyncClientState();
        await expect(
            saveSyncClientState({ ...empty, baseRevision: 1, baseSnapshot: null })
        ).rejects.toThrow("同步基线状态不完整");

        await saveSyncClientState(empty);
        await clearSyncClientState();
        const restored = await loadSyncClientState();
        expect(restored.binding).toBeNull();
        expect(restored.deviceId).not.toBe(empty.deviceId);
    });
});
