import type { SyncAccountV2, SyncChangesPageV2, SyncCursorV2, SyncRowV2 } from "./protocol";
import type { SyncBindingV1 } from "./state";

export class SyncApiError extends Error {
    constructor(
        readonly status: number,
        readonly code: string,
        message: string,
        readonly details: Record<string, unknown> = {}
    ) {
        super(message);
        this.name = "SyncApiError";
    }
}

type Fetch = typeof globalThis.fetch;

interface SyncRequest {
    method?: "GET" | "POST" | "PUT";
    type?: string;
    body?: string;
}

/** Services found not to understand plain-text requests, remembered until the page reloads. */
const headerOnlyServices = new Set<string>();

function isObject(value: unknown): value is Record<string, unknown> {
    return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function parseAccount(value: unknown): SyncAccountV2 {
    if (
        !isObject(value) ||
        typeof value.accountId !== "string" ||
        !Number.isSafeInteger(value.revision) ||
        !Number.isFinite(value.createdAt) ||
        !Number.isFinite(value.updatedAt)
    ) {
        throw new Error("同步账户响应无效");
    }
    return {
        accountId: value.accountId,
        revision: Number(value.revision),
        lastOperationId: typeof value.lastOperationId === "string" ? value.lastOperationId : null,
        createdAt: Number(value.createdAt),
        updatedAt: Number(value.updatedAt),
    };
}

function serializeRows(rows: SyncRowV2[]): string {
    return rows.map(({ body, ...header }) => `${JSON.stringify(header)}\n${body}\n`).join("");
}

function parsePage(text: string): SyncChangesPageV2 {
    const lines = text.split("\n");
    if (lines.at(-1) === "") lines.pop();
    if (lines.length % 2 !== 1) throw new Error("同步变更响应无效");
    const meta = JSON.parse(lines[0]) as Record<string, unknown>;
    const rows: SyncRowV2[] = [];
    for (let index = 1; index < lines.length; index += 2) {
        const header = JSON.parse(lines[index]) as Omit<SyncRowV2, "body">;
        rows.push({ ...header, body: lines[index + 1] });
    }
    return { ...parseAccount(meta), next: (meta.next as SyncCursorV2 | null) ?? null, rows };
}

async function readError(response: Response): Promise<SyncApiError> {
    let body: unknown;
    try {
        body = await response.json();
    } catch {
        return new SyncApiError(response.status, "invalid_response", "同步服务返回了无效响应");
    }
    const error = isObject(body) ? body : {};
    const code = typeof error.error === "string" ? error.error : "request_failed";
    const message = typeof error.message === "string" ? error.message : "同步请求失败";
    const { error: _error, message: _message, ...details } = error;
    return new SyncApiError(response.status, code, message, details);
}

export class SaltNetSyncApi {
    constructor(
        private readonly serviceUrl: string,
        private readonly accessToken: string,
        private readonly fetchImplementation: Fetch = globalThis.fetch.bind(globalThis)
    ) {}

    private send(path: string, method: string, headers: HeadersInit, body?: string) {
        return this.fetchImplementation(`${this.serviceUrl}/v2/accounts${path}`, {
            method,
            cache: "no-store",
            headers,
            body,
        });
    }

    /**
     * An Authorization header makes the browser preflight every new URL. A plain-text POST with the
     * token in its first body line does not need that round trip.
     */
    private async request(
        path: string,
        { method = "GET", type, body }: SyncRequest = {}
    ): Promise<Response> {
        if (!headerOnlyServices.has(this.serviceUrl)) {
            const envelope = JSON.stringify({ method, accessToken: this.accessToken });
            const response = await this.send(
                path,
                "POST",
                { "Content-Type": "text/plain" },
                `${envelope}\n${body ?? ""}`
            );
            if (response.ok) return response;
            if (response.status !== 401) throw await readError(response);
        }
        // Workers deployed before the plain-text form answer it with 401 and change nothing.
        const response = await this.send(
            path,
            method,
            {
                Authorization: `Bearer ${this.accessToken}`,
                ...(type && { "Content-Type": type }),
            },
            body
        );
        if (response.status !== 401) headerOnlyServices.add(this.serviceUrl);
        if (!response.ok) throw await readError(response);
        return response;
    }

    private async account(path: string, init: SyncRequest): Promise<SyncAccountV2> {
        return parseAccount(await (await this.request(path, init)).json());
    }

    createAccount(requestId: string): Promise<SyncAccountV2> {
        return this.account("", {
            method: "POST",
            type: "application/json",
            body: JSON.stringify({ requestId }),
        });
    }

    async getChanges(
        accountId: string,
        after: number,
        cursor: SyncCursorV2 | null = null
    ): Promise<SyncChangesPageV2> {
        const query = new URLSearchParams({ after: String(after) });
        if (cursor) {
            query.set("kind", cursor.kind);
            query.set("key", cursor.key);
            query.set("part", String(cursor.part));
        }
        const response = await this.request(`/${encodeURIComponent(accountId)}/changes?${query}`);
        return parsePage(await response.text());
    }

    /** Writes one request's worth of rows atomically. */
    commit(
        accountId: string,
        baseRevision: number,
        operationId: string,
        rows: SyncRowV2[]
    ): Promise<SyncAccountV2> {
        const query = new URLSearchParams({ base: String(baseRevision), op: operationId });
        return this.account(`/${encodeURIComponent(accountId)}/commit?${query}`, {
            method: "POST",
            type: "application/x-ndjson",
            body: serializeRows(rows),
        });
    }

    async stage(accountId: string, uploadId: string, rows: SyncRowV2[]): Promise<void> {
        await this.request(
            `/${encodeURIComponent(accountId)}/uploads/${encodeURIComponent(uploadId)}`,
            {
                method: "PUT",
                type: "application/x-ndjson",
                body: serializeRows(rows),
            }
        );
    }

    commitUpload(
        accountId: string,
        uploadId: string,
        options: { baseRevision: number; rowCount: number; replace: boolean }
    ): Promise<SyncAccountV2> {
        const query = new URLSearchParams({
            base: String(options.baseRevision),
            rows: String(options.rowCount),
            replace: options.replace ? "1" : "0",
        });
        return this.account(
            `/${encodeURIComponent(accountId)}/uploads/${encodeURIComponent(uploadId)}/commit?${query}`,
            { method: "POST" }
        );
    }
}

export function createSyncApi(binding: SyncBindingV1, fetchImplementation?: Fetch): SaltNetSyncApi {
    return new SaltNetSyncApi(
        binding.serviceUrl,
        binding.authentication.accessToken,
        fetchImplementation
    );
}
