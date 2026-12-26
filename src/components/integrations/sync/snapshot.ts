import type { FavoriteList, User } from "@core/user/type";
import type { LocalSyncDataV1, SaltNetSyncSnapshotV1, SyncFavoriteV1, SyncUserV1 } from "./type";
import type { ScoreHistoryEventV1 } from "@/components/data/user/scoreHistory";
import type { NearcadeData } from "@/components/integrations/nearcade/type";
import { validateScoreHistoryEvents } from "@core/user/backup";
import { ensureUniqueUserUids } from "@core/user/scoreHistory/userIdentity";
import localForage from "localforage";
import { normalizeAppSettings } from "@/components/app/appSettings";
import { ensureUniqueFavoriteUids } from "@/components/data/user/favoriteIdentity";
import {
    exportScoreHistoryEvents,
    flushScoreHistoryQueue,
    getActiveScoreHistoryGeneration,
    replaceScoreHistorySnapshot,
} from "@/components/data/user/scoreHistory";

const PENDING_SNAPSHOT_KEY = "saltnetSyncPendingSnapshotV1";

interface PendingSnapshotV1 {
    version: 1;
    snapshot: SaltNetSyncSnapshotV1;
}

function jsonClone<T>(value: T): T {
    return JSON.parse(JSON.stringify(value)) as T;
}

function isObject(value: unknown): value is Record<string, unknown> {
    return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function parseUsers(value: unknown): SyncUserV1[] {
    if (!Array.isArray(value)) throw new Error("同步用户数据不是数组");
    for (const user of value) {
        if (
            !isObject(user) ||
            !isObject(user.divingFish) ||
            !isObject(user.inGame) ||
            !isObject(user.settings) ||
            !isObject(user.data)
        ) {
            throw new Error("同步用户数据结构无效");
        }
    }
    return ensureUniqueUserUids(value as User[], true) as SyncUserV1[];
}

function parseFavorites(value: unknown): SyncFavoriteV1[] {
    if (!Array.isArray(value)) throw new Error("同步收藏夹数据不是数组");
    for (const favorite of value) {
        if (
            !isObject(favorite) ||
            typeof favorite.name !== "string" ||
            !Array.isArray(favorite.charts) ||
            favorite.charts.some(
                chart =>
                    !isObject(chart) ||
                    !Number.isSafeInteger(chart.i) ||
                    !Number.isSafeInteger(chart.d) ||
                    Number(chart.d) < 0 ||
                    Number(chart.d) > 4
            )
        ) {
            throw new Error("同步收藏夹数据结构无效");
        }
    }
    return ensureUniqueFavoriteUids(value as FavoriteList[], true) as SyncFavoriteV1[];
}

function parseNearcadeData(value: unknown): NearcadeData {
    if (!isObject(value)) throw new Error("同步 Nearcade 数据无效");
    if (
        (value.currentShopId !== null && !Number.isSafeInteger(value.currentShopId)) ||
        !Array.isArray(value.favoriteShopIds) ||
        value.favoriteShopIds.some(id => !Number.isSafeInteger(id)) ||
        (value.APIKey !== null && typeof value.APIKey !== "string")
    ) {
        throw new Error("同步 Nearcade 数据字段无效");
    }
    return {
        currentShopId: value.currentShopId as number | null,
        favoriteShopIds: [...(value.favoriteShopIds as number[])],
        APIKey: value.APIKey as string | null,
    };
}

export function getScoreHistoryEventId(event: Omit<ScoreHistoryEventV1, "id">): string {
    return `${event.generationId}:${event.userUid}:${event.batchId}:${event.chartKey}:${event.sequence}:${event.kind}`;
}

export function parseSaltNetSyncSnapshot(value: unknown): SaltNetSyncSnapshotV1 {
    if (!isObject(value) || value.schemaVersion !== 1) {
        throw new Error("不支持的同步快照版本");
    }
    if (
        typeof value.historyGeneration !== "string" ||
        !value.historyGeneration.trim() ||
        value.historyGeneration.length > 128
    ) {
        throw new Error("同步成绩历史世代无效");
    }

    const users = parseUsers(jsonClone(value.users));
    const historyGeneration = value.historyGeneration;
    const scoreHistory = validateScoreHistoryEvents(
        jsonClone(value.scoreHistory),
        new Set(users.map(user => user.uid))
    ).map(event => ({
        ...event,
        id: getScoreHistoryEventId({ ...event, generationId: historyGeneration }),
        generationId: historyGeneration,
    }));
    return {
        schemaVersion: 1,
        historyGeneration,
        users,
        scoreHistory,
        favorites: parseFavorites(jsonClone(value.favorites)),
        appSettings: normalizeAppSettings(jsonClone(value.appSettings)),
        nearcadeData: parseNearcadeData(jsonClone(value.nearcadeData)),
    };
}

export async function createLocalSyncSnapshot(
    data: LocalSyncDataV1
): Promise<SaltNetSyncSnapshotV1> {
    if (!(await flushScoreHistoryQueue())) {
        throw new Error("成绩历史仍有未保存内容，无法创建同步快照");
    }
    const historyGeneration = await getActiveScoreHistoryGeneration();
    const scoreHistory = await exportScoreHistoryEvents();
    return parseSaltNetSyncSnapshot({
        schemaVersion: 1,
        historyGeneration,
        users: data.users,
        scoreHistory,
        favorites: data.favorites,
        appSettings: data.appSettings,
        nearcadeData: data.nearcadeData,
    });
}

async function applySnapshot(snapshot: SaltNetSyncSnapshotV1): Promise<void> {
    await Promise.all([
        localForage.setItem("users", snapshot.users),
        localForage.setItem("favorites", snapshot.favorites),
        localForage.setItem("appSettings", snapshot.appSettings),
        localForage.setItem("nearcadeData", snapshot.nearcadeData),
    ]);
    await replaceScoreHistorySnapshot(snapshot.historyGeneration, snapshot.scoreHistory);
}

export async function replaceLocalSyncSnapshot(value: unknown): Promise<SaltNetSyncSnapshotV1> {
    const snapshot = parseSaltNetSyncSnapshot(value);
    const pending = { version: 1, snapshot } satisfies PendingSnapshotV1;
    await localForage.setItem(PENDING_SNAPSHOT_KEY, pending);
    await applySnapshot(snapshot);
    await localForage.removeItem(PENDING_SNAPSHOT_KEY);
    return snapshot;
}

export async function recoverPendingLocalSyncSnapshot(): Promise<boolean> {
    const value = await localForage.getItem<unknown>(PENDING_SNAPSHOT_KEY);
    if (value === null) return false;
    if (!isObject(value) || value.version !== 1) throw new Error("待恢复的同步快照无效");
    const snapshot = parseSaltNetSyncSnapshot(value.snapshot);
    await applySnapshot(snapshot);
    await localForage.removeItem(PENDING_SNAPSHOT_KEY);
    return true;
}
