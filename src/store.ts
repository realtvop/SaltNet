import { generateAccountId } from "./account-id";
import { ApiError } from "./api-error";
import type { EntityRow } from "./protocol";

const MAX_ACCOUNT_ID_ATTEMPTS = 10;
const UPLOAD_LIFETIME_MS = 24 * 60 * 60 * 1000;
// A first download reads the whole account one page at a time, and browsers preflight every page.
const PAGE_ROWS = 1_000;
const PAGE_CHARS = 2_000_000;

export interface Account {
    accountId: string;
    revision: number;
    lastOperationId: string | null;
    createdAt: number;
    updatedAt: number;
}

export interface Cursor {
    kind: string;
    key: string;
    part: number;
}

export interface CommitOptions {
    baseRevision: number;
    operationId: string;
}

interface AccountRow {
    id: string;
    revision: number;
    last_operation_id: string | null;
    created_at: number;
    updated_at: number;
}

interface StoredRow {
    kind: string;
    key: string;
    part: number;
    parts: number;
    deleted: number;
    body: string;
}

function toAccount(row: AccountRow): Account {
    return {
        accountId: row.id,
        revision: row.revision,
        lastOperationId: row.last_operation_id,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
    };
}

export async function getAccount(db: D1Database, accountId: string): Promise<Account> {
    const row = await db
        .prepare("SELECT * FROM accounts WHERE id = ?")
        .bind(accountId)
        .first<AccountRow>();
    if (!row) throw new ApiError(404, "account_not_found", "同步账户不存在");
    return toAccount(row);
}

export async function createAccount(
    db: D1Database,
    requestId: string
): Promise<{ account: Account; created: boolean }> {
    for (let attempt = 0; attempt < MAX_ACCOUNT_ID_ATTEMPTS; attempt += 1) {
        const existing = await db
            .prepare("SELECT * FROM accounts WHERE creation_request_id = ?")
            .bind(requestId)
            .first<AccountRow>();
        if (existing) return { account: toAccount(existing), created: false };

        const now = Date.now();
        const accountId = generateAccountId();
        const inserted = await db
            .prepare(
                "INSERT OR IGNORE INTO accounts " +
                    "(id, creation_request_id, revision, created_at, updated_at) " +
                    "VALUES (?, ?, 1, ?, ?)"
            )
            .bind(accountId, requestId, now, now)
            .run();
        // A skipped insert is an ID collision or a concurrent retry; the next lookup tells which.
        if (inserted.meta.changes === 1) {
            return { account: await getAccount(db, accountId), created: true };
        }
    }
    throw new ApiError(503, "account_id_exhausted", "暂时无法生成唯一同步账户 ID");
}

/** Every write in a commit is skipped unless the account is still at the expected revision. */
const GUARD = "EXISTS (SELECT 1 FROM accounts WHERE id = ? AND revision = ?)";

const UPSERT =
    " ON CONFLICT (account_id, kind, key, part) DO UPDATE SET " +
    "parts = excluded.parts, deleted = excluded.deleted, " +
    "body = excluded.body, revision = excluded.revision";

async function commit(
    db: D1Database,
    account: Account,
    { baseRevision, operationId }: CommitOptions,
    writes: D1PreparedStatement[]
): Promise<Account> {
    const updatedAt = Date.now();
    const revision = baseRevision + 1;
    const advance = db
        .prepare(
            "UPDATE accounts SET revision = ?, last_operation_id = ?, updated_at = ? " +
                "WHERE id = ? AND revision = ?"
        )
        .bind(revision, operationId, updatedAt, account.accountId, baseRevision);
    const results = await db.batch([...writes, advance]);
    if (results.at(-1)?.meta.changes !== 1) {
        throw versionConflict((await getAccount(db, account.accountId)).revision);
    }
    return { ...account, revision, lastOperationId: operationId, updatedAt };
}

function versionConflict(currentRevision: number): ApiError {
    return new ApiError(409, "version_conflict", "云端版本已经变化", { currentRevision });
}

/** Returns the account when there is work to do, or null when this operation already landed. */
async function openCommit(
    db: D1Database,
    accountId: string,
    { baseRevision, operationId }: CommitOptions
): Promise<{ account: Account; applied: boolean }> {
    const account = await getAccount(db, accountId);
    if (account.lastOperationId === operationId) return { account, applied: true };
    if (account.revision !== baseRevision) throw versionConflict(account.revision);
    return { account, applied: false };
}

export async function commitRows(
    db: D1Database,
    accountId: string,
    options: CommitOptions,
    rows: EntityRow[]
): Promise<Account> {
    const { account, applied } = await openCommit(db, accountId, options);
    if (applied) return account;
    const statement = db.prepare(
        "INSERT INTO entities " +
            "(account_id, kind, key, part, parts, deleted, body, revision) " +
            `SELECT ?, ?, ?, ?, ?, ?, ?, ? WHERE ${GUARD}${UPSERT}`
    );
    return commit(
        db,
        account,
        options,
        rows.map((row) =>
            statement.bind(
                accountId,
                row.kind,
                row.key,
                row.part,
                row.parts,
                Number(row.deleted),
                row.body,
                options.baseRevision + 1,
                accountId,
                options.baseRevision
            )
        )
    );
}

