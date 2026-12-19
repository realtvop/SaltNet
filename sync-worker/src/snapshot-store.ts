import { generateAccountId } from "./account-id";
import { ApiError } from "./api-error";
import { MAX_SNAPSHOT_BYTES, parseSnapshot, type SyncSnapshotV1 } from "./protocol";

const SNAPSHOT_CHUNK_BYTES = 1_000_000;
const MAX_ACCOUNT_ID_ATTEMPTS = 10;

export interface AccountRow {
    id: string;
    creation_request_id: string;
    revision: number;
    schema_version: number;
    history_generation: string;
    snapshot_hash: string;
    snapshot_bytes: number;
    snapshot_chunk_count: number;
    created_at: number;
    updated_at: number;
}

interface SnapshotChunkRow {
    chunk_index: number;
    byte_length: number;
    payload: ArrayBuffer;
}

export interface EncodedSnapshot {
    bytes: Uint8Array<ArrayBuffer>;
    chunks: Uint8Array<ArrayBuffer>[];
    hash: string;
}

export interface AccountMetadata {
    accountId: string;
    revision: number;
    createdAt: number;
    updatedAt: number;
}

export interface CreatedAccount extends AccountMetadata {
    created: boolean;
}

export interface StoredSnapshot extends AccountMetadata {
    snapshot: SyncSnapshotV1;
}

export async function hashBytes(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    return Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function encodeSnapshot(snapshot: SyncSnapshotV1): Promise<EncodedSnapshot> {
    const bytes = new TextEncoder().encode(JSON.stringify(snapshot));
    if (bytes.byteLength > MAX_SNAPSHOT_BYTES) {
        throw new ApiError(413, "snapshot_too_large", "同步快照超过 32 MB 限制");
    }

    const chunks: Uint8Array<ArrayBuffer>[] = [];
    for (let offset = 0; offset < bytes.byteLength; offset += SNAPSHOT_CHUNK_BYTES) {
        chunks.push(bytes.slice(offset, offset + SNAPSHOT_CHUNK_BYTES));
    }

    return { bytes, chunks, hash: await hashBytes(bytes) };
}

export function toMetadata(row: AccountRow): AccountMetadata {
    return {
        accountId: row.id,
        revision: row.revision,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
    };
}

async function getAccountByCreationRequest(
    db: D1Database,
    requestId: string
): Promise<AccountRow | null> {
    return db
        .prepare("SELECT * FROM sync_accounts WHERE creation_request_id = ?")
        .bind(requestId)
        .first<AccountRow>();
}

export async function getAccountRow(db: D1Database, accountId: string): Promise<AccountRow | null> {
    return db
        .prepare("SELECT * FROM sync_accounts WHERE id = ?")
        .bind(accountId)
        .first<AccountRow>();
}

export function chunkInsertStatements(
    db: D1Database,
    accountId: string,
    revision: number,
    chunks: Uint8Array<ArrayBuffer>[]
): D1PreparedStatement[] {
    return chunks.map((chunk, index) =>
        db
            .prepare(
                "INSERT INTO snapshot_chunks " +
                    "(account_id, revision, chunk_index, byte_length, payload) " +
                    "VALUES (?, ?, ?, ?, ?)"
            )
            .bind(accountId, revision, index, chunk.byteLength, chunk)
    );
}

export function isConstraintError(error: unknown): boolean {
    return String(error).includes("UNIQUE constraint failed");
}

export async function createAccount(
    db: D1Database,
    requestId: string,
    snapshot: SyncSnapshotV1
): Promise<CreatedAccount> {
    const encoded = await encodeSnapshot(snapshot);
    const existing = await getAccountByCreationRequest(db, requestId);
    if (existing) {
        if (existing.snapshot_hash !== encoded.hash) {
            throw new ApiError(409, "idempotency_conflict", "相同 requestId 已用于不同的初始快照");
        }
        return { ...toMetadata(existing), created: false };
    }

    for (let attempt = 0; attempt < MAX_ACCOUNT_ID_ATTEMPTS; attempt += 1) {
        const accountId = generateAccountId();
        const now = Date.now();
        const insertAccount = db
            .prepare(
                "INSERT INTO sync_accounts " +
                    "(id, creation_request_id, revision, schema_version, history_generation, " +
                    "snapshot_hash, snapshot_bytes, snapshot_chunk_count, created_at, updated_at) " +
                    "VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?, ?)"
            )
            .bind(
                accountId,
                requestId,
                snapshot.schemaVersion,
                snapshot.historyGeneration,
                encoded.hash,
                encoded.bytes.byteLength,
                encoded.chunks.length,
                now,
                now
            );

        try {
            await db.batch([
                insertAccount,
                ...chunkInsertStatements(db, accountId, 1, encoded.chunks),
            ]);
            return { accountId, revision: 1, createdAt: now, updatedAt: now, created: true };
        } catch (error) {
            if (!isConstraintError(error)) throw error;
            const concurrent = await getAccountByCreationRequest(db, requestId);
            if (concurrent) {
                if (concurrent.snapshot_hash !== encoded.hash) {
                    throw new ApiError(
                        409,
                        "idempotency_conflict",
                        "相同 requestId 已用于不同的初始快照"
                    );
                }
                return { ...toMetadata(concurrent), created: false };
            }
        }
    }

    throw new ApiError(503, "account_id_exhausted", "暂时无法生成唯一同步账户 ID");
}

function toBytes(payload: ArrayBuffer): Uint8Array {
    return new Uint8Array(payload);
}

export async function getSnapshot(db: D1Database, accountId: string): Promise<StoredSnapshot> {
    const account = await getAccountRow(db, accountId);
    if (!account) throw new ApiError(404, "account_not_found", "同步账户不存在");

    const result = await db
        .prepare(
            "SELECT chunk_index, byte_length, payload FROM snapshot_chunks " +
                "WHERE account_id = ? AND revision = ? ORDER BY chunk_index"
        )
        .bind(accountId, account.revision)
        .all<SnapshotChunkRow>();
    if (result.results.length !== account.snapshot_chunk_count) {
        throw new ApiError(500, "snapshot_corrupt", "云端快照分块不完整");
    }

    const bytes = new Uint8Array(account.snapshot_bytes);
    let offset = 0;
    for (const [index, chunk] of result.results.entries()) {
        const chunkBytes = toBytes(chunk.payload);
        if (
            chunk.chunk_index !== index ||
            chunk.byte_length !== chunkBytes.byteLength ||
            offset + chunkBytes.byteLength > bytes.byteLength
        ) {
            throw new ApiError(500, "snapshot_corrupt", "云端快照分块无效");
        }
        bytes.set(chunkBytes, offset);
        offset += chunkBytes.byteLength;
    }
    if (offset !== bytes.byteLength) {
        throw new ApiError(500, "snapshot_corrupt", "云端快照长度无效");
    }
    if ((await hashBytes(bytes)) !== account.snapshot_hash) {
        throw new ApiError(500, "snapshot_corrupt", "云端快照校验失败");
    }

    try {
        const snapshot = parseSnapshot(
            JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes))
        );
        return { ...toMetadata(account), snapshot };
    } catch (error) {
        if (error instanceof ApiError && error.status === 500) throw error;
        throw new ApiError(500, "snapshot_corrupt", "云端快照无法解析");
    }
}
