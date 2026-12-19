import type { SaltNetSyncSnapshotV1, SyncFavoriteV1, SyncUserV1 } from "./type";
import { parseSaltNetSyncSnapshot } from "./snapshot";

export type SyncMergeConflictKind =
    | "value"
    | "add-add"
    | "delete-edit"
    | "order"
    | "history-event"
    | "history-generation";

export interface SyncMergeConflict {
    id: string;
    path: string;
    kind: SyncMergeConflictKind;
    base: unknown;
    local: unknown;
    cloud: unknown;
}

export interface SyncMergeResult {
    snapshot: SaltNetSyncSnapshotV1;
    conflicts: SyncMergeConflict[];
}

export type SyncConflictPreference = "local" | "cloud";

interface MergeContext {
    conflicts: SyncMergeConflict[];
    preference: SyncConflictPreference;
}

function clone<T>(value: T): T {
    return structuredClone(value);
}

function equal(left: unknown, right: unknown): boolean {
    return JSON.stringify(left) === JSON.stringify(right);
}

function conflict(
    context: MergeContext,
    path: string,
    kind: SyncMergeConflictKind,
    base: unknown,
    local: unknown,
    cloud: unknown
): void {
    context.conflicts.push({
        id: `${kind}:${path}`,
        path,
        kind,
        base: clone(base),
        local: clone(local),
        cloud: clone(cloud),
    });
}

