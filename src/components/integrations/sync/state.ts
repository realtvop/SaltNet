import type { SyncMutationV1 } from "./protocol";
import type { SaltNetSyncSnapshotV1 } from "./type";
import localForage from "localforage";
import { parseSyncMutations } from "./protocol";
import { parseSaltNetSyncSnapshot } from "./snapshot";

const SYNC_STATE_KEY = "saltnetSyncClientStateV1";
const ACCOUNT_ID_PATTERN = /^[0-9A-Z]{4}-[0-9A-Z]{4}$/;

export interface DeploymentTokenAuthenticationV1 {
    kind: "deployment-token";
    accessToken: string;
}

export interface DeferredAccountAuthorizationV1 {
    kind: "none";
}

export interface SyncBindingV1 {
    serviceUrl: string;
    accountId: string;
    authentication: DeploymentTokenAuthenticationV1;
    accountAuthorization: DeferredAccountAuthorizationV1;
}

export interface PendingSyncOperationV1 {
    operationId: string;
    baseRevision: number;
    createdAt: number;
    mutations: SyncMutationV1[];
}

export interface SyncClientStateV1 {
    schemaVersion: 1;
    deviceId: string;
    binding: SyncBindingV1 | null;
    baseRevision: number | null;
    baseSnapshot: SaltNetSyncSnapshotV1 | null;
    pendingOperations: PendingSyncOperationV1[];
    lastSyncedAt: number | null;
}

function createId(prefix: string): string {
    const value =
        globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    return `${prefix}-${value}`;
}

export function createSyncRequestId(): string {
    return createId("request");
}

export function createSyncOperationId(): string {
    return createId("operation");
}

function clone<T>(value: T): T {
    return structuredClone(value);
}

