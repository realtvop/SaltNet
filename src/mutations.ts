import { ApiError } from "./api-error";
import {
    getHistoryEventKey,
    getStableObjectUid,
    parseSnapshot,
    type JsonObject,
    type SyncMutationV1,
    type SyncSnapshotV1,
} from "./protocol";

function mutationConflict(message: string, mutationIndex: number): never {
    throw new ApiError(409, "mutation_conflict", message, { mutationIndex });
}

function findByUid(values: JsonObject[], uid: string): number {
    return values.findIndex((value) => value.uid === uid);
}

function reorderByUid(
    values: JsonObject[],
    requestedUids: string[],
    field: string,
    mutationIndex: number
): JsonObject[] {
    const current = new Map(values.map((value) => [getStableObjectUid(value, field), value]));
    if (current.size !== requestedUids.length || requestedUids.some((uid) => !current.has(uid))) {
        return mutationConflict(`${field} 排序与当前对象集合不一致`, mutationIndex);
    }
    return requestedUids.map((uid) => current.get(uid) as JsonObject);
}

function applyMutation(
    snapshot: SyncSnapshotV1,
    mutation: SyncMutationV1,
    mutationIndex: number
): void {
    switch (mutation.type) {
        case "user.upsert": {
            const uid = getStableObjectUid(mutation.user, `mutations[${mutationIndex}].user`);
            const existingIndex = findByUid(snapshot.users, uid);
            if (existingIndex === -1) snapshot.users.push(mutation.user);
            else snapshot.users[existingIndex] = mutation.user;
            return;
        }
        case "user.delete": {
            const existingIndex = findByUid(snapshot.users, mutation.userUid);
            if (existingIndex === -1) {
                return mutationConflict("要删除的游戏用户不存在", mutationIndex);
            }
            snapshot.users.splice(existingIndex, 1);
            snapshot.scoreHistory = snapshot.scoreHistory.filter(
                (event) => event.userUid !== mutation.userUid
            );
            return;
        }
        case "users.reorder":
            snapshot.users = reorderByUid(
                snapshot.users,
                mutation.userUids,
                "users",
                mutationIndex
            );
            return;
        case "favorite.upsert": {
            const uid = getStableObjectUid(
                mutation.favorite,
                `mutations[${mutationIndex}].favorite`
            );
            const existingIndex = findByUid(snapshot.favorites, uid);
            if (existingIndex === -1) snapshot.favorites.push(mutation.favorite);
            else snapshot.favorites[existingIndex] = mutation.favorite;
            return;
        }
        case "favorite.delete": {
            const existingIndex = findByUid(snapshot.favorites, mutation.favoriteUid);
            if (existingIndex === -1) {
                return mutationConflict("要删除的收藏夹不存在", mutationIndex);
            }
            snapshot.favorites.splice(existingIndex, 1);
            return;
        }
        case "favorites.reorder":
            snapshot.favorites = reorderByUid(
                snapshot.favorites,
                mutation.favoriteUids,
                "favorites",
                mutationIndex
            );
            return;
        case "settings.patch":
            snapshot.appSettings = { ...snapshot.appSettings, ...mutation.values };
            return;
        case "nearcade.patch":
            snapshot.nearcadeData = { ...snapshot.nearcadeData, ...mutation.values };
            return;
        case "history.append": {
            if (snapshot.historyGeneration !== mutation.generationId) {
                throw new ApiError(409, "history_generation_conflict", "成绩历史世代已经变化", {
                    mutationIndex,
                    currentGenerationId: snapshot.historyGeneration,
                });
            }

            const userUids = new Set(snapshot.users.map((user) => String(user.uid)));
            const existing = new Map(
                snapshot.scoreHistory.map((event) => [getHistoryEventKey(event), event])
            );
            for (const event of mutation.events) {
                if (!userUids.has(String(event.userUid))) {
                    return mutationConflict("新增成绩历史引用了不存在的用户", mutationIndex);
                }
                const key = getHistoryEventKey(event);
                const previous = existing.get(key);
                if (previous) {
                    if (JSON.stringify(previous) !== JSON.stringify(event)) {
                        return mutationConflict("相同成绩历史事件具有不同内容", mutationIndex);
                    }
                    continue;
                }
                snapshot.scoreHistory.push(event);
                existing.set(key, event);
            }
            return;
        }
        case "history.reset":
            if (snapshot.historyGeneration === mutation.generationId) {
                return mutationConflict("新的成绩历史世代不能与当前世代相同", mutationIndex);
            }
            snapshot.historyGeneration = mutation.generationId;
            snapshot.scoreHistory = [];
    }
}

export function applyMutations(
    source: SyncSnapshotV1,
    mutations: SyncMutationV1[]
): SyncSnapshotV1 {
    const snapshot = structuredClone(source);
    mutations.forEach((mutation, index) => applyMutation(snapshot, mutation, index));
    return parseSnapshot(snapshot);
}