function isObject(value: unknown): value is Record<string, unknown> {
    return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function hasOwn(value: object, key: string): boolean {
    return Object.prototype.hasOwnProperty.call(value, key);
}

function mergeIdentityArray<T>(
    base: T[],
    local: T[],
    cloud: T[],
    path: string,
    getKey: (value: T) => string,
    context: MergeContext
): T[] {
    const baseMap = new Map(base.map(value => [getKey(value), value]));
    const localMap = new Map(local.map(value => [getKey(value), value]));
    const cloudMap = new Map(cloud.map(value => [getKey(value), value]));
    const result = new Map<string, T>();
    const keys = new Set([...baseMap.keys(), ...localMap.keys(), ...cloudMap.keys()]);

    for (const key of keys) {
        const baseValue = baseMap.get(key);
        const localValue = localMap.get(key);
        const cloudValue = cloudMap.get(key);
        if (localValue && cloudValue) {
            if (equal(localValue, cloudValue) || !baseValue) {
                if (!baseValue && !equal(localValue, cloudValue)) {
                    conflict(
                        context,
                        `${path}.${key}`,
                        path === "scoreHistory" ? "history-event" : "add-add",
                        undefined,
                        localValue,
                        cloudValue
                    );
                }
                result.set(key, clone(context.preference === "local" ? localValue : cloudValue));
            } else if (equal(localValue, baseValue)) {
                result.set(key, clone(cloudValue));
            } else if (equal(cloudValue, baseValue)) {
                result.set(key, clone(localValue));
            } else {
                conflict(
                    context,
                    `${path}.${key}`,
                    path === "scoreHistory" ? "history-event" : "value",
                    baseValue,
                    localValue,
                    cloudValue
                );
                result.set(key, clone(context.preference === "local" ? localValue : cloudValue));
            }
        } else if (localValue && !cloudValue) {
            if (!baseValue) {
                result.set(key, clone(localValue));
            } else if (!equal(localValue, baseValue)) {
                conflict(
                    context,
                    `${path}.${key}`,
                    "delete-edit",
                    baseValue,
                    localValue,
                    undefined
                );
                if (context.preference === "local") result.set(key, clone(localValue));
            }
        } else if (!localValue && cloudValue) {
            if (!baseValue || equal(cloudValue, baseValue)) {
                if (!baseValue) result.set(key, clone(cloudValue));
            } else {
                conflict(
                    context,
                    `${path}.${key}`,
                    "delete-edit",
                    baseValue,
                    undefined,
                    cloudValue
                );
                if (context.preference === "cloud") result.set(key, clone(cloudValue));
            }
        }
    }

    const orderedKeys = [...cloud.map(getKey), ...local.map(getKey), ...base.map(getKey)].filter(
        (key, index, values) => result.has(key) && values.indexOf(key) === index
    );
    return orderedKeys.map(key => result.get(key) as T);
}

function mergeValue(
    base: unknown,
    local: unknown,
    cloud: unknown,
    path: string,
    context: MergeContext
): unknown {
    if (equal(local, cloud)) return clone(cloud);
    if (equal(local, base)) return clone(cloud);
    if (equal(cloud, base)) return clone(local);

    if (Array.isArray(base) && Array.isArray(local) && Array.isArray(cloud)) {
        if (path === "nearcadeData.favoriteShopIds") {
            return mergeIdentityArray(base, local, cloud, path, value => String(value), context);
        }
        if (path.endsWith(".data.ratingHistory")) {
            return mergeIdentityArray(
                base,
                local,
                cloud,
                path,
                value => String((value as { time?: unknown }).time),
                context
            );
        }
    }

    if (isObject(base) && isObject(local) && isObject(cloud)) {
        const result: Record<string, unknown> = {};
        const keys = new Set([...Object.keys(base), ...Object.keys(local), ...Object.keys(cloud)]);
        for (const key of keys) {
            const hasBase = hasOwn(base, key);
            const hasLocal = hasOwn(local, key);
            const hasCloud = hasOwn(cloud, key);
            const childPath = `${path}.${key}`;
            if (!hasLocal && !hasCloud) continue;
            if (!hasLocal) {
                if (!hasBase) {
                    result[key] = clone(cloud[key]);
                } else if (!equal(cloud[key], base[key])) {
                    conflict(context, childPath, "delete-edit", base[key], undefined, cloud[key]);
                    if (context.preference === "cloud") result[key] = clone(cloud[key]);
                }
                continue;
            }
            if (!hasCloud) {
                if (!hasBase) {
                    result[key] = clone(local[key]);
                } else if (!equal(local[key], base[key])) {
                    conflict(context, childPath, "delete-edit", base[key], local[key], undefined);
                    if (context.preference === "local") result[key] = clone(local[key]);
                }
                continue;
            }
            result[key] = hasBase
                ? mergeValue(base[key], local[key], cloud[key], childPath, context)
                : mergeAddedValue(local[key], cloud[key], childPath, context);
        }
        return result;
    }

    conflict(context, path, "value", base, local, cloud);
    return clone(context.preference === "local" ? local : cloud);
}

function mergeAddedValue(
    local: unknown,
    cloud: unknown,
    path: string,
    context: MergeContext
): unknown {
    if (equal(local, cloud)) return clone(cloud);
    if (isObject(local) && isObject(cloud)) {
        const result: Record<string, unknown> = {};
        const keys = new Set([...Object.keys(local), ...Object.keys(cloud)]);
        for (const key of keys) {
            if (!hasOwn(local, key)) result[key] = clone(cloud[key]);
            else if (!hasOwn(cloud, key)) result[key] = clone(local[key]);
            else result[key] = mergeAddedValue(local[key], cloud[key], `${path}.${key}`, context);
        }
        return result;
    }
    conflict(context, path, "add-add", undefined, local, cloud);
    return clone(context.preference === "local" ? local : cloud);
}

function relativeOrderChanged(base: string[], side: string[], final: Set<string>): boolean {
    const sideSet = new Set(side);
    const expected = base.filter(uid => final.has(uid) && sideSet.has(uid));
    const actual = side.filter(uid => final.has(uid) && base.includes(uid));
    return !equal(expected, actual);
}

function mergeOrder(
    base: string[],
    local: string[],
    cloud: string[],
    finalValues: Set<string>,
    path: string,
    context: MergeContext
): string[] {
    const baseSet = new Set(base);
    const localChanged = relativeOrderChanged(base, local, finalValues);
    const cloudChanged = relativeOrderChanged(base, cloud, finalValues);
    const edges = new Map<string, Set<string>>();
    const indegree = new Map([...finalValues].map(uid => [uid, 0]));

    function addSequence(sequence: string[], sideChanged: boolean, otherChanged: boolean): void {
        const filtered = sequence.filter(uid => finalValues.has(uid));
        for (let index = 1; index < filtered.length; index += 1) {
            const before = filtered[index - 1];
            const after = filtered[index];
            if (!sideChanged && otherChanged && baseSet.has(before) && baseSet.has(after)) continue;
            const targets = edges.get(before) ?? new Set<string>();
            if (!targets.has(after)) {
                targets.add(after);
                edges.set(before, targets);
                indegree.set(after, (indegree.get(after) ?? 0) + 1);
            }
        }
    }

    addSequence(local, localChanged, cloudChanged);
    addSequence(cloud, cloudChanged, localChanged);

    const preferredOrder = context.preference === "local" ? local : cloud;
    const secondaryOrder = context.preference === "local" ? cloud : local;
    const preference = [...preferredOrder, ...secondaryOrder, ...base, ...finalValues].filter(
        (uid, index, values) => finalValues.has(uid) && values.indexOf(uid) === index
    );
    const rank = new Map(preference.map((uid, index) => [uid, index]));
    const ready = [...finalValues].filter(uid => indegree.get(uid) === 0);
    const result: string[] = [];
    while (ready.length) {
        ready.sort((left, right) => (rank.get(left) ?? Infinity) - (rank.get(right) ?? Infinity));
        const current = ready.shift() as string;
        result.push(current);
        for (const target of edges.get(current) ?? []) {
            const next = (indegree.get(target) ?? 0) - 1;
            indegree.set(target, next);
            if (next === 0) ready.push(target);
        }
    }
    if (result.length === finalValues.size) return result;

    conflict(context, path, "order", base, local, cloud);
    return preference;
}

function mergeKeyedObjects<T extends object>(
    base: T[],
    local: T[],
    cloud: T[],
    path: string,
    getKey: (value: T) => string,
    context: MergeContext,
    mergeItem: (baseValue: T, localValue: T, cloudValue: T, itemPath: string) => T
): T[] {
    const baseMap = new Map(base.map(value => [getKey(value), value]));
    const localMap = new Map(local.map(value => [getKey(value), value]));
    const cloudMap = new Map(cloud.map(value => [getKey(value), value]));
    const result = new Map<string, T>();
    const keys = new Set([...baseMap.keys(), ...localMap.keys(), ...cloudMap.keys()]);

    for (const key of keys) {
        const baseValue = baseMap.get(key);
        const localValue = localMap.get(key);
        const cloudValue = cloudMap.get(key);
        const itemPath = `${path}.${key}`;
        if (localValue && cloudValue) {
            if (!baseValue) {
                result.set(key, mergeAddedValue(localValue, cloudValue, itemPath, context) as T);
            } else {
                result.set(key, mergeItem(baseValue, localValue, cloudValue, itemPath));
            }
        } else if (localValue && !cloudValue) {
            if (!baseValue) {
                result.set(key, clone(localValue));
            } else if (!equal(localValue, baseValue)) {
                conflict(context, itemPath, "delete-edit", baseValue, localValue, undefined);
                if (context.preference === "local") result.set(key, clone(localValue));
            }
        } else if (!localValue && cloudValue) {
            if (!baseValue) {
                result.set(key, clone(cloudValue));
            } else if (!equal(cloudValue, baseValue)) {
                conflict(context, itemPath, "delete-edit", baseValue, undefined, cloudValue);
                if (context.preference === "cloud") result.set(key, clone(cloudValue));
            }
        }
    }

    const order = mergeOrder(
        base.map(getKey),
        local.map(getKey),
        cloud.map(getKey),
        new Set(result.keys()),
        `${path}.__order`,
        context
    );
    return order.map(key => result.get(key) as T);
}

function favoriteChartKey(value: unknown): string {
    const chart = value as { i: number; d: number };
    return `${chart.i}-${chart.d}`;
}

function mergeFavorite(
    base: SyncFavoriteV1,
    local: SyncFavoriteV1,
    cloud: SyncFavoriteV1,
    path: string,
    context: MergeContext
): SyncFavoriteV1 {
    const { charts: baseCharts, ...baseFields } = base;
    const { charts: localCharts, ...localFields } = local;
    const { charts: cloudCharts, ...cloudFields } = cloud;
    const merged = mergeValue(
        baseFields,
        localFields,
        cloudFields,
        path,
        context
    ) as SyncFavoriteV1;
    merged.charts = mergeIdentityArray(
        baseCharts,
        localCharts,
        cloudCharts,
        `${path}.charts`,
        favoriteChartKey,
        context
    );
    return merged;
}

function historyKey(value: unknown): string {
    const event = value as {
        userUid: string;
        batchId: string;
        chartKey: string;
        sequence: number;
        kind: string;
    };
    return `${event.userUid}:${event.batchId}:${event.chartKey}:${event.sequence}:${event.kind}`;
}

function mergeAppendOnlyHistory(
    base: SaltNetSyncSnapshotV1["scoreHistory"],
    local: SaltNetSyncSnapshotV1["scoreHistory"],
    cloud: SaltNetSyncSnapshotV1["scoreHistory"],
    context: MergeContext
): SaltNetSyncSnapshotV1["scoreHistory"] {
    const baseMap = new Map(base.map(event => [historyKey(event), event]));
    const localMap = new Map(local.map(event => [historyKey(event), event]));
    const cloudMap = new Map(cloud.map(event => [historyKey(event), event]));
    const keys = [...cloudMap.keys(), ...localMap.keys(), ...baseMap.keys()].filter(
        (key, index, values) => values.indexOf(key) === index
    );
    return keys.map(key => {
        const baseEvent = baseMap.get(key);
        const localEvent = localMap.get(key);
        const cloudEvent = cloudMap.get(key);
        const candidates = [baseEvent, localEvent, cloudEvent].filter(
            (event): event is NonNullable<typeof event> => Boolean(event)
        );
        if (candidates.some(event => !equal(event, candidates[0]))) {
            conflict(
                context,
                `scoreHistory.${key}`,
                "history-event",
                baseEvent,
                localEvent,
                cloudEvent
            );
        }
        const preferredEvent =
            context.preference === "local"
                ? (localEvent ?? cloudEvent)
                : (cloudEvent ?? localEvent);
        return clone(preferredEvent ?? (baseEvent as (typeof candidates)[number]));
    });
}

function mergeHistory(
    base: SaltNetSyncSnapshotV1,
    local: SaltNetSyncSnapshotV1,
    cloud: SaltNetSyncSnapshotV1,
    context: MergeContext
): { generation: string; events: SaltNetSyncSnapshotV1["scoreHistory"] } {
    const baseGeneration = base.historyGeneration;
    const localGeneration = local.historyGeneration;
    const cloudGeneration = cloud.historyGeneration;

    if (localGeneration === cloudGeneration) {
        return {
            generation: cloudGeneration,
            events: mergeAppendOnlyHistory(
                baseGeneration === cloudGeneration ? base.scoreHistory : [],
                local.scoreHistory,
                cloud.scoreHistory,
                context
            ),
        };
    }
    if (localGeneration === baseGeneration) {
        return { generation: cloudGeneration, events: clone(cloud.scoreHistory) };
    }
    if (cloudGeneration === baseGeneration) {
        return { generation: localGeneration, events: clone(local.scoreHistory) };
    }

    conflict(
        context,
        "historyGeneration",
        "history-generation",
        baseGeneration,
        localGeneration,
        cloudGeneration
    );
    return context.preference === "local"
        ? { generation: localGeneration, events: clone(local.scoreHistory) }
        : { generation: cloudGeneration, events: clone(cloud.scoreHistory) };
}

export function mergeSaltNetSyncSnapshots(
    baseValue: unknown,
    localValue: unknown,
    cloudValue: unknown,
    preference: SyncConflictPreference = "cloud"
): SyncMergeResult {
    const base = parseSaltNetSyncSnapshot(baseValue);
    const local = parseSaltNetSyncSnapshot(localValue);
    const cloud = parseSaltNetSyncSnapshot(cloudValue);
    const context: MergeContext = { conflicts: [], preference };

    const users = mergeKeyedObjects(
        base.users,
        local.users,
        cloud.users,
        "users",
        user => user.uid,
        context,
        (baseUser, localUser, cloudUser, path) =>
            mergeValue(baseUser, localUser, cloudUser, path, context) as SyncUserV1
    );
    const favorites = mergeKeyedObjects(
        base.favorites,
        local.favorites,
        cloud.favorites,
        "favorites",
        favorite => favorite.uid,
        context,
        (baseFavorite, localFavorite, cloudFavorite, path) =>
            mergeFavorite(baseFavorite, localFavorite, cloudFavorite, path, context)
    );
    const history = mergeHistory(base, local, cloud, context);
    const userUids = new Set(users.map(user => user.uid));

    const snapshot = parseSaltNetSyncSnapshot({
        schemaVersion: 1,
        historyGeneration: history.generation,
        users,
        scoreHistory: history.events.filter(event => userUids.has(event.userUid)),
        favorites,
        appSettings: mergeValue(
            base.appSettings,
            local.appSettings,
            cloud.appSettings,
            "appSettings",
            context
        ),
        nearcadeData: mergeValue(
            base.nearcadeData,
            local.nearcadeData,
            cloud.nearcadeData,
            "nearcadeData",
            context
        ),
    });
    return { snapshot, conflicts: context.conflicts };
}