export async function stageRows(
    db: D1Database,
    accountId: string,
    uploadId: string,
    rows: EntityRow[]
): Promise<void> {
    await getAccount(db, accountId);
    const now = Date.now();
    const statement = db.prepare(
        "INSERT OR REPLACE INTO uploads " +
            "(account_id, upload_id, kind, key, part, parts, deleted, body, created_at) " +
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
    );
    await db.batch([
        db.prepare("DELETE FROM uploads WHERE created_at < ?").bind(now - UPLOAD_LIFETIME_MS),
        ...rows.map((row) =>
            statement.bind(
                accountId,
                uploadId,
                row.kind,
                row.key,
                row.part,
                row.parts,
                Number(row.deleted),
                row.body,
                now
            )
        ),
    ]);
}

/**
 * Applies a staged upload with a fixed number of statements, however large it is.
 * With `replace`, every entity row that was not uploaded becomes a tombstone.
 */
export async function commitUpload(
    db: D1Database,
    accountId: string,
    options: CommitOptions & { rowCount: number; replace: boolean }
): Promise<Account> {
    const { account, applied } = await openCommit(db, accountId, options);
    if (applied) return account;
    const { baseRevision, operationId, rowCount, replace } = options;
    const staged = await db
        .prepare("SELECT COUNT(*) AS total FROM uploads WHERE account_id = ? AND upload_id = ?")
        .bind(accountId, operationId)
        .first<number>("total");
    if (staged !== rowCount) {
        throw new ApiError(409, "upload_incomplete", "上传内容不完整，请重新同步");
    }
    const revision = baseRevision + 1;
    const writes: D1PreparedStatement[] = [];
    if (replace) {
        writes.push(
            db
                .prepare(
                    "UPDATE entities SET deleted = 1, body = '', revision = ? " +
                        `WHERE account_id = ? AND deleted = 0 AND ${GUARD} AND NOT EXISTS (` +
                        "SELECT 1 FROM uploads u WHERE u.account_id = entities.account_id " +
                        "AND u.upload_id = ? AND u.kind = entities.kind " +
                        "AND u.key = entities.key AND u.part = entities.part)"
                )
                .bind(revision, accountId, accountId, baseRevision, operationId)
        );
    }
    writes.push(
        db
            .prepare(
                "INSERT INTO entities " +
                    "(account_id, kind, key, part, parts, deleted, body, revision) " +
                    "SELECT account_id, kind, key, part, parts, deleted, body, ? FROM uploads " +
                    `WHERE account_id = ? AND upload_id = ? AND ${GUARD}${UPSERT}`
            )
            .bind(revision, accountId, operationId, accountId, baseRevision),
        db
            .prepare(`DELETE FROM uploads WHERE account_id = ? AND upload_id = ? AND ${GUARD}`)
            .bind(accountId, operationId, accountId, baseRevision)
    );
    return commit(db, account, options, writes);
}

/**
 * Returns the rows changed after `afterRevision` as NDJSON: one metadata line, then a header
 * line and a body line per row. Pages are bounded by size so one request stays cheap.
 */
export async function readChanges(
    db: D1Database,
    accountId: string,
    afterRevision: number,
    cursor: Cursor | null
): Promise<string> {
    const account = await getAccount(db, accountId);
    if (afterRevision > account.revision) {
        throw new ApiError(409, "invalid_cursor", "本地版本高于云端版本", {
            currentRevision: account.revision,
        });
    }
    const from = cursor ?? { kind: "", key: "", part: -1 };
    const where = "account_id = ? AND revision > ? AND (kind, key, part) > (?, ?, ?)";
    const bounds = [accountId, afterRevision, from.kind, from.key, from.part] as const;
    const sizes = (
        await db
            .prepare(
                `SELECT kind, key, part, length(body) AS size FROM entities WHERE ${where} ` +
                    "ORDER BY kind, key, part LIMIT ?"
            )
            .bind(...bounds, PAGE_ROWS + 1)
            .all<Cursor & { size: number }>()
    ).results;

    let count = 0;
    let chars = 0;
    while (count < Math.min(sizes.length, PAGE_ROWS)) {
        chars += sizes[count].size;
        if (count && chars > PAGE_CHARS) break;
        count += 1;
    }
    const last = count ? sizes[count - 1] : null;
    const rows = last
        ? (
              await db
                  .prepare(
                      `SELECT kind, key, part, parts, deleted, body FROM entities WHERE ${where} ` +
                          "AND (kind, key, part) <= (?, ?, ?) ORDER BY kind, key, part"
                  )
                  .bind(...bounds, last.kind, last.key, last.part)
                  .all<StoredRow>()
          ).results
        : [];

    const next =
        last && count < sizes.length ? { kind: last.kind, key: last.key, part: last.part } : null;
    const lines = [JSON.stringify({ ...account, next })];
    for (const { body, deleted, ...header } of rows) {
        lines.push(JSON.stringify({ ...header, deleted: Boolean(deleted) }), body);
    }
    return `${lines.join("\n")}\n`;
}
