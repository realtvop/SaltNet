import type { SyncRowV2 } from "./protocol";
import type { SaltNetSyncSnapshotV1, SyncFavoriteV1, SyncUserV1 } from "./type";
import type { ScoreHistoryEventV1 } from "@/components/data/user/scoreHistory";
import { decodeBody, encodeBody, stableStringify } from "./pack";
import { getScoreHistoryEventId, parseSaltNetSyncSnapshot } from "./snapshot";

export interface SyncEntity {
    kind: "user" | "history" | "favorite" | "meta";
    key: string;
    body: string;
}

export type SyncEntityMap = Map<string, SyncEntity>;

// These keep every request within the Worker's row and size limits.
const PART_CHARS = 300_000;
const BATCH_CHARS = 600_000;
const BATCH_ROWS = 30;

function entityId(kind: string, key: string): string {
    return `${kind}\n${key}`;
}

const FORMAT_KEY = "format";
const FORMAT_ID = entityId("meta", FORMAT_KEY);

/** Whether the cloud account has been written in the packed format of `pack.ts`. */
export function isPacked(entities: SyncEntityMap): boolean {
    return entities.has(FORMAT_ID);
}

/** The entities of the last synced snapshot, as the cloud holds them. */
export function baselineToEntities(
    snapshot: SaltNetSyncSnapshotV1,
    packed: boolean
): SyncEntityMap {
    const entities = snapshotToEntities(snapshot);
    if (!packed) entities.delete(FORMAT_ID);
    return entities;
}

export function snapshotToEntities(snapshot: SaltNetSyncSnapshotV1): SyncEntityMap {
    const entities: SyncEntityMap = new Map();
    function add(kind: SyncEntity["kind"], key: string, value: unknown): void {
        const body = kind === "meta" ? stableStringify(value) : encodeBody(value);
        entities.set(entityId(kind, key), { kind, key, body });
    }

    for (const user of snapshot.users) add("user", user.uid, user);
    for (const favorite of snapshot.favorites) add("favorite", favorite.uid, favorite);

    const batches = new Map<string, ScoreHistoryEventV1[]>();
    for (const event of snapshot.scoreHistory) {
        const key = `${event.userUid}/${event.batchId}`;
        const batch = batches.get(key);
        if (batch) batch.push(event);
        else batches.set(key, [event]);
    }
    for (const [key, events] of batches) {
        add(
            "history",
            key,
            // The ID repeats the other fields, so it is rebuilt when reading.
            events
                .sort((left, right) => (left.id < right.id ? -1 : 1))
                .map(({ id: _id, ...event }) => event)
        );
    }

    add("meta", FORMAT_KEY, 1);
    add("meta", "historyGeneration", snapshot.historyGeneration);
    add("meta", "settings", snapshot.appSettings);
    add("meta", "nearcade", snapshot.nearcadeData);
    add(
        "meta",
        "userOrder",
        snapshot.users.map(user => user.uid)
    );
    add(
        "meta",
        "favoriteOrder",
        snapshot.favorites.map(favorite => favorite.uid)
    );
    return entities;
}

export function entitiesToSnapshot(entities: SyncEntityMap): SaltNetSyncSnapshotV1 {
    const sorted = [...entities.entries()]
        .sort(([left], [right]) => (left < right ? -1 : 1))
        .map(([, entity]) => entity);
    function meta(key: string): unknown {
        const entity = entities.get(entityId("meta", key));
        if (!entity) throw new Error("云端账户数据不完整");
        return JSON.parse(entity.body);
    }
    function ordered<T extends { uid: string }>(kind: string, orderKey: string): T[] {
        const items = new Map(
            sorted
                .filter(entity => entity.kind === kind)
                .map(entity => [entity.key, decodeBody(entity.body) as T])
        );
        const result: T[] = [];
        for (const uid of meta(orderKey) as string[]) {
            const item = items.get(uid);
            if (item) result.push(item);
            items.delete(uid);
        }
        return [...result, ...items.values()];
    }

    return parseSaltNetSyncSnapshot({
        schemaVersion: 1,
        historyGeneration: meta("historyGeneration"),
        users: ordered<SyncUserV1>("user", "userOrder"),
        scoreHistory: sorted
            .filter(entity => entity.kind === "history")
            .flatMap(entity => decodeBody(entity.body) as ScoreHistoryEventV1[])
            .map(event => ({ ...event, id: getScoreHistoryEventId(event) })),
        favorites: ordered<SyncFavoriteV1>("favorite", "favoriteOrder"),
        appSettings: meta("settings"),
        nearcadeData: meta("nearcade"),
    });
}

function splitBody(body: string): string[] {
    const parts: string[] = [];
    let start = 0;
    while (body.length - start > PART_CHARS) {
        let end = start + PART_CHARS;
        // Splitting a surrogate pair would corrupt the character in transit.
        const last = body.charCodeAt(end - 1);
        if (last >= 0xd800 && last <= 0xdbff) end -= 1;
        parts.push(body.slice(start, end));
        start = end;
    }
    parts.push(body.slice(start));
    return parts;
}

function entityRows({ kind, key, body }: SyncEntity): SyncRowV2[] {
    const bodies = splitBody(body);
    return bodies.map((part, index) => ({
        kind,
        key,
        part: index,
        parts: bodies.length,
        deleted: false,
        body: part,
    }));
}

/**
 * Rows that turn `base` into `target`, including tombstones. A base from before the packed format
 * is sent again in full, since unchanged entities would otherwise never be packed.
 */
export function diffEntities(base: SyncEntityMap, target: SyncEntityMap): SyncRowV2[] {
    const rows: SyncRowV2[] = [];
    const repack = !isPacked(base);
    for (const [id, entity] of target) {
        if (repack || base.get(id)?.body !== entity.body) rows.push(...entityRows(entity));
    }
    for (const [id, { kind, key }] of base) {
        if (!target.has(id)) {
            rows.push({ kind, key, part: 0, parts: 1, deleted: true, body: "" });
        }
    }
    return rows;
}

export function applyRows(base: SyncEntityMap, rows: SyncRowV2[]): SyncEntityMap {
    const groups = new Map<string, SyncRowV2[]>();
    for (const row of rows) {
        const id = entityId(row.kind, row.key);
        const group = groups.get(id) ?? [];
        group[row.part] = row;
        groups.set(id, group);
    }

    const result: SyncEntityMap = new Map(base);
    for (const [id, group] of groups) {
        const head = group[0];
        // Tombstones for leftover parts can arrive without the head row.
        if (!head && group.every(row => !row || row.deleted)) continue;
        if (head?.deleted) {
            result.delete(id);
            continue;
        }
        let body = "";
        for (let part = 0; part < (head?.parts ?? 1); part += 1) {
            const row = group[part];
            if (!row || row.deleted) throw new Error("云端同步数据分块不完整");
            body += row.body;
        }
        result.set(id, { kind: head.kind as SyncEntity["kind"], key: head.key, body });
    }
    return result;
}

export function batchRows(rows: SyncRowV2[]): SyncRowV2[][] {
    const batches: SyncRowV2[][] = [];
    let chars = 0;
    for (const row of rows) {
        const batch = batches.at(-1);
        if (!batch || batch.length >= BATCH_ROWS || chars + row.body.length > BATCH_CHARS) {
            batches.push([row]);
            chars = row.body.length;
        } else {
            batch.push(row);
            chars += row.body.length;
        }
    }
    return batches;
}
