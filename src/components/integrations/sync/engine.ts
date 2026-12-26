import type { SaltNetSyncApi } from "./api";
import type { SyncEntityMap } from "./entities";
import type { SyncConflictPreference, SyncMergeConflict } from "./merge";
import type { SyncAccountV2, SyncRowV2 } from "./protocol";
import type { SyncBindingV1, SyncClientStateV2 } from "./state";
import type { LocalSyncDataV1, SaltNetSyncSnapshotV1 } from "./type";
import localForage from "localforage";
import { createSyncApi, SyncApiError } from "./api";
import {
    applyRows,
    baselineToEntities,
    batchRows,
    diffEntities,
    entitiesToSnapshot,
    isPacked,
    snapshotToEntities,
} from "./entities";
import { mergeSaltNetSyncSnapshots } from "./merge";
import {
    createLocalSyncSnapshot,
    parseSaltNetSyncSnapshot,
    replaceLocalSyncSnapshot,
} from "./snapshot";
import {
    createEmptySyncClientState,
    createSyncBinding,
    createSyncOperationId,
    createSyncRequestId,
    loadSyncClientState,
    saveSyncClientState,
    setSyncBaseline,
} from "./state";

type Fetch = typeof globalThis.fetch;
const PENDING_CREATE_KEY = "saltnetSyncPendingCreateV2";

/** Remembered so a retry after a lost response reuses the same cloud account. */
interface PendingCreateV2 {
    serviceUrl: string;
    accessToken: string;
    requestId: string;
}

export interface SyncBindingInput {
    serviceUrl: string;
    accountId: string;
    accessToken: string;
}

export interface SyncBindingInspection {
    binding: SyncBindingV1;
    cloud: SyncAccountV2 & { snapshot: SaltNetSyncSnapshotV1; packed: boolean };
}

export interface SyncSetupResult {
    state: SyncClientStateV2;
    snapshot: SaltNetSyncSnapshotV1;
}

export interface SyncSuccessResult extends SyncSetupResult {
    status: "synced";
}

export interface SyncConflictResult {
    status: "conflict";
    state: SyncClientStateV2;
    baseSnapshot: SaltNetSyncSnapshotV1;
    localSnapshot: SaltNetSyncSnapshotV1;
    cloudSnapshot: SaltNetSyncSnapshotV1;
    cloudRevision: number;
    cloudPacked: boolean;
    proposedSnapshot: SaltNetSyncSnapshotV1;
    conflicts: SyncMergeConflict[];
}

export type SyncResult = SyncSuccessResult | SyncConflictResult;

async function pull(
    api: SaltNetSyncApi,
    accountId: string,
    after: number,
    base: SyncEntityMap
): Promise<{ account: SyncAccountV2; entities: SyncEntityMap }> {
    for (let attempt = 0; attempt < 3; attempt += 1) {
        let page = await api.getChanges(accountId, after);
        const account = page;
        const rows: SyncRowV2[] = [...page.rows];
        while (page.next && page.revision === account.revision) {
            page = await api.getChanges(accountId, after, page.next);
            rows.push(...page.rows);
        }
        // A commit between pages can mix two versions, so start over.
        if (page.revision === account.revision) {
            return { account, entities: applyRows(base, rows) };
        }
    }
    throw new Error("云端持续发生变化，请稍后重试");
}

/** Sends the rows as one atomic revision, staging them first when they exceed one request. */
async function write(
    api: SaltNetSyncApi,
    accountId: string,
    baseRevision: number,
    operationId: string,
    rows: SyncRowV2[],
    replace = false
): Promise<SyncAccountV2> {
    const batches = batchRows(rows);
    if (!replace && batches.length === 1) {
        return api.commit(accountId, baseRevision, operationId, rows);
    }
    for (const batch of batches) await api.stage(accountId, operationId, batch);
    return api.commitUpload(accountId, operationId, {
        baseRevision,
        rowCount: rows.length,
        replace,
    });
}

function replaceCloud(
    api: SaltNetSyncApi,
    accountId: string,
    baseRevision: number,
    operationId: string,
    snapshot: SaltNetSyncSnapshotV1
): Promise<SyncAccountV2> {
    const rows = diffEntities(new Map(), snapshotToEntities(snapshot));
    return write(api, accountId, baseRevision, operationId, rows, true);
}

export async function createNewSyncAccount(
    data: LocalSyncDataV1,
    input: Pick<SyncBindingInput, "serviceUrl" | "accessToken">,
    options: { requestId?: string; fetchImplementation?: Fetch } = {}
): Promise<SyncSetupResult> {
    const snapshot = await createLocalSyncSnapshot(data);
    const normalized = createSyncBinding({ ...input, accountId: "0000-0000" });
    const existing = await localForage.getItem<PendingCreateV2>(PENDING_CREATE_KEY);
    const pending: PendingCreateV2 =
        existing?.serviceUrl === normalized.serviceUrl &&
        existing.accessToken === normalized.authentication.accessToken
            ? existing
            : {
                  serviceUrl: normalized.serviceUrl,
                  accessToken: normalized.authentication.accessToken,
                  requestId: options.requestId ?? createSyncRequestId(),
              };
    await localForage.setItem(PENDING_CREATE_KEY, pending);
    const api = createSyncApi(normalized, options.fetchImplementation);
    const account = await api.createAccount(pending.requestId);
    const committed = await replaceCloud(
        api,
        account.accountId,
        account.revision,
        createSyncOperationId(),
        snapshot
    );
    const binding = createSyncBinding({ ...input, accountId: account.accountId });
    const state = setSyncBaseline(
        createEmptySyncClientState(),
        binding,
        committed.revision,
        snapshot,
        true,
        committed.updatedAt
    );
    await saveSyncClientState(state);
    await localForage.removeItem(PENDING_CREATE_KEY);
    return { state, snapshot };
}

