CREATE TABLE sync_accounts (
    id TEXT PRIMARY KEY NOT NULL,
    creation_request_id TEXT NOT NULL UNIQUE,
    revision INTEGER NOT NULL CHECK (revision >= 1),
    schema_version INTEGER NOT NULL CHECK (schema_version >= 1),
    history_generation TEXT NOT NULL,
    snapshot_hash TEXT NOT NULL,
    snapshot_bytes INTEGER NOT NULL CHECK (snapshot_bytes >= 0),
    snapshot_chunk_count INTEGER NOT NULL CHECK (snapshot_chunk_count >= 1),
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    CHECK (
        length(id) = 9
        AND substr(id, 5, 1) = '-'
        AND length(replace(id, '-', '')) = 8
        AND replace(id, '-', '') NOT GLOB '*[^0-9A-Z]*'
    )
);

CREATE TABLE snapshot_chunks (
    account_id TEXT NOT NULL,
    revision INTEGER NOT NULL CHECK (revision >= 1),
    chunk_index INTEGER NOT NULL CHECK (chunk_index >= 0),
    byte_length INTEGER NOT NULL CHECK (byte_length > 0 AND byte_length <= 1000000),
    payload BLOB NOT NULL,
    PRIMARY KEY (account_id, revision, chunk_index),
    FOREIGN KEY (account_id) REFERENCES sync_accounts(id) ON DELETE CASCADE
);

CREATE INDEX snapshot_chunks_lookup
ON snapshot_chunks (account_id, revision, chunk_index);
