-- Replaces the whole-snapshot storage. Nothing is migrated.
DROP TABLE operation_chunks;
DROP TABLE sync_operations;
DROP TABLE snapshot_chunks;
DROP TABLE sync_accounts;

CREATE TABLE accounts (
    id TEXT PRIMARY KEY NOT NULL,
    creation_request_id TEXT NOT NULL UNIQUE,
    revision INTEGER NOT NULL CHECK (revision >= 1),
    last_operation_id TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);

CREATE TABLE entities (
    account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    key TEXT NOT NULL,
    part INTEGER NOT NULL,
    parts INTEGER NOT NULL,
    deleted INTEGER NOT NULL,
    body TEXT NOT NULL,
    revision INTEGER NOT NULL,
    PRIMARY KEY (account_id, kind, key, part)
);

CREATE INDEX entities_revision ON entities (account_id, revision);

CREATE TABLE uploads (
    account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    upload_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    key TEXT NOT NULL,
    part INTEGER NOT NULL,
    parts INTEGER NOT NULL,
    deleted INTEGER NOT NULL,
    body TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (account_id, upload_id, kind, key, part)
);

CREATE INDEX uploads_created ON uploads (created_at);
