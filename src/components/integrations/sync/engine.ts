import type { SyncConflictPreference, SyncMergeConflict } from "./merge";
import type { SyncCommitResultV1, SyncSnapshotResponseV1 } from "./protocol";
import type { SyncBindingV1, SyncClientStateV1 } from "./state";
import type { LocalSyncDataV1, SaltNetSyncSnapshotV1 } from "./type";
import localForage from "localforage";
import { createSyncApi, SaltNetSyncApi, SyncApiError } from "./api";
import { mergeSaltNetSyncSnapshots } from "./merge";
import { applySyncMutations, createSyncMutations } from "./mutations";
import {
    createLocalSyncSnapshot,
    parseSaltNetSyncSnapshot,
    replaceLocalSyncSnapshot,
} from "./snapshot";
import {
    acknowledgeSyncOperation,
    createEmptySyncClientState,
    createSyncBinding,
    createSyncOperationId,
    createSyncRequestId,
    enqueueSyncOperation,
    loadSyncClientState,
    saveSyncClientState,
    setSyncBaseline,
} from "./state";

type Fetch = typeof globalThis.fetch;
const PENDING_SETUP_KEY = "saltnetSyncPendingSetupV1";

interface PendingCreateSetupV1 {
    version: 1;
    kind: "create";
    serviceUrl: string;
    accessToken: string;
    requestId: string;
    snapshot: SaltNetSyncSnapshotV1;
}

interface PendingReplaceSetupV1 {
    version: 1;
    kind: "replace";
    binding: SyncBindingV1;
    baseRevision: number;
    operationId: string;
    snapshot: SaltNetSyncSnapshotV1;
}

type PendingSetupV1 = PendingCreateSetupV1 | PendingReplaceSetupV1;

export interface SyncBindingInput {
    serviceUrl: string;
    accountId: string;
    accessToken: string;
}

export interface SyncBindingInspection {
    binding: SyncBindingV1;
    cloud: SyncSnapshotResponseV1;
}

export interface SyncSetupResult {
    state: SyncClientStateV1;
    snapshot: SaltNetSyncSnapshotV1;
}

export interface SyncSuccessResult extends SyncSetupResult {
    status: "synced";
}

export interface SyncConflictResult {
    status: "conflict";
    state: SyncClientStateV1;
    baseSnapshot: SaltNetSyncSnapshotV1;
    localSnapshot: SaltNetSyncSnapshotV1;
    cloudSnapshot: SaltNetSyncSnapshotV1;
    cloudRevision: number;
    proposedSnapshot: SaltNetSyncSnapshotV1;
    conflicts: SyncMergeConflict[];
}

export type SyncResult = SyncSuccessResult | SyncConflictResult;

function equal(left: unknown, right: unknown): boolean {
    return JSON.stringify(left) === JSON.stringify(right);
}

async function loadPendingSetup(): Promise<PendingSetupV1 | null> {
    return localForage.getItem<PendingSetupV1>(PENDING_SETUP_KEY);
}

async function savePendingSetup(value: PendingSetupV1): Promise<void> {
    await localForage.setItem(PENDING_SETUP_KEY, value);
}

async function clearPendingSetup(): Promise<void> {
    await localForage.removeItem(PENDING_SETUP_KEY);
}

function createApiForInput(
    input: Pick<SyncBindingInput, "serviceUrl" | "accessToken">,
    fetchImplementation?: Fetch
): SaltNetSyncApi {
    const temporary = createSyncBinding({
        ...input,
        accountId: "0000-0000",
    });
    return new SaltNetSyncApi(
        temporary.serviceUrl,
        temporary.authentication.accessToken,
        fetchImplementation
    );
}

export async function createNewSyncAccount(
    data: LocalSyncDataV1,
    input: Pick<SyncBindingInput, "serviceUrl" | "accessToken">,
    options: { requestId?: string; fetchImplementation?: Fetch } = {}
): Promise<SyncSetupResult> {
    const currentSnapshot = await createLocalSyncSnapshot(data);
    const api = createApiForInput(input, options.fetchImplementation);
    const normalized = createSyncBinding({ ...input, accountId: "0000-0000" });
    const existing = await loadPendingSetup();
    const pending: PendingCreateSetupV1 =
        existing?.kind === "create" &&
        existing.serviceUrl === normalized.serviceUrl &&
        existing.accessToken === normalized.authentication.accessToken
            ? existing
            : {
                  version: 1,
                  kind: "create",
                  serviceUrl: normalized.serviceUrl,
                  accessToken: normalized.authentication.accessToken,
                  requestId: options.requestId ?? createSyncRequestId(),
                  snapshot: currentSnapshot,
              };
    await savePendingSetup(pending);
    const metadata = await api.createAccount({
        requestId: pending.requestId,
        snapshot: pending.snapshot,
    });
    const binding = createSyncBinding({ ...input, accountId: metadata.accountId });
    const state = setSyncBaseline(
        createEmptySyncClientState(),
        binding,
        metadata.revision,
        pending.snapshot,
        metadata.updatedAt
    );
    await saveSyncClientState(state);
    await clearPendingSetup();
    return { state, snapshot: pending.snapshot };
}

