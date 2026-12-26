import { env, exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

interface Row {
    kind: string;
    key: string;
    part: number;
    parts: number;
    deleted: boolean;
    body: string;
}

interface Meta {
    revision: number;
    lastOperationId: string | null;
    next: { kind: string; key: string; part: number } | null;
}

function row(key: string, body: string, extra: Partial<Row> = {}): Row {
    return { kind: "user", key, part: 0, parts: 1, deleted: false, body, ...extra };
}

function ndjson(rows: Row[]): string {
    return rows.map(({ body, ...header }) => `${JSON.stringify(header)}\n${body}\n`).join("");
}

function request(path: string, init: RequestInit = {}): Promise<Response> {
    const headers = new Headers(init.headers);
    headers.set("Authorization", "Bearer test-access-token");
    return exports.default.fetch(`https://sync.example/v2/accounts${path}`, { ...init, headers });
}

async function createAccount(requestId: string): Promise<string> {
    const response = await request("", { method: "POST", body: JSON.stringify({ requestId }) });
    expect(response.status).toBe(201);
    return ((await response.json()) as { accountId: string }).accountId;
}

function commit(accountId: string, base: number, op: string, rows: Row[]): Promise<Response> {
    return request(`/${accountId}/commit?base=${base}&op=${op}`, {
        method: "POST",
        body: ndjson(rows),
    });
}

async function changes(accountId: string, after: number): Promise<Meta & { rows: Row[] }> {
    const rows: Row[] = [];
    let cursor: Meta["next"] = null;
    for (;;) {
        const query = new URLSearchParams({ after: String(after) });
        if (cursor) {
            query.set("kind", cursor.kind);
            query.set("key", cursor.key);
            query.set("part", String(cursor.part));
        }
        const response = await request(`/${accountId}/changes?${query}`);
        expect(response.status).toBe(200);
        const lines = (await response.text()).split("\n");
        lines.pop();
        const meta = JSON.parse(lines[0]) as Meta;
        for (let index = 1; index < lines.length; index += 2) {
            rows.push({ ...JSON.parse(lines[index]), body: lines[index + 1] });
        }
        cursor = meta.next;
        if (!cursor) return { ...meta, rows };
    }
}

describe("entity storage", () => {
    it("creates one account per request ID", async () => {
        const accountId = await createAccount("request-idempotent");
        const retry = await request("", {
            method: "POST",
            body: JSON.stringify({ requestId: "request-idempotent" }),
        });
        expect(retry.status).toBe(200);
        await expect(retry.json()).resolves.toMatchObject({ accountId, revision: 1 });
    });

    it("commits rows and returns only those changed after a revision", async () => {
        const accountId = await createAccount("request-commit");
        await commit(accountId, 1, "operation-1", [row("a", '{"名":1}'), row("b", "{}")]);
        const second = await commit(accountId, 2, "operation-2", [row("a", "", { deleted: true })]);
        expect(second.status).toBe(200);

        const all = await changes(accountId, 0);
        expect(all).toMatchObject({ revision: 3, lastOperationId: "operation-2" });
        expect(all.rows).toEqual([row("a", "", { deleted: true }), row("b", "{}")]);
        expect((await changes(accountId, 2)).rows).toEqual([row("a", "", { deleted: true })]);
        expect((await changes(accountId, 3)).rows).toEqual([]);
    });

    it("rejects a stale base and accepts a retry of the last operation", async () => {
        const accountId = await createAccount("request-conflict");
        await commit(accountId, 1, "operation-1", [row("a", "1")]);

        const stale = await commit(accountId, 1, "operation-2", [row("a", "2")]);
        expect(stale.status).toBe(409);
        await expect(stale.json()).resolves.toMatchObject({
            error: "version_conflict",
            currentRevision: 2,
        });
        const retry = await commit(accountId, 1, "operation-1", [row("a", "1")]);
        expect(retry.status).toBe(200);
        await expect(retry.json()).resolves.toMatchObject({ revision: 2 });
        expect((await changes(accountId, 0)).rows).toEqual([row("a", "1")]);
    });

    it("applies a staged upload atomically and tombstones what it replaces", async () => {
        const accountId = await createAccount("request-upload");
        await commit(accountId, 1, "operation-1", [row("old", "1"), row("kept", "1")]);
        const upload = `/${accountId}/uploads/upload-0001`;
        for (const rows of [[row("kept", "2")], [row("new", "3")]]) {
            const staged = await request(upload, { method: "PUT", body: ndjson(rows) });
            expect(staged.status).toBe(200);
        }
        expect((await changes(accountId, 0)).revision).toBe(2);

        const incomplete = await request(`${upload}/commit?base=2&rows=3&replace=1`, {
            method: "POST",
        });
        expect(incomplete.status).toBe(409);

        const committed = await request(`${upload}/commit?base=2&rows=2&replace=1`, {
            method: "POST",
        });
        expect(committed.status).toBe(200);
        expect((await changes(accountId, 2)).rows).toEqual([
            row("kept", "2"),
            row("new", "3"),
            row("old", "", { deleted: true }),
        ]);
        const left = await env.DB.prepare("SELECT COUNT(*) AS total FROM uploads").first("total");
        expect(left).toBe(0);
    });

    it("pages large change sets by size without losing rows", async () => {
        const accountId = await createAccount("request-paging");
        const body = "x".repeat(400_000);
        const keys = ["a", "b", "c", "d", "e", "f", "g"];
        await commit(
            accountId,
            1,
            "operation-1",
            keys.slice(0, 4).map((key) => row(key, body))
        );
        await commit(
            accountId,
            2,
            "operation-2",
            keys.slice(4).map((key) => row(key, body))
        );
        const first = await request(`/${accountId}/changes?after=0`);
        expect(JSON.parse((await first.text()).split("\n")[0]).next).toEqual({
            kind: "user",
            key: "e",
            part: 0,
        });
        expect((await changes(accountId, 0)).rows.map((item) => item.key)).toEqual(keys);
    });

    it("returns up to 1000 small rows per page", async () => {
        const accountId = await createAccount("request-row-paging");
        await env.DB.prepare(
            "WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 1001) " +
                "INSERT INTO entities (account_id, kind, key, part, parts, deleted, body, revision) " +
                "SELECT ?, 'history', printf('%04d', i), 0, 1, 0, '[]', 1 FROM n"
        )
            .bind(accountId)
            .run();
        const first = await request(`/${accountId}/changes?after=0`);
        expect(JSON.parse((await first.text()).split("\n")[0]).next).toEqual({
            kind: "history",
            key: "1000",
            part: 0,
        });
        const { rows } = await changes(accountId, 0);
        expect(new Set(rows.map((item) => item.key)).size).toBe(1001);
        expect(rows).toHaveLength(1001);
    });

    it("serves plain-text requests that carry the token in the body", async () => {
        const accountId = await createAccount("request-plain-text");
        function plain(path: string, first: unknown, body = ""): Promise<Response> {
            return exports.default.fetch(`https://sync.example/v2/accounts${path}`, {
                method: "POST",
                headers: { "Content-Type": "text/plain" },
                body: `${typeof first === "string" ? first : JSON.stringify(first)}\n${body}`,
            });
        }
        const accessToken = "test-access-token";
        const post = { method: "POST", accessToken };

        const created = await plain("", post, JSON.stringify({ requestId: "request-plain-text" }));
        expect(await created.json()).toMatchObject({ accountId });
        const committed = await plain(
            `/${accountId}/commit?base=1&op=operation-1`,
            post,
            ndjson([row("a", '"😀"')])
        );
        expect(committed.status).toBe(200);
        const upload = `/${accountId}/uploads/operation-2`;
        const staged = await plain(upload, { method: "PUT", accessToken }, ndjson([row("b", "2")]));
        expect(staged.status).toBe(200);
        expect((await plain(`${upload}/commit?base=2&rows=1&replace=0`, post)).status).toBe(200);

        const page = await plain(`/${accountId}/changes?after=0`, { method: "GET", accessToken });
        expect(page.headers.get("access-control-allow-origin")).toBe("*");
        expect(await page.text()).toBe(
            await (await request(`/${accountId}/changes?after=0`)).text()
        );

        const changesPath = `/${accountId}/changes?after=0`;
        for (const first of [
            { method: "GET", accessToken: "wrong-access-token" },
            { method: "DELETE", accessToken },
            { method: "GET", accessToken: "bad\ntoken" },
            "not json",
            "null",
        ]) {
            expect((await plain(changesPath, first)).status).toBe(401);
        }
        expect((await plain(changesPath, post, "x".repeat(2_000_001))).status).toBe(413);
    });

    it("rejects oversized and malformed writes", async () => {
        const accountId = await createAccount("request-limits");
        const tooMany = await commit(
            accountId,
            1,
            "operation-1",
            Array.from({ length: 31 }, (_, index) => row(`key-${index}`, "1"))
        );
        expect(tooMany.status).toBe(413);
        const tooLarge = await commit(accountId, 1, "operation-1", [row("a", "x".repeat(400_001))]);
        expect(tooLarge.status).toBe(413);
        const unknownKind = await commit(accountId, 1, "operation-1", [
            row("a", "1", { kind: "other" }),
        ]);
        expect(unknownKind.status).toBe(400);
        expect((await changes(accountId, 0)).revision).toBe(1);
    });
});
