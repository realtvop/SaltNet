import type { AppSettings } from "@/components/app/appSettings";
import type { NearcadeData } from "@/components/integrations/nearcade/type";
import type { SyncMutationV1 } from "./protocol";
import { parseSaltNetSyncSnapshot } from "./snapshot";
import type { SaltNetSyncSnapshotV1 } from "./type";

function equal(left: unknown, right: unknown): boolean {
    return JSON.stringify(left) === JSON.stringify(right);
}

function historyKey(event: SaltNetSyncSnapshotV1["scoreHistory"][number]): string {
    return `${event.userUid}:${event.batchId}:${event.chartKey}:${event.sequence}:${event.kind}`;
}

function assertExactOrder(current: string[], requested: string[], field: string): void {
    if (
        current.length !== requested.length ||
        new Set(requested).size !== requested.length ||
        requested.some(uid => !current.includes(uid))
    ) {
        throw new Error(`${field} 排序与当前对象集合不一致`);
    }
}

export function applySyncMutations(
    value: unknown,
    mutations: SyncMutationV1[]
): SaltNetSyncSnapshotV1 {
    const snapshot = parseSaltNetSyncSnapshot(value);
    for (const mutation of mutations) {
        switch (mutation.type) {
            case "user.upsert": {
                const index = snapshot.users.findIndex(user => user.uid === mutation.user.uid);
                if (index === -1) snapshot.users.push(structuredClone(mutation.user));
                else snapshot.users[index] = structuredClone(mutation.user);
                break;
            }
            case "user.delete": {
                const index = snapshot.users.findIndex(user => user.uid === mutation.userUid);
                if (index === -1) throw new Error("要删除的游戏用户不存在");
                snapshot.users.splice(index, 1);
                snapshot.scoreHistory = snapshot.scoreHistory.filter(
                    event => event.userUid !== mutation.userUid
                );
                break;
            }
            case "users.reorder": {
                assertExactOrder(
                    snapshot.users.map(user => user.uid),
                    mutation.userUids,
                    "用户"
                );
                const users = new Map(snapshot.users.map(user => [user.uid, user]));
                snapshot.users = mutation.userUids.map(
                    uid => users.get(uid) as (typeof snapshot.users)[number]
                );
                break;
            }
            case "favorite.upsert": {
                const index = snapshot.favorites.findIndex(
                    favorite => favorite.uid === mutation.favorite.uid
                );
                if (index === -1) snapshot.favorites.push(structuredClone(mutation.favorite));
                else snapshot.favorites[index] = structuredClone(mutation.favorite);
                break;
            }
            case "favorite.delete": {
                const index = snapshot.favorites.findIndex(
                    favorite => favorite.uid === mutation.favoriteUid
                );
                if (index === -1) throw new Error("要删除的收藏夹不存在");
                snapshot.favorites.splice(index, 1);
                break;
            }
            case "favorites.reorder": {
                assertExactOrder(
                    snapshot.favorites.map(favorite => favorite.uid),
                    mutation.favoriteUids,
                    "收藏夹"
                );
                const favorites = new Map(
                    snapshot.favorites.map(favorite => [favorite.uid, favorite])
                );
                snapshot.favorites = mutation.favoriteUids.map(
                    uid => favorites.get(uid) as (typeof snapshot.favorites)[number]
                );
                break;
            }
            case "settings.patch":
                snapshot.appSettings = { ...snapshot.appSettings, ...mutation.values };
                break;
            case "nearcade.patch":
                snapshot.nearcadeData = { ...snapshot.nearcadeData, ...mutation.values };
                break;
            case "history.reset":
                if (mutation.generationId === snapshot.historyGeneration) {
                    throw new Error("新的成绩历史世代不能与当前世代相同");
                }
                snapshot.historyGeneration = mutation.generationId;
                snapshot.scoreHistory = [];
                break;
            case "history.append": {
                if (mutation.generationId !== snapshot.historyGeneration) {
                    throw new Error("成绩历史世代已经变化");
                }
                const existing = new Map(
                    snapshot.scoreHistory.map(event => [historyKey(event), event])
                );
                for (const event of mutation.events) {
                    const previous = existing.get(historyKey(event));
                    if (previous && !equal(previous, event)) {
                        throw new Error("相同成绩历史事件具有不同内容");
                    }
                    if (!previous) snapshot.scoreHistory.push(structuredClone(event));
                }
                break;
            }
        }
    }
    return parseSaltNetSyncSnapshot(snapshot);
}

