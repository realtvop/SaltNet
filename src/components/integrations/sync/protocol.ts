export interface SyncAccountV2 {
    accountId: string;
    revision: number;
    lastOperationId: string | null;
    createdAt: number;
    updatedAt: number;
}

export interface SyncCursorV2 {
    kind: string;
    key: string;
    part: number;
}

/** One stored row. A large entity spans several rows; the server never parses `body`. */
export interface SyncRowV2 {
    kind: string;
    key: string;
    part: number;
    parts: number;
    deleted: boolean;
    body: string;
}

export interface SyncChangesPageV2 extends SyncAccountV2 {
    next: SyncCursorV2 | null;
    rows: SyncRowV2[];
}