export async function inspectSyncBinding(
    input: SyncBindingInput,
    fetchImplementation?: Fetch
): Promise<SyncBindingInspection> {
    const binding = createSyncBinding(input);
    const api = createSyncApi(binding, fetchImplementation);
    const { account, entities } = await pull(api, binding.accountId, 0, new Map());
    return {
        binding,
        cloud: {
            ...account,
            snapshot: entitiesToSnapshot(entities),
            packed: isPacked(entities),
        },
    };
}

export async function bindUsingCloud(inspection: SyncBindingInspection): Promise<SyncSetupResult> {
    const snapshot = await replaceLocalSyncSnapshot(inspection.cloud.snapshot);
    const state = setSyncBaseline(
        createEmptySyncClientState(),
        inspection.binding,
        inspection.cloud.revision,
        snapshot,
        inspection.cloud.packed,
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
    const snapshot = await createLocalSyncSnapshot(data);
    const committed = await replaceCloud(
        createSyncApi(inspection.binding, options.fetchImplementation),
        inspection.binding.accountId,
        inspection.cloud.revision,
        options.operationId ?? createSyncOperationId(),
        snapshot
    );
    const state = setSyncBaseline(
        createEmptySyncClientState(),
        inspection.binding,
        committed.revision,
        snapshot,
        true,
        committed.updatedAt
    );
    await saveSyncClientState(state);
    return { state, snapshot };
}

async function synchronizeSnapshot(
    initialState: SyncClientStateV2,
    initialLocalSnapshot: SaltNetSyncSnapshotV1,
    fetchImplementation?: Fetch
): Promise<SyncResult> {
    let state = initialState;
    let localSnapshot = initialLocalSnapshot;

    for (let attempt = 0; attempt < 4; attempt += 1) {
        const { binding, baseRevision, baseSnapshot, pending } = state;
        if (!binding || baseRevision === null || !baseSnapshot) {
            throw new Error("设备尚未绑定同步账户");
        }
        const api = createSyncApi(binding, fetchImplementation);
        let baseEntities = baselineToEntities(baseSnapshot, state.basePacked);
        const cloud = await pull(api, binding.accountId, baseRevision, baseEntities);

        if (cloud.account.revision !== baseRevision) {
            const cloudSnapshot = entitiesToSnapshot(cloud.entities);
            // When our own unacknowledged write is the latest one, it is not a remote change.
            if (!pending || cloud.account.lastOperationId !== pending.operationId) {
                const merged = mergeSaltNetSyncSnapshots(
                    baseSnapshot,
                    localSnapshot,
                    cloudSnapshot
                );
                if (merged.conflicts.length) {
                    return {
                        status: "conflict",
                        state,
                        baseSnapshot,
                        localSnapshot,
                        cloudSnapshot,
                        cloudRevision: cloud.account.revision,
                        cloudPacked: isPacked(cloud.entities),
                        proposedSnapshot: merged.snapshot,
                        conflicts: merged.conflicts,
                    };
                }
                localSnapshot = await replaceLocalSyncSnapshot(merged.snapshot);
            }
            state = setSyncBaseline(
                state,
                binding,
                cloud.account.revision,
                cloudSnapshot,
                isPacked(cloud.entities)
            );
            baseEntities = cloud.entities;
            await saveSyncClientState(state);
        }

        const revision = cloud.account.revision;
        const rows = diffEntities(baseEntities, snapshotToEntities(localSnapshot));
        if (!rows.length) {
            state = await saveSyncClientState(
                setSyncBaseline(state, binding, revision, state.baseSnapshot!, true)
            );
            return { status: "synced", state, snapshot: localSnapshot };
        }

        const operationId = createSyncOperationId();
        state = await saveSyncClientState({
            ...state,
            pending: { operationId, snapshot: localSnapshot },
        });
        try {
            const committed = await write(
                api,
                binding.accountId,
                revision,
                operationId,
                rows,
                // Repacked entities span fewer rows, so the leftover ones have to go.
                !isPacked(baseEntities)
            );
            state = await saveSyncClientState(
                setSyncBaseline(
                    state,
                    binding,
                    committed.revision,
                    localSnapshot,
                    true,
                    committed.updatedAt
                )
            );
            return { status: "synced", state, snapshot: localSnapshot };
        } catch (error) {
            if (!(error instanceof SyncApiError && error.code === "version_conflict")) throw error;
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
    if (!conflict.state.binding) throw new Error("设备尚未绑定同步账户");
    const state = await saveSyncClientState(
        setSyncBaseline(
            conflict.state,
            conflict.state.binding,
            conflict.cloudRevision,
            conflict.cloudSnapshot,
            conflict.cloudPacked
        )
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
