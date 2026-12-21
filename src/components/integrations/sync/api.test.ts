import { describe, expect, it, vi } from "vitest";
import { SaltNetSyncApi, SyncApiError } from "./api";

function response(body: unknown, status = 200): Response {
    return Response.json(body, { status });
}

function createSnapshot() {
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
    } as const;
}

describe("saltNet Sync API client", () => {
    it("calls the default browser fetch with its global receiver", async () => {
        vi.stubGlobal("fetch", function (this: unknown) {
            expect(this === globalThis).toBe(true);
            return Promise.resolve(
                response({
                    accountId: "ABCD-1234",
                    revision: 1,
                    createdAt: 1,
                    updatedAt: 2,
                    snapshot: createSnapshot(),
                })
            );
        });
        try {
            const api = new SaltNetSyncApi("https://sync.example", "deployment-secret");
            expect((await api.getSnapshot("ABCD-1234")).revision).toBe(1);
        } finally {
            vi.unstubAllGlobals();
        }
    });

    it("sends the deployment token and parses complete snapshots", async () => {
        const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
            response({
                accountId: "ABCD-1234",
                revision: 3,
                createdAt: 1,
                updatedAt: 2,
                snapshot: createSnapshot(),
            })
        );
        const api = new SaltNetSyncApi(
            "https://sync.example",
            "deployment-secret",
            fetchMock as typeof fetch
        );

        const result = await api.getSnapshot("ABCD-1234");

        expect(result).toMatchObject({ accountId: "ABCD-1234", revision: 3 });
        expect(fetchMock).toHaveBeenCalledOnce();
        const [url, initValue] = fetchMock.mock.calls[0];
        const init = initValue as RequestInit;
        expect(url).toBe("https://sync.example/v1/accounts/ABCD-1234/snapshot");
        expect(init.cache).toBe("no-store");
        expect((init.headers as Headers).get("Authorization")).toBe("Bearer deployment-secret");
    });

    it("preserves structured API conflict details without exposing request secrets", async () => {
        const fetchMock = vi.fn(async () =>
            response(
                {
                    error: "version_conflict",
                    message: "云端版本已经变化",
                    currentRevision: 7,
                },
                409
            )
        );
        const api = new SaltNetSyncApi(
            "https://sync.example",
            "deployment-secret",
            fetchMock as typeof fetch
        );

        const error = await api
            .pushChanges("ABCD-1234", {
                baseRevision: 3,
                operationId: "operation-1",
                mutations: [{ type: "settings.patch", values: { showDxScoreInB50: true } }],
            })
            .catch(value => value as SyncApiError);

        expect(error).toBeInstanceOf(SyncApiError);
        expect(error).toMatchObject({
            status: 409,
            code: "version_conflict",
            message: "云端版本已经变化",
            details: { currentRevision: 7 },
        });
        expect(JSON.stringify(error)).not.toContain("deployment-secret");
    });

    it("validates pulled mutation batches before returning them", async () => {
        const fetchMock = vi.fn(async () =>
            response({
                accountId: "ABCD-1234",
                fromRevision: 3,
                toRevision: 4,
                currentRevision: 4,
                requiresSnapshot: false,
                hasMore: false,
                changes: [
                    {
                        operationId: "operation-remote",
                        baseRevision: 3,
                        revision: 4,
                        mutations: [{ type: "settings.patch", values: { showDxScoreInB50: true } }],
                    },
                ],
            })
        );
        const api = new SaltNetSyncApi(
            "https://sync.example",
            "deployment-secret",
            fetchMock as typeof fetch
        );

        await expect(api.pullChanges("ABCD-1234", 3)).resolves.toMatchObject({
            toRevision: 4,
            changes: [{ revision: 4, mutations: [{ type: "settings.patch" }] }],
        });

        fetchMock.mockResolvedValueOnce(
            response({
                accountId: "ABCD-1234",
                fromRevision: 3,
                toRevision: 4,
                currentRevision: 4,
                requiresSnapshot: false,
                hasMore: false,
                changes: [
                    {
                        operationId: "operation-invalid",
                        baseRevision: 3,
                        revision: 4,
                        mutations: [{ type: "unknown" }],
                    },
                ],
            })
        );
        await expect(api.pullChanges("ABCD-1234", 3)).rejects.toThrow("同步修改 1 字段无效");
    });
});
