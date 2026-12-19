import { ApiError } from "./api-error";
import { applyMutations } from "./mutations";
import { parseMutationList, type SyncMutationV1, type SyncSnapshotV1 } from "./protocol";
import {
    chunkInsertStatements,
    encodeSnapshot,
    getAccountRow,
    getSnapshot,
    hashBytes,
    isConstraintError,
    type AccountMetadata,
} from "./snapshot-store";

const OPERATION_CHUNK_BYTES = 1_000_000;
const MAX_OPERATION_BYTES = 8_000_000;
const MAX_PULL_OPERATIONS = 50;

type OperationKind = "mutations" | "snapshot_replace";

interface OperationRow {
    account_id: string;
    operation_id: string;
    operation_kind: OperationKind;
    base_revision: number;
    revision: number;
    request_hash: string;
    payload_hash: string | null;
    payload_bytes: number;
    payload_chunk_count: number;
    created_at: number;
}

interface OperationChunkRow {
    operation_id: string;
    chunk_index: number;
    byte_length: number;
    payload: ArrayBuffer;
}

interface EncodedOperation {
    bytes: Uint8Array<ArrayBuffer>;
    chunks: Uint8Array<ArrayBuffer>[];
    hash: string;
}

export interface CommitResult extends AccountMetadata {
    currentRevision: number;
    applied: boolean;
}

export interface PulledChange {
    operationId: string;
    baseRevision: number;
    revision: number;
    mutations: SyncMutationV1[];
}

export interface PullResult {
    accountId: string;
    fromRevision: number;
    toRevision: number;
    currentRevision: number;
    requiresSnapshot: boolean;
    hasMore: boolean;
    changes: PulledChange[];
}

async function encodeOperation(mutations: SyncMutationV1[]): Promise<EncodedOperation> {
    const bytes = new TextEncoder().encode(JSON.stringify(mutations));
    if (bytes.byteLength > MAX_OPERATION_BYTES) {
        throw new ApiError(413, "operation_too_large", "单次同步操作超过 8 MB 限制");
    }
    const chunks: Uint8Array<ArrayBuffer>[] = [];
    for (let offset = 0; offset < bytes.byteLength; offset += OPERATION_CHUNK_BYTES) {
        chunks.push(bytes.slice(offset, offset + OPERATION_CHUNK_BYTES));
    }
    return { bytes, chunks, hash: await hashBytes(bytes) };
}

async function getOperation(
    db: D1Database,
    accountId: string,
    operationId: string
): Promise<OperationRow | null> {
    return db
        .prepare("SELECT * FROM sync_operations WHERE account_id = ? AND operation_id = ?")
        .bind(accountId, operationId)
        .first<OperationRow>();
}

function assertSameOperation(
    operation: OperationRow,
    kind: OperationKind,
    requestHash: string
): void {
    if (operation.operation_kind !== kind || operation.request_hash !== requestHash) {
        throw new ApiError(409, "idempotency_conflict", "相同 operationId 已用于不同的同步操作");
    }
}

async function resultForExistingOperation(
    db: D1Database,
    accountId: string,
    operation: OperationRow,
    kind: OperationKind,
    requestHash: string
): Promise<CommitResult> {
    assertSameOperation(operation, kind, requestHash);
    const account = await getAccountRow(db, accountId);
    if (!account) throw new ApiError(404, "account_not_found", "同步账户不存在");
    return {
        accountId,
        revision: operation.revision,
        currentRevision: account.revision,
        createdAt: account.created_at,
        updatedAt: operation.created_at,
        applied: false,
    };
}

function operationInsertStatement(
    db: D1Database,
    accountId: string,
    operationId: string,
    kind: OperationKind,
    baseRevision: number,
    revision: number,
    requestHash: string,
    payload: EncodedOperation | null,
    createdAt: number
): D1PreparedStatement {
    return db
        .prepare(
            "INSERT INTO sync_operations " +
                "(account_id, operation_id, operation_kind, base_revision, revision, " +
                "request_hash, payload_hash, payload_bytes, payload_chunk_count, created_at) " +
                "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
        )
        .bind(
            accountId,
            operationId,
            kind,
            baseRevision,
            revision,
            requestHash,
            payload?.hash ?? null,
            payload?.bytes.byteLength ?? 0,
            payload?.chunks.length ?? 0,
            createdAt
        );
}

function operationChunkStatements(
    db: D1Database,
    accountId: string,
    operationId: string,
    chunks: Uint8Array<ArrayBuffer>[]
): D1PreparedStatement[] {
    return chunks.map((chunk, index) =>
        db
            .prepare(
                "INSERT INTO operation_chunks " +
                    "(account_id, operation_id, chunk_index, byte_length, payload) " +
                    "VALUES (?, ?, ?, ?, ?)"
            )
            .bind(accountId, operationId, index, chunk.byteLength, chunk)
    );
}