function isObject(value: unknown): value is Record<string, unknown> {
    return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function normalizeSyncServiceUrl(value: string): string {
    const trimmed = value.trim();
    let url: URL;
    try {
        url = new URL(trimmed);
    } catch {
        throw new Error("同步服务地址无效");
    }
    if (url.protocol !== "https:" && url.protocol !== "http:") {
        throw new Error("同步服务地址必须使用 HTTP 或 HTTPS");
    }
    if (url.username || url.password || url.search || url.hash) {
        throw new Error("同步服务地址不能包含凭据、查询参数或片段");
    }
    return url.toString().replace(/\/$/, "");
}

/** Formats a partially typed or pasted account ID as `XXXX-XXXX`. */
export function formatSyncAccountIdInput(value: string): string {
    const compact = value
        .normalize("NFKC")
        .toUpperCase()
        .replace(/[^0-9A-Z]/g, "")
        .slice(0, 8);
    // The dash appears with the fifth character, so Backspace never gets stuck on it.
    return compact.length > 4 ? `${compact.slice(0, 4)}-${compact.slice(4)}` : compact;
}

export function normalizeSyncAccountId(value: string): string {
    const compact = value.trim().toUpperCase().replace(/-/g, "");
    const accountId = compact.length === 8 ? `${compact.slice(0, 4)}-${compact.slice(4)}` : value;
    if (!ACCOUNT_ID_PATTERN.test(accountId)) throw new Error("同步账户 ID 格式无效");
    return accountId;
}

export function createSyncBinding(input: {
    serviceUrl: string;
    accountId: string;
    accessToken: string;
}): SyncBindingV1 {
    const accessToken = input.accessToken.trim();
    if (accessToken.length < 8) throw new Error("同步访问 Token 至少需要 8 个字符");
    return {
        serviceUrl: normalizeSyncServiceUrl(input.serviceUrl),
        accountId: normalizeSyncAccountId(input.accountId),
        authentication: { kind: "deployment-token", accessToken },
        accountAuthorization: { kind: "none" },
    };
}

export function createEmptySyncClientState(): SyncClientStateV1 {
    return {
        schemaVersion: 1,
        deviceId: createId("device"),
        binding: null,
        baseRevision: null,
        baseSnapshot: null,
        pendingOperations: [],
        lastSyncedAt: null,
    };
}

function parseBinding(value: unknown): SyncBindingV1 {
    if (
        !isObject(value) ||
        !isObject(value.authentication) ||
        !isObject(value.accountAuthorization)
    ) {
        throw new Error("同步绑定状态无效");
    }
    if (
        value.authentication.kind !== "deployment-token" ||
        typeof value.authentication.accessToken !== "string" ||
        value.accountAuthorization.kind !== "none" ||
        typeof value.serviceUrl !== "string" ||
        typeof value.accountId !== "string"
    ) {
        throw new Error("同步绑定字段无效");
    }
    return createSyncBinding({
        serviceUrl: value.serviceUrl,
        accountId: value.accountId,
        accessToken: value.authentication.accessToken,
    });
}

function parsePendingOperations(value: unknown): PendingSyncOperationV1[] {
    if (!Array.isArray(value)) throw new Error("待同步操作队列无效");
    return value.map((operation, index) => {
        if (
            !isObject(operation) ||
            typeof operation.operationId !== "string" ||
            operation.operationId.length < 8 ||
            !Number.isSafeInteger(operation.baseRevision) ||
            Number(operation.baseRevision) < 1 ||
            !Number.isFinite(operation.createdAt) ||
            !Array.isArray(operation.mutations) ||
            operation.mutations.length < 1
        ) {
            throw new Error(`待同步操作 ${index + 1} 无效`);
        }
        return {
            operationId: operation.operationId,
            baseRevision: Number(operation.baseRevision),
            createdAt: Number(operation.createdAt),
            mutations: parseSyncMutations(operation.mutations),
        };
    });
}

export function parseSyncClientState(value: unknown): SyncClientStateV1 {
    if (!isObject(value) || value.schemaVersion !== 1 || typeof value.deviceId !== "string") {
        throw new Error("同步客户端状态无效");
    }
    const binding = value.binding === null ? null : parseBinding(value.binding);
    const hasBaseRevision =
        Number.isSafeInteger(value.baseRevision) && Number(value.baseRevision) >= 1;
    const hasBaseSnapshot = value.baseSnapshot !== null;
    if (hasBaseRevision !== hasBaseSnapshot || (binding === null && hasBaseRevision)) {
        throw new Error("同步基线状态不完整");
    }
    const baseRevision = hasBaseRevision ? Number(value.baseRevision) : null;
    const baseSnapshot = hasBaseSnapshot ? parseSaltNetSyncSnapshot(value.baseSnapshot) : null;
    const pendingOperations = parsePendingOperations(value.pendingOperations);
    if (pendingOperations.length && baseRevision === null) throw new Error("待同步操作缺少基线");
    pendingOperations.forEach((operation, index) => {
        if (operation.baseRevision !== (baseRevision as number) + index) {
            throw new Error("待同步操作版本不连续");
        }
    });
    if (value.lastSyncedAt !== null && !Number.isFinite(value.lastSyncedAt)) {
        throw new Error("最后同步时间无效");
    }
    return {
        schemaVersion: 1,
        deviceId: value.deviceId,
        binding,
        baseRevision,
        baseSnapshot,
        pendingOperations,
        lastSyncedAt: value.lastSyncedAt as number | null,
    };
}

export async function loadSyncClientState(): Promise<SyncClientStateV1> {
    const value = await localForage.getItem<unknown>(SYNC_STATE_KEY);
    return value === null ? createEmptySyncClientState() : parseSyncClientState(value);
}

export async function saveSyncClientState(value: SyncClientStateV1): Promise<SyncClientStateV1> {
    const state = parseSyncClientState(value);
    await localForage.setItem(SYNC_STATE_KEY, state);
    return state;
}

export async function clearSyncClientState(): Promise<void> {
    await localForage.removeItem(SYNC_STATE_KEY);
}

export function setSyncBaseline(
    value: SyncClientStateV1,
    binding: SyncBindingV1,
    revision: number,
    snapshot: SaltNetSyncSnapshotV1,
    syncedAt = Date.now()
): SyncClientStateV1 {
    if (!Number.isSafeInteger(revision) || revision < 1) throw new Error("同步版本无效");
    return parseSyncClientState({
        ...value,
        binding,
        baseRevision: revision,
        baseSnapshot: parseSaltNetSyncSnapshot(snapshot),
        pendingOperations: [],
        lastSyncedAt: syncedAt,
    });
}

export function enqueueSyncOperation(
    value: SyncClientStateV1,
    mutations: SyncMutationV1[],
    createdAt = Date.now()
): SyncClientStateV1 {
    const state = parseSyncClientState(value);
    if (state.baseRevision === null || state.binding === null)
        throw new Error("设备尚未绑定同步账户");
    if (!mutations.length) throw new Error("同步操作不能为空");
    const operation: PendingSyncOperationV1 = {
        operationId: createSyncOperationId(),
        baseRevision: state.baseRevision + state.pendingOperations.length,
        createdAt,
        mutations: clone(mutations),
    };
    return parseSyncClientState({
        ...state,
        pendingOperations: [...state.pendingOperations, operation],
    });
}

export function rebaseSyncOperations(
    value: SyncClientStateV1,
    revision: number,
    snapshot: SaltNetSyncSnapshotV1
): SyncClientStateV1 {
    const state = parseSyncClientState(value);
    return parseSyncClientState({
        ...state,
        baseRevision: revision,
        baseSnapshot: parseSaltNetSyncSnapshot(snapshot),
        pendingOperations: state.pendingOperations.map((operation, index) => ({
            ...operation,
            operationId: createSyncOperationId(),
            baseRevision: revision + index,
        })),
    });
}

export function acknowledgeSyncOperation(
    value: SyncClientStateV1,
    operationId: string,
    revision: number,
    snapshot: SaltNetSyncSnapshotV1,
    syncedAt = Date.now()
): SyncClientStateV1 {
    const state = parseSyncClientState(value);
    const first = state.pendingOperations[0];
    if (!first || first.operationId !== operationId || revision !== first.baseRevision + 1) {
        throw new Error("同步操作回执与队首不一致");
    }
    return parseSyncClientState({
        ...state,
        baseRevision: revision,
        baseSnapshot: parseSaltNetSyncSnapshot(snapshot),
        pendingOperations: state.pendingOperations.slice(1).map((operation, index) => ({
            ...operation,
            baseRevision: revision + index,
        })),
        lastSyncedAt: syncedAt,
    });
}
