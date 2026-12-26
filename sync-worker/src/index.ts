import { normalizeAccountId } from "./account-id";
import { ApiError } from "./api-error";
import { authenticateRequest, authorizeSyncAccount } from "./auth";
import type { AppEnv } from "./env";
import { apiErrorResponse, jsonResponse, ndjsonResponse, preflightResponse } from "./http";
import { assertId, parseCreateRequest, parseRows, unwrapRequest } from "./protocol";
import {
    commitRows,
    commitUpload,
    createAccount,
    readChanges,
    stageRows,
    type Cursor,
} from "./store";

const ACCOUNT_ROUTE = /^\/v2\/accounts\/([^/]+)\/(changes|commit|uploads\/([^/]+)(\/commit)?)$/;

function decode(encoded: string): string {
    try {
        return decodeURIComponent(encoded);
    } catch {
        throw new ApiError(400, "invalid_request", "请求地址无效");
    }
}

function integer(params: URLSearchParams, name: string, minimum: number): number {
    const raw = params.get(name);
    const value = raw === null ? Number.NaN : Number(raw);
    if (!Number.isSafeInteger(value) || value < minimum) {
        throw new ApiError(400, "invalid_request", `${name} 无效`);
    }
    return value;
}

function parseCursor(params: URLSearchParams): Cursor | null {
    const kind = params.get("kind");
    if (kind === null) return null;
    return { kind, key: params.get("key") ?? "", part: integer(params, "part", 0) };
}

function methodNotAllowed(allow: string): Response {
    return jsonResponse({ error: "method_not_allowed", message: "请求方法不受支持" }, 405, {
        Allow: allow,
    });
}

async function routeRequest(received: Request, env: AppEnv): Promise<Response> {
    const url = new URL(received.url);
    const notFound = () => jsonResponse({ error: "not_found", message: "接口不存在" }, 404);

    if (received.method === "OPTIONS") return preflightResponse();

    if (received.method === "GET" && url.pathname === "/health") {
        return jsonResponse({ service: "saltnet-sync", status: "ok", apiVersion: 2 });
    }

    if (!url.pathname.startsWith("/v2/")) return notFound();

    const request = await unwrapRequest(received);
    const principal = await authenticateRequest(request, env);

    if (url.pathname === "/v2/accounts") {
        if (request.method !== "POST") return methodNotAllowed("POST");
        const { account, created } = await createAccount(env.DB, await parseCreateRequest(request));
        return jsonResponse(account, created ? 201 : 200);
    }

    const match = url.pathname.match(ACCOUNT_ROUTE);
    if (!match) return notFound();
    const [, encodedAccountId, action, encodedUploadId, commitSuffix] = match;
    const accountId = normalizeAccountId(decode(encodedAccountId));
    authorizeSyncAccount(principal, accountId);
    const params = url.searchParams;

    if (action === "changes") {
        if (request.method !== "GET") return methodNotAllowed("GET");
        const after = integer(params, "after", 0);
        return ndjsonResponse(await readChanges(env.DB, accountId, after, parseCursor(params)));
    }
    if (action === "commit") {
        if (request.method !== "POST") return methodNotAllowed("POST");
        const options = {
            baseRevision: integer(params, "base", 1),
            operationId: assertId(params.get("op"), "op"),
        };
        return jsonResponse(await commitRows(env.DB, accountId, options, await parseRows(request)));
    }

    const uploadId = assertId(decode(encodedUploadId), "uploadId");
    if (commitSuffix) {
        if (request.method !== "POST") return methodNotAllowed("POST");
        return jsonResponse(
            await commitUpload(env.DB, accountId, {
                baseRevision: integer(params, "base", 1),
                operationId: uploadId,
                rowCount: integer(params, "rows", 0),
                replace: params.get("replace") === "1",
            })
        );
    }
    if (request.method !== "PUT") return methodNotAllowed("PUT");
    await stageRows(env.DB, accountId, uploadId, await parseRows(request));
    return jsonResponse({ staged: true });
}

export default {
    async fetch(request, env): Promise<Response> {
        try {
            return await routeRequest(request, env);
        } catch (error) {
            if (error instanceof ApiError) return apiErrorResponse(error);
            console.error("Unhandled request error", {
                name: error instanceof Error ? error.name : "UnknownError",
                message: error instanceof Error ? error.message : "Unknown failure",
            });
            return apiErrorResponse(
                new ApiError(500, "internal_error", "服务端处理请求时发生错误")
            );
        }
    },
} satisfies ExportedHandler<AppEnv>;