function versionConflict(currentRevision: number): ApiError {
    return new ApiError(409, "version_conflict", "云端版本已经变化", { currentRevision });
}

async function commitOperation(
    db: D1Database,
    accountId: string,
    accountCreatedAt: number,
    baseRevision: number,
    operationId: string,
    kind: OperationKind,
    requestHash: string,
    payload: EncodedOperation | null,
    snapshot: SyncSnapshotV1,
    encodedSnapshot: Awaited<ReturnType<typeof encodeSnapshot>>
): Promise<CommitResult> {
    const revision = baseRevision + 1;
    const updatedAt = Date.now();
    const updateAccount = db
        .prepare(
            "UPDATE sync_accounts SET revision = ?, schema_version = ?, history_generation = ?, " +
                "snapshot_hash = ?, snapshot_bytes = ?, snapshot_chunk_count = ?, updated_at = ? " +
                "WHERE id = ? AND revision = ?"
        )
        .bind(
            revision,
            snapshot.schemaVersion,
            snapshot.historyGeneration,
            encodedSnapshot.hash,
            encodedSnapshot.bytes.byteLength,
            encodedSnapshot.chunks.length,
            updatedAt,
            accountId,
            baseRevision
        );
    const statements = [
        ...chunkInsertStatements(db, accountId, revision, encodedSnapshot.chunks),
        operationInsertStatement(
            db,
            accountId,
            operationId,
            kind,
            baseRevision,
            revision,
            requestHash,
            payload,
            updatedAt
        ),
        ...operationChunkStatements(db, accountId, operationId, payload?.chunks ?? []),
        updateAccount,
    ];

    try {
        const results = await db.batch(statements);
        if (results.at(-1)?.meta.changes !== 1) {
            const current = await getAccountRow(db, accountId);
            throw versionConflict(current?.revision ?? baseRevision);
        }
        return {
            accountId,
            revision,
            currentRevision: revision,
            createdAt: accountCreatedAt,
            updatedAt,
            applied: true,
        };
    } catch (error) {
        if (error instanceof ApiError) throw error;
        if (!isConstraintError(error)) throw error;
        const concurrentOperation = await getOperation(db, accountId, operationId);
        if (concurrentOperation) {
            return resultForExistingOperation(
                db,
                accountId,
                concurrentOperation,
                kind,
                requestHash
            );
        }
        const current = await getAccountRow(db, accountId);
        throw versionConflict(current?.revision ?? baseRevision);
    }
}

export async function replaceSnapshot(
    db: D1Database,
    accountId: string,
    baseRevision: number,
    operationId: string,
    snapshot: SyncSnapshotV1
): Promise<CommitResult> {
    const encodedSnapshot = await encodeSnapshot(snapshot);
    const requestHash = `snapshot_replace:${baseRevision}:${encodedSnapshot.hash}`;
    const existingOperation = await getOperation(db, accountId, operationId);
    if (existingOperation) {
        return resultForExistingOperation(
            db,
            accountId,
            existingOperation,
            "snapshot_replace",
            requestHash
        );
    }

    const account = await getAccountRow(db, accountId);
    if (!account) throw new ApiError(404, "account_not_found", "同步账户不存在");
    if (account.revision !== baseRevision) throw versionConflict(account.revision);
    return commitOperation(
        db,
        accountId,
        account.created_at,
        baseRevision,
        operationId,
        "snapshot_replace",
        requestHash,
        null,
        snapshot,
        encodedSnapshot
    );
}

export async function pushChanges(
    db: D1Database,
    accountId: string,
    baseRevision: number,
    operationId: string,
    mutations: SyncMutationV1[]
): Promise<CommitResult> {
    const encodedOperation = await encodeOperation(mutations);
    const requestHash = `mutations:${baseRevision}:${encodedOperation.hash}`;
    const existingOperation = await getOperation(db, accountId, operationId);
    if (existingOperation) {
        return resultForExistingOperation(
            db,
            accountId,
            existingOperation,
            "mutations",
            requestHash
        );
    }

    const stored = await getSnapshot(db, accountId);
    if (stored.revision !== baseRevision) throw versionConflict(stored.revision);
    const nextSnapshot = applyMutations(stored.snapshot, mutations);
    const encodedSnapshot = await encodeSnapshot(nextSnapshot);
    return commitOperation(
        db,
        accountId,
        stored.createdAt,
        baseRevision,
        operationId,
        "mutations",
        requestHash,
        encodedOperation,
        nextSnapshot,
        encodedSnapshot
    );
}

