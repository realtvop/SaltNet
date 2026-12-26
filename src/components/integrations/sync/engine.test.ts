import type { SyncRowV2 } from "./protocol";
import type { LocalSyncDataV1, SaltNetSyncSnapshotV1 } from "./type";
import "fake-indexeddb/auto";
// eslint-disable-next-line perfectionist/sort-imports -- localForage detects IndexedDB at import time
import { ComboStatus, SyncStatus } from "@core/mai/types";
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
import { applyRows, diffEntities, entitiesToSnapshot, snapshotToEntities } from "./entities";
import { decodeBody } from "./pack";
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

/** An in-memory stand-in for the Worker's v2 protocol. */
function createMockServer(initial = createSnapshot()) {
    let revision = 1;
    let lastOperationId: string | null = null;
    const rows = new Map<string, SyncRowV2 & { revision: number }>();
    const uploads = new Map<string, SyncRowV2[]>();
    let loseResponses = 0;

    function rowId(row: SyncRowV2): string {
        return `${row.kind}\n${row.key}\n${row.part}`;
    }
    function apply(changes: SyncRowV2[], operationId: string): void {
        revision += 1;
        lastOperationId = operationId;
        for (const row of changes) rows.set(rowId(row), { ...row, revision });
    }
    function account() {
        return {
            accountId: "ABCD-1234",
            revision,
            lastOperationId,
            createdAt: 1,
            updatedAt: revision * 100,
        };
    }
    function parseRows(text: string): SyncRowV2[] {
        const lines = text.split("\n");
        lines.pop();
        const result: SyncRowV2[] = [];
        for (let index = 0; index < lines.length; index += 2) {
            result.push({ ...JSON.parse(lines[index]), body: lines[index + 1] });
        }
        return result;
    }
    function snapshot(): SaltNetSyncSnapshotV1 {
        return entitiesToSnapshot(applyRows(new Map(), [...rows.values()]));
    }
    for (const row of diffEntities(new Map(), snapshotToEntities(initial))) {
        rows.set(rowId(row), { ...row, revision: 1 });
    }

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = new URL(String(input));
        // The first body line carries the method and the token.
        const sent = String(init.body);
        const body = sent.slice(sent.indexOf("\n") + 1);
        const [, , , , action, uploadId, commitSuffix] = url.pathname.split("/");
        const conflict = () =>
            Response.json(
                { error: "version_conflict", message: "changed", currentRevision: revision },
                { status: 409 }
            );
        const committed = () => {
            if (loseResponses > 0) {
                loseResponses -= 1;
                throw new TypeError("connection lost after commit");
            }
            return Response.json(account());
        };

        if (url.pathname === "/v2/accounts") {
            if (revision === 1) rows.clear();
            return Response.json(account(), { status: 201 });
        }
        if (action === "changes") {
            const after = Number(url.searchParams.get("after"));
            const changed = [...rows.values()]
                .filter(row => row.revision > after)
                .map(({ revision: _revision, body, ...header }) => ({ header, body }));
            const lines = [JSON.stringify({ ...account(), next: null })];
            for (const { header, body } of changed) lines.push(JSON.stringify(header), body);
            return new Response(`${lines.join("\n")}\n`);
        }
        if (action === "commit") {
            if (Number(url.searchParams.get("base")) !== revision) return conflict();
            apply(parseRows(body), url.searchParams.get("op")!);
            return committed();
        }
        if (!commitSuffix) {
            uploads.set(uploadId, [...(uploads.get(uploadId) ?? []), ...parseRows(body)]);
            return Response.json({ staged: true });
        }
        if (Number(url.searchParams.get("base")) !== revision) return conflict();
        const staged = uploads.get(uploadId) ?? [];
        const replaced =
            url.searchParams.get("replace") === "1"
                ? [...rows.values()]
                      .filter(row => !staged.some(next => rowId(next) === rowId(row)))
                      .map(row => ({ ...row, deleted: true, body: "" }))
                : [];
        apply([...replaced, ...staged], uploadId);
        return committed();
    });

    return {
        fetch: fetchMock as unknown as typeof fetch,
        fetchMock,
        get snapshot() {
            return snapshot();
        },
        get revision() {
            return revision;
        },
        loseNextResponse() {
            loseResponses += 1;
        },
        /** Rewrites the account as a client from before the packed format stored it. */
        unpack() {
            const current = snapshot();
            rows.clear();
            const put = (kind: string, key: string, body: string, part = 0, parts = 1) => {
                const row = { kind, key, part, parts, deleted: false, body };
                rows.set(rowId(row), { ...row, revision });
            };
            for (const { kind, key, body } of snapshotToEntities(current).values()) {
                if (kind === "meta") {
                    if (key !== "format") put(kind, key, body);
                    continue;
                }
                const plain =
                    kind === "history"
                        ? current.scoreHistory.filter(
                              event => `${event.userUid}/${event.batchId}` === key
                          )
                        : decodeBody(body);
                const text = JSON.stringify(plain);
                const middle = Math.floor(text.length / 2);
                put(kind, key, text.slice(0, middle), 0, 2);
                put(kind, key, text.slice(middle), 1, 2);
            }
        },
        get liveRows() {
            return [...rows.values()].filter(row => !row.deleted);
        },
        remoteEdit(edit: (value: SaltNetSyncSnapshotV1) => void) {
            const next = snapshot();
            edit(next);
            apply(
                diffEntities(snapshotToEntities(snapshot()), snapshotToEntities(next)),
                `remote-operation-${revision}`
            );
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
            baseRevision: 2,
            binding: { accountId: "ABCD-1234" },
        });
        expect(server.snapshot.appSettings.showDxScoreInB50).toBe(true);
        expect((await loadSyncClientState()).binding?.authentication.accessToken).toBe(
            "deployment-secret"
        );
    });

    it("reuses the same cloud account after a lost response", async () => {
        const server = createMockServer();
        server.loseNextResponse();
        const input = {
            serviceUrl: BINDING_INPUT.serviceUrl,
            accessToken: BINDING_INPUT.accessToken,
        };
        const local = createSnapshot();
        await expect(
            createNewSyncAccount(toLocalData(local), input, {
                requestId: "first-request",
                fetchImplementation: server.fetch,
            })
        ).rejects.toThrow("connection lost");

        await createNewSyncAccount(toLocalData(local), input, {
            requestId: "different-request",
            fetchImplementation: server.fetch,
        });

        const requestIds = server.fetchMock.mock.calls
            .filter(([url]) => String(url).endsWith("/v2/accounts"))
            .map(([, init]) => JSON.parse(String(init?.body).split("\n")[1]).requestId);
        expect(requestIds).toEqual(["first-request", "first-request"]);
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

    it("does not report a conflict with its own write whose response was lost", async () => {
        const base = createSnapshot();
        const server = createMockServer(base);
        const binding = createSyncBinding(BINDING_INPUT);
        await saveSyncClientState(
            setSyncBaseline(createEmptySyncClientState(), binding, 1, base, true)
        );
        const local = structuredClone(base);
        local.appSettings.songsCardTopRightDisplay = "无";
        server.loseNextResponse();
        await expect(synchronizeSaltNet(toLocalData(local), server.fetch)).rejects.toThrow(
            "connection lost"
        );

        local.appSettings.songsCardTopRightDisplay = "游玩次数";
        const result = await synchronizeSaltNet(toLocalData(local), server.fetch);

        expect(result.status).toBe("synced");
        expect(server.snapshot.appSettings.songsCardTopRightDisplay).toBe("游玩次数");
    });

    it("stages a change that does not fit in one request", async () => {
        const base = createSnapshot();
        base.users = [
            {
                uid: "user-a",
                remark: "😀".repeat(400_000),
                divingFish: { name: null },
                inGame: { id: null },
                settings: { manuallyUpdate: false },
                data: { updateTime: null, name: null, rating: null, ratingHistory: [] },
            },
        ];
        const server = createMockServer();
        const binding = createSyncBinding(BINDING_INPUT);
        await saveSyncClientState(
            setSyncBaseline(createEmptySyncClientState(), binding, 1, createSnapshot(), true)
        );

        await synchronizeSaltNet(toLocalData(base), server.fetch);

        expect(server.snapshot.users[0].remark).toBe(base.users[0].remark);
        const urls = server.fetchMock.mock.calls.map(([url]) => String(url));
        expect(urls.filter(url => url.includes("/uploads/")).length).toBeGreaterThan(2);
        expect(urls.some(url => url.includes("/commit?base=1&rows="))).toBe(true);
    });

    it("pushes local edits and records the acknowledged cloud base", async () => {
        const base = createSnapshot();
        const server = createMockServer(base);
        const binding = createSyncBinding(BINDING_INPUT);
        await saveSyncClientState(
            setSyncBaseline(createEmptySyncClientState(), binding, 1, base, true)
        );
        const local = structuredClone(base);
        local.appSettings.showDxScoreInB50 = true;

        const result = await synchronizeSaltNet(toLocalData(local), server.fetch);

        expect(result.status).toBe("synced");
        expect(server.revision).toBe(2);
        expect(server.snapshot.appSettings.showDxScoreInB50).toBe(true);
        const state = await loadSyncClientState();
        expect(state.baseRevision).toBe(2);
        expect(state.pending).toBeNull();
    });

    it("auto-merges independent remote and local edits before uploading", async () => {
        const base = createSnapshot();
        const server = createMockServer(base);
        const binding = createSyncBinding(BINDING_INPUT);
        await saveSyncClientState(
            setSyncBaseline(createEmptySyncClientState(), binding, 1, base, true)
        );
        const local = structuredClone(base);
        local.appSettings.showDxScoreInB50 = true;
        server.remoteEdit(value => {
            value.nearcadeData.currentShopId = 42;
        });

        const result = await synchronizeSaltNet(toLocalData(local), server.fetch);

        expect(result.status).toBe("synced");
        expect(server.revision).toBe(3);
        expect(server.snapshot.appSettings.showDxScoreInB50).toBe(true);
        expect(server.snapshot.nearcadeData.currentShopId).toBe(42);
        expect(await localForage.getItem("nearcadeData")).toEqual(server.snapshot.nearcadeData);
    });

    it("packs an account from an earlier version once and shares it with other devices", async () => {
        const base = createSnapshot();
        base.users = [
            {
                uid: "user-a",
                divingFish: { name: null },
                inGame: { id: null },
                settings: { manuallyUpdate: false },
                data: { updateTime: null, name: null, rating: null, ratingHistory: [] },
            },
        ];
        const event = (chartKey: string) => ({
            id: `default:user-a:batch-a:${chartKey}:0:initial`,
            schemaVersion: 1 as const,
            generationId: "default",
            batchId: "batch-a",
            userUid: "user-a",
            chartKey,
            observedAt: 100,
            sequence: 0,
            source: "inGame" as const,
            kind: "initial" as const,
            changedMask: 0,
            state: {
                achievements: 100.5,
                dxScore: 1000,
                fc: ComboStatus.None,
                fs: SyncStatus.None,
                playCount: null,
            },
        });
        base.scoreHistory = [event("10-3"), event("11-3")];
        const server = createMockServer(base);
        server.unpack();
        const inspection = await inspectSyncBinding(BINDING_INPUT, server.fetch);
        expect(inspection.cloud).toMatchObject({ packed: false, snapshot: base });
        await bindUsingCloud(inspection);
        const beforePacking = await loadSyncClientState();

        const first = await synchronizeSaltNet(toLocalData(base), server.fetch);

        expect(first.status).toBe("synced");
        expect(server.revision).toBe(2);
        expect(server.snapshot).toEqual(base);
        expect(server.liveRows.every(row => row.parts === 1)).toBe(true);
        expect(server.liveRows.every(row => row.kind === "meta" || row.body.startsWith("p1"))).toBe(
            true
        );

        // Neither this device nor one still on the earlier baseline writes it again.
        await synchronizeSaltNet(toLocalData(base), server.fetch);
        await saveSyncClientState(beforePacking);
        const second = await synchronizeSaltNet(toLocalData(base), server.fetch);
        if (second.status !== "synced") throw new Error("expected a clean sync");
        expect(second.snapshot).toEqual(base);
        expect(server.revision).toBe(2);
        expect((await loadSyncClientState()).basePacked).toBe(true);
    });

    it("returns one unresolved conflict result without overwriting either side", async () => {
        const base = createSnapshot();
        const server = createMockServer(base);
        const binding = createSyncBinding(BINDING_INPUT);
        await saveSyncClientState(
            setSyncBaseline(createEmptySyncClientState(), binding, 1, base, true)
        );
        const local = structuredClone(base);
        local.appSettings.songsCardTopRightDisplay = "无";
        server.remoteEdit(value => {
            value.appSettings.songsCardTopRightDisplay = "游玩次数";
        });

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
