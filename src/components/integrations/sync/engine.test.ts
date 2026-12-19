import type { SyncMutationV1 } from "./protocol";
import type { LocalSyncDataV1, SaltNetSyncSnapshotV1 } from "./type";
import "fake-indexeddb/auto";
// eslint-disable-next-line perfectionist/sort-imports -- localForage detects IndexedDB at import time
import localForage from "localforage";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetScoreHistoryDatabaseForTests } from "@/components/data/user/scoreHistory";
import {
    bindUsingCloud,
    bindUsingLocal,
    createNewSyncAccount,
    inspectSyncBinding,
    resolveSyncConflictWithPreference,
    synchronizeSaltNet,
} from "./engine";
import { applySyncMutations } from "./mutations";
import {
    createEmptySyncClientState,
    createSyncBinding,
    loadSyncClientState,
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

function toLocalData(snapshot: SaltNetSyncSnapshotV1): LocalSyncDataV1 {
    return {
        users: structuredClone(snapshot.users),
        favorites: structuredClone(snapshot.favorites),
        appSettings: structuredClone(snapshot.appSettings),
        nearcadeData: structuredClone(snapshot.nearcadeData),
    };
}

function createMockServer(initial = createSnapshot()) {
    let snapshot = structuredClone(initial);
    let revision = 1;
    const changes: Array<{
        operationId: string;
        baseRevision: number;
        revision: number;
        mutations: SyncMutationV1[];
    }> = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = new URL(String(input));
        const body = init.body ? JSON.parse(String(init.body)) : null;
        const metadata = {
            accountId: "ABCD-1234",
            revision,
            createdAt: 1,
            updatedAt: revision * 100,
        };
        if (url.pathname === "/v1/accounts" && init.method === "POST") {
            snapshot = structuredClone(body.snapshot);
            revision = 1;
            return Response.json({ ...metadata, revision: 1, updatedAt: 100 }, { status: 201 });
        }
        if (url.pathname.endsWith("/snapshot") && (!init.method || init.method === "GET")) {
            return Response.json({ ...metadata, snapshot });
        }
        if (url.pathname.endsWith("/snapshot") && init.method === "PUT") {
            if (body.baseRevision !== revision) {
                return Response.json(
                    { error: "version_conflict", message: "changed", currentRevision: revision },
                    { status: 409 }
                );
            }
            revision += 1;
            snapshot = structuredClone(body.snapshot);
            return Response.json({
                ...metadata,
                revision,
                currentRevision: revision,
                updatedAt: revision * 100,
                applied: true,
            });
        }
        if (url.pathname.endsWith("/push") && init.method === "POST") {
            if (body.baseRevision !== revision) {
                return Response.json(
                    { error: "version_conflict", message: "changed", currentRevision: revision },
                    { status: 409 }
                );
            }
            const baseRevision = revision;
            snapshot = applySyncMutations(snapshot, body.mutations);
            revision += 1;
            changes.push({
                operationId: body.operationId,
                baseRevision,
                revision,
                mutations: body.mutations,
            });
            return Response.json({
                ...metadata,
                revision,
                currentRevision: revision,
                updatedAt: revision * 100,
                applied: true,
            });
        }
        if (url.pathname.endsWith("/changes")) {
            const afterRevision = Number(url.searchParams.get("afterRevision"));
            const selected = changes.filter(change => change.revision > afterRevision);
            return Response.json({
                accountId: "ABCD-1234",
                fromRevision: afterRevision,
                toRevision: selected.at(-1)?.revision ?? afterRevision,
                currentRevision: revision,
                requiresSnapshot: false,
                hasMore: false,
                changes: selected,
            });
        }
        return Response.json({ error: "not_found", message: "not found" }, { status: 404 });
    });

    return {
        fetch: fetchMock as unknown as typeof fetch,
        get snapshot() {
            return snapshot;
        },
        get revision() {
            return revision;
        },
        remotePush(mutations: SyncMutationV1[]) {
            const baseRevision = revision;
            snapshot = applySyncMutations(snapshot, mutations);
            revision += 1;
            changes.push({
                operationId: `remote-operation-${revision}`,
                baseRevision,
                revision,
                mutations,
            });
        },
    };
}

