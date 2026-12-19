import { normalizeAccountId } from "./account-id";
import { ApiError } from "./api-error";
import { authenticateRequest, authorizeSyncAccount } from "./auth";
import type { AppEnv } from "./env";
import { apiErrorResponse, jsonResponse, preflightResponse } from "./http";
import {
    parseCreateAccountRequest,
    parsePushChangesRequest,
    parseReplaceSnapshotRequest,
} from "./protocol";
import { createAccount, getSnapshot } from "./snapshot-store";
import { pullChanges, pushChanges, replaceSnapshot } from "./sync-store";

const SNAPSHOT_ROUTE = /^\/v1\/accounts\/([^/]+)\/snapshot$/;
const PUSH_ROUTE = /^\/v1\/accounts\/([^/]+)\/push$/;
const CHANGES_ROUTE = /^\/v1\/accounts\/([^/]+)\/changes$/;

function parseAccountId(encoded: string): string {
    try {
        return normalizeAccountId(decodeURIComponent(encoded));
    } catch (error) {
        if (error instanceof ApiError) throw error;
        throw new ApiError(400, "invalid_account_id", "同步账户 ID 格式无效");
    }
}

async function routeRequest(request: Request, env: AppEnv): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === "OPTIONS") return preflightResponse();

    if (request.method === "GET" && url.pathname === "/health") {
        return jsonResponse({
            service: "saltnet-sync",
            status: "ok",
            apiVersion: 1,
        });
    }

    if (!url.pathname.startsWith("/v1/")) {
        return jsonResponse({ error: "not_found", message: "接口不存在" }, 404);
    }

    const principal = await authenticateRequest(request, env);

    if (url.pathname === "/v1/accounts" && request.method === "POST") {
        const body = await parseCreateAccountRequest(request);
        const result = await createAccount(env.DB, body.requestId, body.snapshot);
        return jsonResponse(
            {
                accountId: result.accountId,
                revision: result.revision,
                createdAt: result.createdAt,
                updatedAt: result.updatedAt,
            },
            result.created ? 201 : 200
        );
    }

    const snapshotMatch = url.pathname.match(SNAPSHOT_ROUTE);
    if (snapshotMatch) {
        const accountId = parseAccountId(snapshotMatch[1]);
        authorizeSyncAccount(principal, accountId);

        if (request.method === "GET") {
            return jsonResponse(await getSnapshot(env.DB, accountId));
        }
        if (request.method === "PUT") {
            const body = await parseReplaceSnapshotRequest(request);
            return jsonResponse(
                await replaceSnapshot(
                    env.DB,
                    accountId,
                    body.baseRevision,
                    body.operationId,
                    body.snapshot
                )
            );
        }
        return jsonResponse({ error: "method_not_allowed", message: "请求方法不受支持" }, 405, {
            Allow: "GET, PUT",
        });
    }

    const pushMatch = url.pathname.match(PUSH_ROUTE);
    if (pushMatch) {
        const accountId = parseAccountId(pushMatch[1]);
        authorizeSyncAccount(principal, accountId);
        if (request.method !== "POST") {
            return jsonResponse({ error: "method_not_allowed", message: "请求方法不受支持" }, 405, {
                Allow: "POST",
            });
        }
        const body = await parsePushChangesRequest(request);
        return jsonResponse(
            await pushChanges(
                env.DB,
                accountId,
                body.baseRevision,
                body.operationId,
                body.mutations
            )
        );
    }

    const changesMatch = url.pathname.match(CHANGES_ROUTE);
    if (changesMatch) {
        const accountId = parseAccountId(changesMatch[1]);
        authorizeSyncAccount(principal, accountId);
        if (request.method !== "GET") {
            return jsonResponse({ error: "method_not_allowed", message: "请求方法不受支持" }, 405, {
                Allow: "GET",
            });
        }
        const encodedAfterRevision = url.searchParams.get("afterRevision");
        const afterRevision =
            encodedAfterRevision === null ? Number.NaN : Number(encodedAfterRevision);
        if (!Number.isSafeInteger(afterRevision) || afterRevision < 0) {
            throw new ApiError(400, "invalid_cursor", "afterRevision 必须是非负整数");
        }
        return jsonResponse(await pullChanges(env.DB, accountId, afterRevision));
    }

    return jsonResponse({ error: "not_found", message: "接口不存在" }, 404);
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