function snapshotRequired(
    accountId: string,
    afterRevision: number,
    currentRevision: number
): PullResult {
    return {
        accountId,
        fromRevision: afterRevision,
        toRevision: currentRevision,
        currentRevision,
        requiresSnapshot: true,
        hasMore: false,
        changes: [],
    };
}

async function decodeOperationPayload(
    operation: OperationRow,
    chunks: OperationChunkRow[]
): Promise<SyncMutationV1[]> {
    if (
        !operation.payload_hash ||
        operation.payload_bytes < 1 ||
        chunks.length !== operation.payload_chunk_count
    ) {
        throw new ApiError(500, "operation_corrupt", "云端同步操作分块不完整");
    }

    const bytes = new Uint8Array(operation.payload_bytes);
    let offset = 0;
    for (const [index, chunk] of chunks.entries()) {
        const chunkBytes = new Uint8Array(chunk.payload);
        if (
            chunk.chunk_index !== index ||
            chunk.byte_length !== chunkBytes.byteLength ||
            offset + chunkBytes.byteLength > bytes.byteLength
        ) {
            throw new ApiError(500, "operation_corrupt", "云端同步操作分块无效");
        }
        bytes.set(chunkBytes, offset);
        offset += chunkBytes.byteLength;
    }
    if (offset !== bytes.byteLength || (await hashBytes(bytes)) !== operation.payload_hash) {
        throw new ApiError(500, "operation_corrupt", "云端同步操作校验失败");
    }

    try {
        return parseMutationList(
            JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes))
        );
    } catch (error) {
        if (error instanceof ApiError && error.status === 500) throw error;
        throw new ApiError(500, "operation_corrupt", "云端同步操作无法解析");
    }
}

export async function pullChanges(
    db: D1Database,
    accountId: string,
    afterRevision: number
): Promise<PullResult> {
    const account = await getAccountRow(db, accountId);
    if (!account) throw new ApiError(404, "account_not_found", "同步账户不存在");
    if (afterRevision > account.revision) {
        throw new ApiError(409, "invalid_cursor", "本地版本高于云端版本", {
            currentRevision: account.revision,
        });
    }
    if (afterRevision === account.revision) {
        return {
            accountId,
            fromRevision: afterRevision,
            toRevision: afterRevision,
            currentRevision: account.revision,
            requiresSnapshot: false,
            hasMore: false,
            changes: [],
        };
    }

    const result = await db
        .prepare(
            "SELECT * FROM sync_operations WHERE account_id = ? AND revision > ? " +
                "ORDER BY revision LIMIT ?"
        )
        .bind(accountId, afterRevision, MAX_PULL_OPERATIONS + 1)
        .all<OperationRow>();
    const selected = result.results.slice(0, MAX_PULL_OPERATIONS);
    if (
        !selected.length ||
        selected[0].revision !== afterRevision + 1 ||
        selected.some((operation, index) => operation.revision !== afterRevision + index + 1) ||
        selected.some((operation) => operation.operation_kind === "snapshot_replace")
    ) {
        return snapshotRequired(accountId, afterRevision, account.revision);
    }

    const lastRevision = selected.at(-1)?.revision as number;
    const chunkResult = await db
        .prepare(
            "SELECT o.operation_id, c.chunk_index, c.byte_length, c.payload " +
                "FROM sync_operations o JOIN operation_chunks c " +
                "ON c.account_id = o.account_id AND c.operation_id = o.operation_id " +
                "WHERE o.account_id = ? AND o.revision > ? AND o.revision <= ? " +
                "ORDER BY o.revision, c.chunk_index"
        )
        .bind(accountId, afterRevision, lastRevision)
        .all<OperationChunkRow>();
    const chunksByOperation = new Map<string, OperationChunkRow[]>();
    for (const chunk of chunkResult.results) {
        const chunks = chunksByOperation.get(chunk.operation_id) ?? [];
        chunks.push(chunk);
        chunksByOperation.set(chunk.operation_id, chunks);
    }

    const changes: PulledChange[] = [];
    for (const operation of selected) {
        changes.push({
            operationId: operation.operation_id,
            baseRevision: operation.base_revision,
            revision: operation.revision,
            mutations: await decodeOperationPayload(
                operation,
                chunksByOperation.get(operation.operation_id) ?? []
            ),
        });
    }

    return {
        accountId,
        fromRevision: afterRevision,
        toRevision: lastRevision,
        currentRevision: account.revision,
        requiresSnapshot: false,
        hasMore: result.results.length > selected.length || lastRevision < account.revision,
        changes,
    };
}