const BINDING_INPUT = {
    serviceUrl: "https://sync.example",
    accountId: "ABCD-1234",
    accessToken: "deployment-secret",
};

beforeEach(async () => {
    await resetScoreHistoryDatabaseForTests();
    await localForage.clear();
});

describe("synchronization engine", () => {
    it("creates the first account from the complete local dataset", async () => {
        const server = createMockServer();
        const local = createSnapshot();
        local.appSettings.showDxScoreInB50 = true;

        const result = await createNewSyncAccount(
            toLocalData(local),
            {
                serviceUrl: BINDING_INPUT.serviceUrl,
                accessToken: BINDING_INPUT.accessToken,
            },
            { requestId: "request-stable", fetchImplementation: server.fetch }
        );

        expect(result.state).toMatchObject({
            baseRevision: 1,
            binding: { accountId: "ABCD-1234" },
        });
        expect(server.snapshot.appSettings.showDxScoreInB50).toBe(true);
        expect((await loadSyncClientState()).binding?.authentication.accessToken).toBe(
            "deployment-secret"
        );
    });

    it("reuses the pending account request after an ambiguous network failure", async () => {
        const attempts: Array<{ requestId: string; snapshot: SaltNetSyncSnapshotV1 }> = [];
        const fetchMock = vi.fn(async (_input: RequestInfo | URL, init: RequestInit = {}) => {
            attempts.push(JSON.parse(String(init.body)));
            throw new TypeError("connection lost after upload");
        }) as unknown as typeof fetch;
        const local = createSnapshot();
        local.appSettings.showDxScoreInB50 = true;

        await expect(
            createNewSyncAccount(
                toLocalData(local),
                {
                    serviceUrl: BINDING_INPUT.serviceUrl,
                    accessToken: BINDING_INPUT.accessToken,
                },
                { requestId: "first-request", fetchImplementation: fetchMock }
            )
        ).rejects.toThrow("connection lost after upload");

        local.appSettings.showDxScoreInB50 = false;
        await expect(
            createNewSyncAccount(
                toLocalData(local),
                {
                    serviceUrl: BINDING_INPUT.serviceUrl,
                    accessToken: BINDING_INPUT.accessToken,
                },
                { requestId: "different-request", fetchImplementation: fetchMock }
            )
        ).rejects.toThrow("connection lost after upload");

        expect(attempts).toHaveLength(2);
        expect(attempts[1]).toEqual(attempts[0]);
        expect(attempts[0].requestId).toBe("first-request");
        expect(attempts[0].snapshot.appSettings.showDxScoreInB50).toBe(true);
    });

    it("supports both explicit choices when binding another device", async () => {
        const cloud = createSnapshot();
        cloud.appSettings.showDxScoreInB50 = true;
        const server = createMockServer(cloud);
        const inspection = await inspectSyncBinding(BINDING_INPUT, server.fetch);

        const downloaded = await bindUsingCloud(inspection);
        expect(downloaded.snapshot.appSettings.showDxScoreInB50).toBe(true);
        expect(await localForage.getItem("appSettings")).toEqual(cloud.appSettings);

        await localForage.clear();
        const local = createSnapshot();
        local.nearcadeData.currentShopId = 42;
        const uploaded = await bindUsingLocal(toLocalData(local), inspection, {
            operationId: "replace-stable",
            fetchImplementation: server.fetch,
        });
        expect(uploaded.state.baseRevision).toBe(2);
        expect(server.snapshot.nearcadeData.currentShopId).toBe(42);
    });

    it("reuses the pending replacement after an ambiguous network failure", async () => {
        const inspection = {
            binding: createSyncBinding(BINDING_INPUT),
            cloud: {
                accountId: BINDING_INPUT.accountId,
                revision: 7,
                createdAt: 100,
                updatedAt: 700,
                snapshot: createSnapshot(),
            },
        };
        const attempts: Array<{
            baseRevision: number;
            operationId: string;
            snapshot: SaltNetSyncSnapshotV1;
        }> = [];
        const fetchMock = vi.fn(async (_input: RequestInfo | URL, init: RequestInit = {}) => {
            attempts.push(JSON.parse(String(init.body)));
            throw new TypeError("connection lost after replacement");
        }) as unknown as typeof fetch;
        const local = createSnapshot();
        local.nearcadeData.currentShopId = 42;

        await expect(
            bindUsingLocal(toLocalData(local), inspection, {
                operationId: "first-operation",
                fetchImplementation: fetchMock,
            })
        ).rejects.toThrow("connection lost after replacement");

        local.nearcadeData.currentShopId = 84;
        await expect(
            bindUsingLocal(toLocalData(local), inspection, {
                operationId: "different-operation",
                fetchImplementation: fetchMock,
            })
        ).rejects.toThrow("connection lost after replacement");

        expect(attempts).toHaveLength(2);
        expect(attempts[1]).toEqual(attempts[0]);
        expect(attempts[0]).toMatchObject({
            baseRevision: 7,
            operationId: "first-operation",
        });
        expect(attempts[0].snapshot.nearcadeData.currentShopId).toBe(42);
    });

    it("queues local edits, pushes them, and records the acknowledged cloud base", async () => {
        const base = createSnapshot();
        const server = createMockServer(base);
        const binding = createSyncBinding(BINDING_INPUT);
        await saveSyncClientState(setSyncBaseline(createEmptySyncClientState(), binding, 1, base));
        const local = structuredClone(base);
        local.appSettings.showDxScoreInB50 = true;

        const result = await synchronizeSaltNet(toLocalData(local), server.fetch);

        expect(result.status).toBe("synced");
        expect(server.revision).toBe(2);
        expect(server.snapshot.appSettings.showDxScoreInB50).toBe(true);
        const state = await loadSyncClientState();
        expect(state.baseRevision).toBe(2);
        expect(state.pendingOperations).toEqual([]);
    });

    it("auto-merges independent remote and local edits before uploading", async () => {
        const base = createSnapshot();
        const server = createMockServer(base);
        const binding = createSyncBinding(BINDING_INPUT);
        await saveSyncClientState(setSyncBaseline(createEmptySyncClientState(), binding, 1, base));
        const local = structuredClone(base);
        local.appSettings.showDxScoreInB50 = true;
        server.remotePush([{ type: "nearcade.patch", values: { currentShopId: 42 } }]);

        const result = await synchronizeSaltNet(toLocalData(local), server.fetch);

        expect(result.status).toBe("synced");
        expect(server.revision).toBe(3);
        expect(server.snapshot.appSettings.showDxScoreInB50).toBe(true);
        expect(server.snapshot.nearcadeData.currentShopId).toBe(42);
        expect(await localForage.getItem("nearcadeData")).toEqual(server.snapshot.nearcadeData);
    });

    it("returns one unresolved conflict result without overwriting either side", async () => {
        const base = createSnapshot();
        const server = createMockServer(base);
        const binding = createSyncBinding(BINDING_INPUT);
        await saveSyncClientState(setSyncBaseline(createEmptySyncClientState(), binding, 1, base));
        const local = structuredClone(base);
        local.appSettings.songsCardTopRightDisplay = "无";
        server.remotePush([
            {
                type: "settings.patch",
                values: { songsCardTopRightDisplay: "游玩次数" },
            },
        ]);

        const result = await synchronizeSaltNet(toLocalData(local), server.fetch);

        expect(result.status).toBe("conflict");
        if (result.status !== "conflict") throw new Error("expected conflict");
        expect(result.conflicts).toHaveLength(1);
        expect(result.conflicts[0].path).toBe("appSettings.songsCardTopRightDisplay");
        expect(server.revision).toBe(2);
        expect((await loadSyncClientState()).baseRevision).toBe(1);
        expect(await localForage.getItem("appSettings")).toBeNull();

        const completed = await resolveSyncConflictWithPreference(result, "local", server.fetch);
        expect(completed.status).toBe("synced");
        expect(server.revision).toBe(3);
        expect(server.snapshot.appSettings.songsCardTopRightDisplay).toBe("无");
        expect(await localForage.getItem("appSettings")).toEqual(server.snapshot.appSettings);
    });
});
