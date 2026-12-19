CREATE TABLE sync_operations (
    account_id TEXT NOT NULL,
    operation_id TEXT NOT NULL,
    operation_kind TEXT NOT NULL CHECK (operation_kind IN ('mutations', 'snapshot_replace')),
    base_revision INTEGER NOT NULL CHECK (base_revision >= 1),
    revision INTEGER NOT NULL CHECK (revision > base_revision),
    request_hash TEXT NOT NULL,
    payload_hash TEXT,
    payload_bytes INTEGER NOT NULL CHECK (payload_bytes >= 0),
    payload_chunk_count INTEGER NOT NULL CHECK (payload_chunk_count >= 0),
    created_at INTEGER NOT NULL,
    PRIMARY KEY (account_id, operation_id),
    UNIQUE (account_id, revision),
    FOREIGN KEY (account_id) REFERENCES sync_accounts(id) ON DELETE CASCADE
);

CREATE TABLE operation_chunks (
    account_id TEXT NOT NULL,
    operation_id TEXT NOT NULL,
    chunk_index INTEGER NOT NULL CHECK (chunk_index >= 0),
    byte_length INTEGER NOT NULL CHECK (byte_length > 0 AND byte_length <= 1000000),
    payload BLOB NOT NULL,
    PRIMARY KEY (account_id, operation_id, chunk_index),
    FOREIGN KEY (account_id, operation_id)
        REFERENCES sync_operations(account_id, operation_id)
        ON DELETE CASCADE
);

CREATE INDEX sync_operations_revision
ON sync_operations (account_id, revision);

CREATE INDEX operation_chunks_lookup
ON operation_chunks (account_id, operation_id, chunk_index);
