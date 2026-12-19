import { env, exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import type { JsonObject, SyncMutationV1, SyncSnapshotV1 } from "../src/protocol";

const AUTHORIZATION = "Bearer test-access-token";

function createSnapshot(suffix: string): SyncSnapshotV1 {
    return {
        schemaVersion: 1,
        historyGeneration: `generation-${suffix}`,
        users: [
            {
                uid: `user-${suffix}`,
                remark: suffix,
                scores: { "1-3": { achievements: 100.5 } },
            },
        ],
        scoreHistory: [
            {
                userUid: `user-${suffix}`,
                batchId: `batch-${suffix}`,
                chartKey: "1-3",
                sequence: 0,
                kind: "initial",
                achievements: 100.5,
            },
        ],
        favorites: [{ uid: `favorite-${suffix}`, name: "默认收藏", charts: [] }],
        appSettings: { showDxScoreInB50: true },
        nearcadeData: { currentShopId: null, favoriteShopIds: [] },
    };
}

async function request(path: string, init: RequestInit = {}): Promise<Response> {
    const headers = new Headers(init.headers);
    headers.set("Authorization", AUTHORIZATION);
    if (init.body) headers.set("Content-Type", "application/json");
    return exports.default.fetch(`https://sync.example${path}`, { ...init, headers });
}

async function createAccount(
    suffix: string
): Promise<{ accountId: string; snapshot: SyncSnapshotV1 }> {
    const snapshot = createSnapshot(suffix);
    const response = await request("/v1/accounts", {
        method: "POST",
        body: JSON.stringify({ requestId: `request-${suffix}`, snapshot }),
    });
    expect(response.status).toBe(201);
    const body = (await response.json()) as { accountId: string };
    return { accountId: body.accountId, snapshot };
}

async function push(
    accountId: string,
    baseRevision: number,
    operationId: string,
    mutations: SyncMutationV1[]
): Promise<Response> {
    return request(`/v1/accounts/${accountId}/push`, {
        method: "POST",
        body: JSON.stringify({ baseRevision, operationId, mutations }),
    });
}

async function getSnapshot(
    accountId: string
): Promise<{ revision: number; snapshot: SyncSnapshotV1 }> {
    const response = await request(`/v1/accounts/${accountId}/snapshot`);
    expect(response.status).toBe(200);
    return response.json();
}

describe("incremental synchronization", () => {
    it("applies a mixed mutation batch and returns it through the change feed", async () => {
        const { accountId } = await createAccount("mixed");
        const secondUser = { uid: "user-second", remark: "第二位" };
        const secondFavorite = { uid: "favorite-second", name: "另一个收藏", charts: ["2-4"] };
        const historyEvent: JsonObject = {
            userUid: "user-second",
            batchId: "batch-second",
            chartKey: "2-4",
            sequence: 0,
            kind: "initial",
            achievements: 99,
        };
        const mutations: SyncMutationV1[] = [
            { type: "user.upsert", user: secondUser },
            { type: "users.reorder", userUids: ["user-second", "user-mixed"] },
            { type: "favorite.upsert", favorite: secondFavorite },
            {
                type: "favorites.reorder",
                favoriteUids: ["favorite-second", "favorite-mixed"],
            },
            { type: "settings.patch", values: { showDxScoreInB50: false, theme: "dark" } },
            { type: "nearcade.patch", values: { currentShopId: 42 } },
            {
                type: "history.append",
                generationId: "generation-mixed",
                events: [historyEvent],
            },
        ];

        const response = await push(accountId, 1, "operation-mixed", mutations);
        expect(response.status).toBe(200);
        await expect(response.json()).resolves.toMatchObject({
            accountId,
            revision: 2,
            currentRevision: 2,
            applied: true,
        });

        const stored = await getSnapshot(accountId);
        expect(stored.revision).toBe(2);
        expect(stored.snapshot.users.map((user) => user.uid)).toEqual([
            "user-second",
            "user-mixed",
        ]);
        expect(stored.snapshot.favorites.map((favorite) => favorite.uid)).toEqual([
            "favorite-second",
            "favorite-mixed",
        ]);
        expect(stored.snapshot.appSettings).toMatchObject({
            showDxScoreInB50: false,
            theme: "dark",
        });
        expect(stored.snapshot.nearcadeData.currentShopId).toBe(42);
        expect(stored.snapshot.scoreHistory).toContainEqual(historyEvent);

        const changes = await request(`/v1/accounts/${accountId}/changes?afterRevision=1`);
        expect(changes.status).toBe(200);
        await expect(changes.json()).resolves.toMatchObject({
            accountId,
            fromRevision: 1,
            toRevision: 2,
            currentRevision: 2,
            requiresSnapshot: false,
            hasMore: false,
            changes: [{ operationId: "operation-mixed", revision: 2, mutations }],
        });

        const current = await request(`/v1/accounts/${accountId}/changes?afterRevision=2`);
        await expect(current.json()).resolves.toMatchObject({
            fromRevision: 2,
            toRevision: 2,
            changes: [],
            requiresSnapshot: false,
            hasMore: false,
        });
    });

    it("rejects stale writes while preserving changes for a client retry", async () => {
        const { accountId } = await createAccount("stale");
        const firstMutation: SyncMutationV1[] = [
            { type: "settings.patch", values: { locale: "zh-TW" } },
        ];
        expect((await push(accountId, 1, "operation-first", firstMutation)).status).toBe(200);

        const stale = await push(accountId, 1, "operation-stale", [
            { type: "nearcade.patch", values: { currentShopId: 7 } },
        ]);
        expect(stale.status).toBe(409);
        await expect(stale.json()).resolves.toMatchObject({
            error: "version_conflict",
            currentRevision: 2,
        });

        const pulled = await request(`/v1/accounts/${accountId}/changes?afterRevision=1`);
        await expect(pulled.json()).resolves.toMatchObject({
            toRevision: 2,
            changes: [{ operationId: "operation-first", mutations: firstMutation }],
        });

        const retry = await push(accountId, 2, "operation-stale-retry", [
            { type: "nearcade.patch", values: { currentShopId: 7 } },
        ]);
        expect(retry.status).toBe(200);
        await expect(retry.json()).resolves.toMatchObject({ revision: 3, applied: true });
    });

    it("makes accepted operation IDs idempotent and detects changed retries", async () => {
        const { accountId } = await createAccount("idempotent-push");
        const mutations: SyncMutationV1[] = [
            { type: "settings.patch", values: { ratingDisplay: "dx" } },
        ];

        const first = await push(accountId, 1, "operation-idempotent", mutations);
        expect(first.status).toBe(200);
        await expect(first.json()).resolves.toMatchObject({
            revision: 2,
            currentRevision: 2,
            applied: true,
        });

        const retry = await push(accountId, 1, "operation-idempotent", mutations);
        expect(retry.status).toBe(200);
        await expect(retry.json()).resolves.toMatchObject({
            revision: 2,
            currentRevision: 2,
            applied: false,
        });

        const changedRetry = await push(accountId, 1, "operation-idempotent", [
            { type: "settings.patch", values: { ratingDisplay: "standard" } },
        ]);
        expect(changedRetry.status).toBe(409);
        await expect(changedRetry.json()).resolves.toMatchObject({
            error: "idempotency_conflict",
        });
    });

    it("removes a deleted user and all history that belongs to it", async () => {
        const { accountId } = await createAccount("delete-user");
        const response = await push(accountId, 1, "operation-delete-user", [
            { type: "user.delete", userUid: "user-delete-user" },
        ]);
        expect(response.status).toBe(200);

        const stored = await getSnapshot(accountId);
        expect(stored.snapshot.users).toEqual([]);
        expect(stored.snapshot.scoreHistory).toEqual([]);

        const pulled = await request(`/v1/accounts/${accountId}/changes?afterRevision=1`);
        await expect(pulled.json()).resolves.toMatchObject({
            changes: [
                {
                    operationId: "operation-delete-user",
                    mutations: [{ type: "user.delete", userUid: "user-delete-user" }],
                },
            ],
        });
    });

    it("uses history generations to prevent cleared events from returning", async () => {
        const { accountId } = await createAccount("history-reset");
        const reset = await push(accountId, 1, "operation-history-reset", [
            { type: "history.reset", generationId: "generation-after-reset" },
        ]);
        expect(reset.status).toBe(200);

        const staleAppend = await push(accountId, 2, "operation-stale-history", [
            {
                type: "history.append",
                generationId: "generation-history-reset",
                events: [
                    {
                        userUid: "user-history-reset",
                        batchId: "batch-offline",
                        chartKey: "3-5",
                        sequence: 0,
                        kind: "change",
                    },
                ],
            },
        ]);
        expect(staleAppend.status).toBe(409);
        await expect(staleAppend.json()).resolves.toMatchObject({
            error: "history_generation_conflict",
            currentGenerationId: "generation-after-reset",
        });

        const newEvent: JsonObject = {
            userUid: "user-history-reset",
            batchId: "batch-after-reset",
            chartKey: "3-5",
            sequence: 0,
            kind: "initial",
        };
        const append = await push(accountId, 2, "operation-new-history", [
            {
                type: "history.append",
                generationId: "generation-after-reset",
                events: [newEvent],
            },
        ]);
        expect(append.status).toBe(200);

        const stored = await getSnapshot(accountId);
        expect(stored.snapshot.historyGeneration).toBe("generation-after-reset");
        expect(stored.snapshot.scoreHistory).toEqual([newEvent]);
    });

    it("requires a complete snapshot after an explicit cloud replacement", async () => {
        const { accountId } = await createAccount("replacement-feed");
        const replacement = createSnapshot("replacement-result");
        const replaced = await request(`/v1/accounts/${accountId}/snapshot`, {
            method: "PUT",
            body: JSON.stringify({
                baseRevision: 1,
                operationId: "operation-replacement",
                snapshot: replacement,
            }),
        });
        expect(replaced.status).toBe(200);

        const changes = await request(`/v1/accounts/${accountId}/changes?afterRevision=1`);
        await expect(changes.json()).resolves.toMatchObject({
            fromRevision: 1,
            toRevision: 2,
            currentRevision: 2,
            requiresSnapshot: true,
            hasMore: false,
            changes: [],
        });
    });

    it("chunks large operation payloads and validates change cursors", async () => {
        const { accountId } = await createAccount("chunked-operation");
        const largeRemark = "盐".repeat(400_000);
        const response = await push(accountId, 1, "operation-chunked", [
            {
                type: "user.upsert",
                user: { uid: "user-chunked-operation", remark: largeRemark },
            },
        ]);
        expect(response.status).toBe(200);

        const row = await env.DB.prepare(
            "SELECT payload_chunk_count FROM sync_operations " +
                "WHERE account_id = ? AND operation_id = ?"
        )
            .bind(accountId, "operation-chunked")
            .first<{ payload_chunk_count: number }>();
        expect(row?.payload_chunk_count).toBeGreaterThan(1);

        const changes = await request(`/v1/accounts/${accountId}/changes?afterRevision=1`);
        const body = (await changes.json()) as {
            changes: Array<{ mutations: Array<{ user: { remark: string } }> }>;
        };
        expect(body.changes[0].mutations[0].user.remark).toBe(largeRemark);

        const missing = await request(`/v1/accounts/${accountId}/changes`);
        expect(missing.status).toBe(400);
        await expect(missing.json()).resolves.toMatchObject({ error: "invalid_cursor" });

        const ahead = await request(`/v1/accounts/${accountId}/changes?afterRevision=99`);
        expect(ahead.status).toBe(409);
        await expect(ahead.json()).resolves.toMatchObject({
            error: "invalid_cursor",
            currentRevision: 2,
        });
    });
});
