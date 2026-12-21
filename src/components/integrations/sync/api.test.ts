import { describe, expect, it, vi } from "vitest";
import { SaltNetSyncApi, SyncApiError } from "./api";

const ACCOUNT = {
    accountId: "ABCD-1234",
    revision: 3,
    lastOperationId: null,
    createdAt: 1,
    updatedAt: 2,
};

function createApi(fetchImplementation?: typeof fetch) {
    return new SaltNetSyncApi("https://sync.example", "deployment-secret", fetchImplementation);
}

describe("saltNet Sync API client", () => {
    it("calls the default browser fetch with its global receiver", async () => {
        vi.stubGlobal("fetch", function (this: unknown) {
            expect(this === globalThis).toBe(true);
            return Promise.resolve(Response.json(ACCOUNT));
        });
        try {
            expect((await createApi().createAccount("request-1")).revision).toBe(3);
        } finally {
            vi.unstubAllGlobals();
        }
    });

    it("sends the deployment token and keeps row bodies unparsed", async () => {
        const header = { kind: "user", key: "a", part: 0, parts: 1, deleted: false };
        const fetchMock = vi.fn(
            async (_input: RequestInfo | URL, _init?: RequestInit) =>
                new Response(
                    `${JSON.stringify({ ...ACCOUNT, next: null })}\n${JSON.stringify(header)}\n{"名":1}\n`
                )
        );

        const page = await createApi(fetchMock as typeof fetch).getChanges("ABCD-1234", 2);

        expect(page).toMatchObject({ revision: 3, next: null });
        expect(page.rows).toEqual([{ ...header, body: '{"名":1}' }]);
        const [url, init] = fetchMock.mock.calls[0];
        expect(url).toBe("https://sync.example/v2/accounts/ABCD-1234/changes?after=2");
        expect(init?.cache).toBe("no-store");
        expect((init?.headers as Headers).get("Authorization")).toBe("Bearer deployment-secret");
    });

    it("preserves structured API conflict details without exposing request secrets", async () => {
        const fetchMock = vi.fn(async () =>
            Response.json(
                { error: "version_conflict", message: "云端版本已经变化", currentRevision: 7 },
                { status: 409 }
            )
        );

        const error = await createApi(fetchMock as typeof fetch)
            .commit("ABCD-1234", 3, "operation-1", [])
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
});
