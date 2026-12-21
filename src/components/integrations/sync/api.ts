import type {
    CreateSyncAccountRequestV1,
    PullSyncChangesResponseV1,
    PushSyncChangesRequestV1,
    ReplaceSyncSnapshotRequestV1,
    SyncAccountMetadataV1,
    SyncCommitResultV1,
    SyncSnapshotResponseV1,
} from "./protocol";
import type { SyncBindingV1 } from "./state";
import { parseSyncMutations } from "./protocol";
import { parseSaltNetSyncSnapshot } from "./snapshot";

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

function isObject(value: unknown): value is Record<string, unknown> {
    return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function numberField(value: Record<string, unknown>, field: string): number {
    const fieldValue = value[field];
    if (!Number.isFinite(fieldValue)) throw new Error(`同步响应缺少 ${field}`);
    return Number(fieldValue);
}

function stringField(value: Record<string, unknown>, field: string): string {
    const fieldValue = value[field];
    if (typeof fieldValue !== "string" || !fieldValue) throw new Error(`同步响应缺少 ${field}`);
    return fieldValue;
}

function parseMetadata(value: unknown): SyncAccountMetadataV1 {
    if (!isObject(value)) throw new Error("同步账户响应无效");
    return {
        accountId: stringField(value, "accountId"),
        revision: numberField(value, "revision"),
        createdAt: numberField(value, "createdAt"),
        updatedAt: numberField(value, "updatedAt"),
    };
}

async function readResponseJson(response: Response): Promise<unknown> {
    try {
        return await response.json();
    } catch {
        throw new SyncApiError(response.status, "invalid_response", "同步服务返回了无效响应");
    }
}

export class SaltNetSyncApi {
    constructor(
        private readonly serviceUrl: string,
        private readonly accessToken: string,
        private readonly fetchImplementation: Fetch = globalThis.fetch.bind(globalThis)
    ) {}

    private async request(path: string, init: RequestInit = {}): Promise<unknown> {
        const headers = new Headers(init.headers);
        headers.set("Authorization", `Bearer ${this.accessToken}`);
        if (init.body) headers.set("Content-Type", "application/json");
        const response = await this.fetchImplementation(`${this.serviceUrl}${path}`, {
            ...init,
            cache: "no-store",
            headers,
        });
        const body = await readResponseJson(response);
        if (!response.ok) {
            const error = isObject(body) ? body : {};
            const code = typeof error.error === "string" ? error.error : "request_failed";
            const message = typeof error.message === "string" ? error.message : "同步请求失败";
            const { error: _error, message: _message, ...details } = error;
            throw new SyncApiError(response.status, code, message, details);
        }
        return body;
    }

    async createAccount(body: CreateSyncAccountRequestV1): Promise<SyncAccountMetadataV1> {
        return parseMetadata(
            await this.request("/v1/accounts", { method: "POST", body: JSON.stringify(body) })
        );
    }

    async getSnapshot(accountId: string): Promise<SyncSnapshotResponseV1> {
        const body = await this.request(`/v1/accounts/${encodeURIComponent(accountId)}/snapshot`);
        const metadata = parseMetadata(body);
        if (!isObject(body)) throw new Error("同步快照响应无效");
        return { ...metadata, snapshot: parseSaltNetSyncSnapshot(body.snapshot) };
    }

    async replaceSnapshot(
        accountId: string,
        body: ReplaceSyncSnapshotRequestV1
    ): Promise<SyncCommitResultV1> {
        return this.parseCommit(
            await this.request(`/v1/accounts/${encodeURIComponent(accountId)}/snapshot`, {
                method: "PUT",
                body: JSON.stringify(body),
            })
        );
    }

    async pushChanges(
        accountId: string,
        body: PushSyncChangesRequestV1
    ): Promise<SyncCommitResultV1> {
        return this.parseCommit(
            await this.request(`/v1/accounts/${encodeURIComponent(accountId)}/push`, {
                method: "POST",
                body: JSON.stringify(body),
            })
        );
    }

    async pullChanges(
        accountId: string,
        afterRevision: number
    ): Promise<PullSyncChangesResponseV1> {
        const body = await this.request(
            `/v1/accounts/${encodeURIComponent(accountId)}/changes?afterRevision=${afterRevision}`
        );
        if (!isObject(body) || !Array.isArray(body.changes)) {
            throw new Error("同步变更响应无效");
        }
        return {
            accountId: stringField(body, "accountId"),
            fromRevision: numberField(body, "fromRevision"),
            toRevision: numberField(body, "toRevision"),
            currentRevision: numberField(body, "currentRevision"),
            requiresSnapshot: body.requiresSnapshot === true,
            hasMore: body.hasMore === true,
            changes: body.changes.map((change, index) => {
                if (!isObject(change)) throw new Error(`同步变更 ${index + 1} 无效`);
                return {
                    operationId: stringField(change, "operationId"),
                    baseRevision: numberField(change, "baseRevision"),
                    revision: numberField(change, "revision"),
                    mutations: parseSyncMutations(change.mutations),
                };
            }),
        };
    }

    private parseCommit(value: unknown): SyncCommitResultV1 {
        const metadata = parseMetadata(value);
        if (!isObject(value) || typeof value.applied !== "boolean") {
            throw new Error("同步提交响应无效");
        }
        return {
            ...metadata,
            currentRevision: numberField(value, "currentRevision"),
            applied: value.applied,
        };
    }
}

export function createSyncApi(binding: SyncBindingV1, fetchImplementation?: Fetch): SaltNetSyncApi {
    return new SaltNetSyncApi(
        binding.serviceUrl,
        binding.authentication.accessToken,
        fetchImplementation
    );
}
