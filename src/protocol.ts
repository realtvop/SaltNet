import { ApiError } from "./api-error";

export const MAX_ROWS = 30;
export const MAX_BODY_CHARS = 400_000;
const MAX_REQUEST_BYTES = 2_000_000;
const KINDS = new Set(["user", "history", "favorite", "meta"]);
const WRAPPED_METHODS = new Set(["GET", "POST", "PUT"]);

export interface EntityRow {
    kind: string;
    key: string;
    part: number;
    parts: number;
    deleted: boolean;
    /** Opaque to the Worker: it is stored and returned without being parsed. */
    body: string;
}

function invalid(message: string): never {
    throw new ApiError(400, "invalid_request", message);
}

export function assertId(value: unknown, field: string): string {
    if (typeof value !== "string" || value.length < 8 || value.length > 128) {
        return invalid(`${field} 必须是 8 至 128 个字符`);
    }
    return value;
}

function assertRequestSize(size: number): void {
    if (size > MAX_REQUEST_BYTES) {
        throw new ApiError(413, "request_too_large", "请求体超过允许大小");
    }
}

async function readText(request: Request): Promise<string> {
    assertRequestSize(Number(request.headers.get("Content-Length")));
    const text = await request.text();
    // UTF-8 needs at least one byte per UTF-16 unit, so this never rejects a valid body.
    assertRequestSize(text.length);
    return text;
}

/**
 * Browsers preflight every request that carries an Authorization header. A plain-text POST is
 * exempt, so it carries `{"method","accessToken"}` as its first line and the real body after it.
 * Anything else is returned as is, and authentication rejects it.
 */
export async function unwrapRequest(request: Request): Promise<Request> {
    if (
        request.method !== "POST" ||
        request.headers.has("Authorization") ||
        !request.headers.get("Content-Type")?.startsWith("text/plain")
    ) {
        return request;
    }
    assertRequestSize(Number(request.headers.get("Content-Length")));
    const bytes = new Uint8Array(await request.arrayBuffer());
    assertRequestSize(bytes.byteLength);
    const newline = bytes.indexOf(10);
    let envelope: { method?: unknown; accessToken?: unknown } | null;
    try {
        envelope = JSON.parse(new TextDecoder().decode(bytes.subarray(0, Math.max(newline, 0))));
    } catch {
        return request;
    }
    const { method, accessToken } = envelope ?? {};
    if (
        typeof method !== "string" ||
        !WRAPPED_METHODS.has(method) ||
        typeof accessToken !== "string" ||
        !/^[\x20-\x7e]+$/.test(accessToken)
    ) {
        return request;
    }
    return new Request(request.url, {
        method,
        headers: { Authorization: `Bearer ${accessToken}` },
        body: method === "GET" ? undefined : bytes.subarray(newline + 1),
    });
}

export async function parseCreateRequest(request: Request): Promise<string> {
    let value: unknown;
    try {
        value = JSON.parse(await readText(request));
    } catch (error) {
        if (error instanceof ApiError) throw error;
        return invalid("请求体不是有效的 JSON");
    }
    return assertId((value as { requestId?: unknown } | null)?.requestId, "requestId");
}

function parseHeader(line: string): Omit<EntityRow, "body"> {
    let value: Partial<EntityRow> | null;
    try {
        value = JSON.parse(line) as Partial<EntityRow> | null;
    } catch {
        return invalid("实体头不是有效的 JSON");
    }
    const { kind, key, part, parts, deleted } = value ?? {};
    if (
        typeof kind !== "string" ||
        !KINDS.has(kind) ||
        typeof key !== "string" ||
        !key ||
        key.length > 300 ||
        !Number.isSafeInteger(part) ||
        !Number.isSafeInteger(parts) ||
        Number(part) < 0 ||
        Number(part) >= Number(parts) ||
        typeof deleted !== "boolean"
    ) {
        return invalid("实体头字段无效");
    }
    return { kind, key, part: Number(part), parts: Number(parts), deleted };
}

/** A request body alternates between one header line and one body line per row. */
export async function parseRows(request: Request): Promise<EntityRow[]> {
    const lines = (await readText(request)).split("\n");
    if (lines.at(-1) === "") lines.pop();
    if (!lines.length || lines.length % 2 !== 0) return invalid("实体列表格式无效");
    if (lines.length / 2 > MAX_ROWS) {
        throw new ApiError(413, "too_many_rows", `单次最多写入 ${MAX_ROWS} 行`);
    }
    const rows: EntityRow[] = [];
    for (let index = 0; index < lines.length; index += 2) {
        const body = lines[index + 1];
        if (body.length > MAX_BODY_CHARS) {
            throw new ApiError(413, "row_too_large", "单行实体超过允许大小");
        }
        rows.push({ ...parseHeader(lines[index]), body });
    }
    return rows;
}