export async function inspectSyncBinding(
    input: SyncBindingInput,
    fetchImplementation?: Fetch
): Promise<SyncBindingInspection> {
    const binding = createSyncBinding(input);
    const cloud = await createSyncApi(binding, fetchImplementation).getSnapshot(binding.accountId);
    return { binding, cloud };
}

export async function bindUsingCloud(inspection: SyncBindingInspection): Promise<SyncSetupResult> {
    const snapshot = await replaceLocalSyncSnapshot(inspection.cloud.snapshot);
    const state = setSyncBaseline(
        createEmptySyncClientState(),
        inspection.binding,
        inspection.cloud.revision,
        snapshot,
        inspection.cloud.updatedAt
    );
    await saveSyncClientState(state);
    return { state, snapshot };
}

export async function bindUsingLocal(
    data: LocalSyncDataV1,
    inspection: SyncBindingInspection,
    options: { operationId?: string; fetchImplementation?: Fetch } = {}
): Promise<SyncSetupResult> {
    const currentSnapshot = await createLocalSyncSnapshot(data);
    const existing = await loadPendingSetup();
    const pending: PendingReplaceSetupV1 =
        existing?.kind === "replace" && equal(existing.binding, inspection.binding)
            ? existing
            : {
                  version: 1,
                  kind: "replace",
                  binding: inspection.binding,
                  baseRevision: inspection.cloud.revision,
                  operationId: options.operationId ?? createSyncOperationId(),
                  snapshot: currentSnapshot,
              };
    await savePendingSetup(pending);
    let result: SyncCommitResultV1;
    try {
        result = await createSyncApi(
            inspection.binding,
            options.fetchImplementation
        ).replaceSnapshot(inspection.binding.accountId, {
            baseRevision: pending.baseRevision,
            operationId: pending.operationId,
            snapshot: pending.snapshot,
        });
    } catch (error) {
        if (error instanceof SyncApiError && error.code === "version_conflict") {
            await clearPendingSetup();
        }
        throw error;
    }
    const state = setSyncBaseline(
        createEmptySyncClientState(),
        inspection.binding,
        result.revision,
        pending.snapshot,
        result.updatedAt
    );
    await saveSyncClientState(state);
    await clearPendingSetup();
    return { state, snapshot: pending.snapshot };
}

async function loadCurrentCloud(
    api: SaltNetSyncApi,
    state: SyncClientStateV1
): Promise<{ revision: number; snapshot: SaltNetSyncSnapshotV1 }> {
    if (!state.binding || state.baseRevision === null || !state.baseSnapshot) {
        throw new Error("设备尚未绑定同步账户");
    }
    let revision = state.baseRevision;
    let snapshot = state.baseSnapshot;
    for (let pageIndex = 0; pageIndex < 100; pageIndex += 1) {
        const page = await api.pullChanges(state.binding.accountId, revision);
        if (page.requiresSnapshot) {
            const current = await api.getSnapshot(state.binding.accountId);
            return { revision: current.revision, snapshot: current.snapshot };
        }
        if (page.fromRevision !== revision) throw new Error("云端同步游标不连续");
        for (const change of page.changes) {
            if (change.baseRevision !== revision || change.revision !== revision + 1) {
                throw new Error("云端同步版本不连续");
            }
            snapshot = applySyncMutations(snapshot, change.mutations);
            revision = change.revision;
        }
        if (revision !== page.toRevision) throw new Error("云端同步页版本无效");
        if (!page.hasMore) {
            if (revision !== page.currentRevision) throw new Error("云端最新版本响应无效");
            return { revision, snapshot };
        }
    }
    throw new Error("云端同步分页过多");
}

function queueUnrecordedLocalChanges(
    state: SyncClientStateV1,
    localSnapshot: SaltNetSyncSnapshotV1
): SyncClientStateV1 {
    if (!state.baseSnapshot) throw new Error("同步基线缺失");
    let queuedSnapshot = state.baseSnapshot;
    for (const operation of state.pendingOperations) {
        queuedSnapshot = applySyncMutations(queuedSnapshot, operation.mutations);
    }
    if (equal(queuedSnapshot, localSnapshot)) return state;
    const mutations = createSyncMutations(queuedSnapshot, localSnapshot);
    return mutations.length ? enqueueSyncOperation(state, mutations) : state;
}

