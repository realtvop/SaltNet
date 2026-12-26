import type { SaltNetSyncSnapshotV1 } from "./type";
import localForage from "localforage";
import { parseSaltNetSyncSnapshot } from "./snapshot";

const SYNC_STATE_KEY = "saltnetSyncClientStateV2";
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

/** A write whose response has not been seen yet. */
export interface PendingSyncOperationV2 {
    operationId: string;
    snapshot: SaltNetSyncSnapshotV1;
}

export interface SyncClientStateV2 {
    schemaVersion: 2;
    deviceId: string;
    binding: SyncBindingV1 | null;
    baseRevision: number | null;
    baseSnapshot: SaltNetSyncSnapshotV1 | null;
    /** Whether the cloud held the packed format at the base revision. */
    basePacked: boolean;
    pending: PendingSyncOperationV2 | null;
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

export function createEmptySyncClientState(): SyncClientStateV2 {
    return {
        schemaVersion: 2,
        deviceId: createId("device"),
        binding: null,
        baseRevision: null,
        baseSnapshot: null,
        basePacked: false,
        pending: null,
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

function parsePending(value: unknown): PendingSyncOperationV2 | null {
    if (value === null) return null;
    if (!isObject(value) || typeof value.operationId !== "string") {
        throw new Error("待确认的同步操作无效");
    }
    return {
        operationId: value.operationId,
        snapshot: parseSaltNetSyncSnapshot(value.snapshot),
    };
}

export function parseSyncClientState(value: unknown): SyncClientStateV2 {
    if (!isObject(value) || value.schemaVersion !== 2 || typeof value.deviceId !== "string") {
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
    const pending = parsePending(value.pending);
    if (pending && baseRevision === null) throw new Error("待确认的同步操作缺少基线");
    if (value.lastSyncedAt !== null && !Number.isFinite(value.lastSyncedAt)) {
        throw new Error("最后同步时间无效");
    }
    return {
        schemaVersion: 2,
        deviceId: value.deviceId,
        binding,
        baseRevision,
        baseSnapshot,
        basePacked: value.basePacked === true,
        pending,
        lastSyncedAt: value.lastSyncedAt as number | null,
    };
}

export async function loadSyncClientState(): Promise<SyncClientStateV2> {
    const value = await localForage.getItem<unknown>(SYNC_STATE_KEY);
    return value === null ? createEmptySyncClientState() : parseSyncClientState(value);
}

export async function saveSyncClientState(value: SyncClientStateV2): Promise<SyncClientStateV2> {
    const state = parseSyncClientState(value);
    await localForage.setItem(SYNC_STATE_KEY, state);
    return state;
}

export async function clearSyncClientState(): Promise<void> {
    await localForage.removeItem(SYNC_STATE_KEY);
}

export function setSyncBaseline(
    value: SyncClientStateV2,
    binding: SyncBindingV1,
    revision: number,
    snapshot: SaltNetSyncSnapshotV1,
    packed: boolean,
    syncedAt = Date.now()
): SyncClientStateV2 {
    if (!Number.isSafeInteger(revision) || revision < 1) throw new Error("同步版本无效");
    return parseSyncClientState({
        ...value,
        binding,
        baseRevision: revision,
        baseSnapshot: parseSaltNetSyncSnapshot(snapshot),
        basePacked: packed,
        pending: null,
        lastSyncedAt: syncedAt,
    });
}