function changedFields<T extends object>(base: T, target: T): Partial<T> {
    const result: Partial<T> = {};
    for (const key of Object.keys(target) as Array<keyof T>) {
        if (!equal(base[key], target[key])) result[key] = structuredClone(target[key]);
    }
    return result;
}

export function createSyncMutations(baseValue: unknown, targetValue: unknown): SyncMutationV1[] {
    const base = parseSaltNetSyncSnapshot(baseValue);
    const target = parseSaltNetSyncSnapshot(targetValue);
    const mutations: SyncMutationV1[] = [];

    const baseUsers = new Map(base.users.map(user => [user.uid, user]));
    const targetUsers = new Map(target.users.map(user => [user.uid, user]));
    for (const user of base.users) {
        if (!targetUsers.has(user.uid)) mutations.push({ type: "user.delete", userUid: user.uid });
    }
    for (const user of target.users) {
        if (!equal(baseUsers.get(user.uid), user)) {
            mutations.push({ type: "user.upsert", user: structuredClone(user) });
        }
    }
    if (
        !equal(
            base.users.map(user => user.uid),
            target.users.map(user => user.uid)
        )
    ) {
        mutations.push({ type: "users.reorder", userUids: target.users.map(user => user.uid) });
    }

    const baseFavorites = new Map(base.favorites.map(favorite => [favorite.uid, favorite]));
    const targetFavorites = new Map(target.favorites.map(favorite => [favorite.uid, favorite]));
    for (const favorite of base.favorites) {
        if (!targetFavorites.has(favorite.uid)) {
            mutations.push({ type: "favorite.delete", favoriteUid: favorite.uid });
        }
    }
    for (const favorite of target.favorites) {
        if (!equal(baseFavorites.get(favorite.uid), favorite)) {
            mutations.push({ type: "favorite.upsert", favorite: structuredClone(favorite) });
        }
    }
    if (
        !equal(
            base.favorites.map(item => item.uid),
            target.favorites.map(item => item.uid)
        )
    ) {
        mutations.push({
            type: "favorites.reorder",
            favoriteUids: target.favorites.map(item => item.uid),
        });
    }

    const settings = changedFields<AppSettings>(base.appSettings, target.appSettings);
    if (Object.keys(settings).length) mutations.push({ type: "settings.patch", values: settings });
    const nearcade = changedFields<NearcadeData>(base.nearcadeData, target.nearcadeData);
    if (Object.keys(nearcade).length) mutations.push({ type: "nearcade.patch", values: nearcade });

    if (base.historyGeneration !== target.historyGeneration) {
        mutations.push({ type: "history.reset", generationId: target.historyGeneration });
        if (target.scoreHistory.length) {
            mutations.push({
                type: "history.append",
                generationId: target.historyGeneration,
                events: structuredClone(target.scoreHistory),
            });
        }
    } else {
        const baseEvents = new Map(base.scoreHistory.map(event => [historyKey(event), event]));
        const additions = target.scoreHistory.filter(event => {
            const previous = baseEvents.get(historyKey(event));
            if (previous && !equal(previous, event)) {
                throw new Error("相同成绩历史事件具有不同内容");
            }
            return !previous;
        });
        if (additions.length) {
            mutations.push({
                type: "history.append",
                generationId: target.historyGeneration,
                events: structuredClone(additions),
            });
        }
    }

    return mutations;
}