async function resetToCloudBase(
    state: SyncClientStateV1,
    cloudRevision: number,
    cloudSnapshot: SaltNetSyncSnapshotV1,
    targetSnapshot: SaltNetSyncSnapshotV1
): Promise<SyncClientStateV1> {
    if (!state.binding) throw new Error("设备尚未绑定同步账户");
    let next = setSyncBaseline(state, state.binding, cloudRevision, cloudSnapshot);
    const mutations = createSyncMutations(cloudSnapshot, targetSnapshot);
    if (mutations.length) next = enqueueSyncOperation(next, mutations);
    await saveSyncClientState(next);
    return next;
}

async function synchronizeSnapshot(
    initialState: SyncClientStateV1,
    initialLocalSnapshot: SaltNetSyncSnapshotV1,
    fetchImplementation?: Fetch
): Promise<SyncResult> {
    let state = queueUnrecordedLocalChanges(initialState, initialLocalSnapshot);
    await saveSyncClientState(state);
    if (!state.binding || state.baseRevision === null || !state.baseSnapshot) {
        throw new Error("设备尚未绑定同步账户");
    }
    const binding = state.binding;
    const api = createSyncApi(binding, fetchImplementation);
    let localSnapshot = initialLocalSnapshot;

    for (let attempt = 0; attempt < 4; attempt += 1) {
        const cloud = await loadCurrentCloud(api, state);
        if (cloud.revision !== state.baseRevision) {
            const merged = mergeSaltNetSyncSnapshots(
                state.baseSnapshot,
                localSnapshot,
                cloud.snapshot
            );
            if (merged.conflicts.length) {
                return {
                    status: "conflict",
                    state,
                    baseSnapshot: state.baseSnapshot as SaltNetSyncSnapshotV1,
                    localSnapshot,
                    cloudSnapshot: cloud.snapshot,
                    cloudRevision: cloud.revision,
                    proposedSnapshot: merged.snapshot,
                    conflicts: merged.conflicts,
                };
            }
            localSnapshot = await replaceLocalSyncSnapshot(merged.snapshot);
            state = await resetToCloudBase(state, cloud.revision, cloud.snapshot, localSnapshot);
        }

        let retryAfterConflict = false;
        while (state.pendingOperations.length) {
            const operation = state.pendingOperations[0];
            try {
                const result = await api.pushChanges(binding.accountId, {
                    baseRevision: operation.baseRevision,
                    operationId: operation.operationId,
                    mutations: operation.mutations,
                });
                const nextBase = applySyncMutations(
                    state.baseSnapshot as SaltNetSyncSnapshotV1,
                    operation.mutations
                );
                state = acknowledgeSyncOperation(
                    state,
                    operation.operationId,
                    result.revision,
                    nextBase,
                    result.updatedAt
                );
                await saveSyncClientState(state);
            } catch (error) {
                if (error instanceof SyncApiError && error.code === "version_conflict") {
                    retryAfterConflict = true;
                    break;
                }
                throw error;
            }
        }
        if (retryAfterConflict) continue;

        const confirmation = await loadCurrentCloud(api, state);
        if (confirmation.revision === state.baseRevision) {
            return { status: "synced", state, snapshot: localSnapshot };
        }
    }
    throw new Error("云端持续发生变化，请稍后重试");
}

export async function synchronizeSaltNet(
    data: LocalSyncDataV1,
    fetchImplementation?: Fetch
): Promise<SyncResult> {
    const state = await loadSyncClientState();
    const snapshot = await createLocalSyncSnapshot(data);
    return synchronizeSnapshot(state, snapshot, fetchImplementation);
}

export async function resolveAndSynchronizeSaltNet(
    conflict: SyncConflictResult,
    resolvedValue: unknown,
    fetchImplementation?: Fetch
): Promise<SyncResult> {
    const resolved = parseSaltNetSyncSnapshot(resolvedValue);
    await replaceLocalSyncSnapshot(resolved);
    const state = await resetToCloudBase(
        conflict.state,
        conflict.cloudRevision,
        conflict.cloudSnapshot,
        resolved
    );
    return synchronizeSnapshot(state, resolved, fetchImplementation);
}

export async function resolveSyncConflictWithPreference(
    conflict: SyncConflictResult,
    preference: SyncConflictPreference,
    fetchImplementation?: Fetch
): Promise<SyncResult> {
    const resolved = mergeSaltNetSyncSnapshots(
        conflict.baseSnapshot,
        conflict.localSnapshot,
        conflict.cloudSnapshot,
        preference
    ).snapshot;
    return resolveAndSynchronizeSaltNet(conflict, resolved, fetchImplementation);
}
