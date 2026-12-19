import { env, exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import type { SyncSnapshotV1 } from "../src/protocol";

const AUTHORIZATION = "Bearer test-access-token";

function createSnapshot(suffix = "initial"): SyncSnapshotV1 {
    return {
        schemaVersion: 1,
        historyGeneration: `generation-${suffix}`,
        users: [
            {
                uid: `user-${suffix}`,
                remark: suffix,
                lxns: {
                    auth: {
                        accessToken: `access-${suffix}`,
                        refreshToken: `refresh-${suffix}`,
                        tokenType: "Bearer",
                    },
                },
            },
        ],
        scoreHistory: [
            {
                id: `event-${suffix}`,
                batchId: `batch-${suffix}`,
                userUid: `user-${suffix}`,
                chartKey: "1-3",
                sequence: 0,
                kind: "initial",
            },
        ],
        favorites: [{ uid: `favorite-${suffix}`, name: "默认收藏", charts: [] }],
        appSettings: { showDxScoreInB50: true },
        nearcadeData: { currentShopId: null, favoriteShopIds: [], APIKey: `key-${suffix}` },
    };
}

async function request(path: string, init: RequestInit = {}): Promise<Response> {
    const headers = new Headers(init.headers);
    headers.set("Authorization", AUTHORIZATION);
    if (init.body) headers.set("Content-Type", "application/json");
    return exports.default.fetch(`https://sync.example${path}`, { ...init, headers });
}

async function createRemoteAccount(requestId: string, snapshot = createSnapshot()) {
    const response = await request("/v1/accounts", {
        method: "POST",
        body: JSON.stringify({ requestId, snapshot }),
    });
    return { response, body: (await response.json()) as Record<string, unknown> };
}

describe("snapshot accounts", () => {
    it("requires the deployment access token", async () => {
        const response = await exports.default.fetch("https://sync.example/v1/accounts", {
            method: "POST",
        });

        expect(response.status).toBe(401);
        await expect(response.json()).resolves.toMatchObject({ error: "unauthorized" });
    });

    it("creates an account and restores the complete snapshot", async () => {
        const snapshot = createSnapshot("roundtrip");
        snapshot.historyGeneration = "default";
        const { response, body } = await createRemoteAccount("request-roundtrip", snapshot);

        expect(response.status).toBe(201);
        expect(body.accountId).toMatch(/^[0-9A-Z]{4}-[0-9A-Z]{4}$/);
        expect(body.revision).toBe(1);

        const accountId = body.accountId as string;
        const restored = await request(
            `/v1/accounts/${accountId.toLowerCase().replace("-", "")}/snapshot`
        );
        expect(restored.status).toBe(200);
        await expect(restored.json()).resolves.toMatchObject({
            accountId,
            revision: 1,
            snapshot,
        });
    });

    it("makes account creation idempotent", async () => {
        const snapshot = createSnapshot("idempotent");
        const first = await createRemoteAccount("request-idempotent", snapshot);
        const retry = await createRemoteAccount("request-idempotent", snapshot);

        expect(first.response.status).toBe(201);
        expect(retry.response.status).toBe(200);
        expect(retry.body.accountId).toBe(first.body.accountId);

        const mismatch = await createRemoteAccount(
            "request-idempotent",
            createSnapshot("different")
        );
        expect(mismatch.response.status).toBe(409);
        expect(mismatch.body.error).toBe("idempotency_conflict");
    });

    it("conditionally replaces the complete cloud snapshot", async () => {
        const created = await createRemoteAccount("request-replace", createSnapshot("before"));
        const accountId = created.body.accountId as string;
        const replacement = createSnapshot("after");
        const replaced = await request(`/v1/accounts/${accountId}/snapshot`, {
            method: "PUT",
            body: JSON.stringify({
                baseRevision: 1,
                operationId: "replace-after",
                snapshot: replacement,
            }),
        });

        expect(replaced.status).toBe(200);
        await expect(replaced.json()).resolves.toMatchObject({
            accountId,
            revision: 2,
            currentRevision: 2,
            applied: true,
        });

        const retry = await request(`/v1/accounts/${accountId}/snapshot`, {
            method: "PUT",
            body: JSON.stringify({
                baseRevision: 1,
                operationId: "replace-after",
                snapshot: replacement,
            }),
        });
        expect(retry.status).toBe(200);
        await expect(retry.json()).resolves.toMatchObject({
            accountId,
            revision: 2,
            currentRevision: 2,
            applied: false,
        });

        const changedRetry = await request(`/v1/accounts/${accountId}/snapshot`, {
            method: "PUT",
            body: JSON.stringify({
                baseRevision: 1,
                operationId: "replace-after",
                snapshot: createSnapshot("changed-retry"),
            }),
        });
        expect(changedRetry.status).toBe(409);
        await expect(changedRetry.json()).resolves.toMatchObject({
            error: "idempotency_conflict",
        });

        const stale = await request(`/v1/accounts/${accountId}/snapshot`, {
            method: "PUT",
            body: JSON.stringify({
                baseRevision: 1,
                operationId: "replace-stale",
                snapshot: createSnapshot("stale"),
            }),
        });
        expect(stale.status).toBe(409);
        await expect(stale.json()).resolves.toMatchObject({
            error: "version_conflict",
            currentRevision: 2,
        });

        const restored = await request(`/v1/accounts/${accountId}/snapshot`);
        await expect(restored.json()).resolves.toMatchObject({
            revision: 2,
            snapshot: replacement,
        });
    });

    it("stores snapshots larger than one D1 row in ordered chunks", async () => {
        const snapshot = createSnapshot("chunked");
        snapshot.users[0].remark = "盐".repeat(400_000);
        const created = await createRemoteAccount("request-chunked", snapshot);

        expect(created.response.status).toBe(201);
        const accountId = created.body.accountId as string;
        const row = await env.DB.prepare(
            "SELECT snapshot_chunk_count FROM sync_accounts WHERE id = ?"
        )
            .bind(accountId)
            .first<{ snapshot_chunk_count: number }>();
        expect(row?.snapshot_chunk_count).toBeGreaterThan(1);

        const restored = await request(`/v1/accounts/${accountId}/snapshot`);
        expect(restored.status).toBe(200);
        const restoredBody = (await restored.json()) as { snapshot: SyncSnapshotV1 };
        expect(restoredBody.snapshot.users[0].remark).toBe(snapshot.users[0].remark);
    });

    it("rejects invalid snapshots before writing", async () => {
        const response = await request("/v1/accounts", {
            method: "POST",
            body: JSON.stringify({
                requestId: "request-invalid",
                snapshot: { schemaVersion: 1, users: [] },
            }),
        });

        expect(response.status).toBe(400);
        await expect(response.json()).resolves.toMatchObject({ error: "invalid_request" });
    });

    it("detects corrupted snapshot chunks", async () => {
        const created = await createRemoteAccount("request-corrupt", createSnapshot("corrupt"));
        const accountId = created.body.accountId as string;
        await env.DB.prepare(
            "UPDATE snapshot_chunks SET payload = ? " +
                "WHERE account_id = ? AND revision = 1 AND chunk_index = 0"
        )
            .bind(new TextEncoder().encode('{"schemaVersion":1}'), accountId)
            .run();

        const response = await request(`/v1/accounts/${accountId}/snapshot`);
        expect(response.status).toBe(500);
        await expect(response.json()).resolves.toMatchObject({ error: "snapshot_corrupt" });
    });
});
