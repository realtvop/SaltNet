import type { SaltNetSyncSnapshotV1, SyncFavoriteV1, SyncUserV1 } from "./type";
import type { AppSettings } from "@/components/app/appSettings";
import type { ScoreHistoryEventV1 } from "@/components/data/user/scoreHistory";
import type { NearcadeData } from "@/components/integrations/nearcade/type";

export interface UserUpsertMutationV1 {
    type: "user.upsert";
    user: SyncUserV1;
}

export interface UserDeleteMutationV1 {
    type: "user.delete";
    userUid: string;
}

export interface UsersReorderMutationV1 {
    type: "users.reorder";
    userUids: string[];
}

export interface FavoriteUpsertMutationV1 {
    type: "favorite.upsert";
    favorite: SyncFavoriteV1;
}

export interface FavoriteDeleteMutationV1 {
    type: "favorite.delete";
    favoriteUid: string;
}

export interface FavoritesReorderMutationV1 {
    type: "favorites.reorder";
    favoriteUids: string[];
}

export interface SettingsPatchMutationV1 {
    type: "settings.patch";
    values: Partial<AppSettings>;
}

export interface NearcadePatchMutationV1 {
    type: "nearcade.patch";
    values: Partial<NearcadeData>;
}

export interface HistoryAppendMutationV1 {
    type: "history.append";
    generationId: string;
    events: ScoreHistoryEventV1[];
}

export interface HistoryResetMutationV1 {
    type: "history.reset";
    generationId: string;
}

export type SyncMutationV1 =
    | UserUpsertMutationV1
    | UserDeleteMutationV1
    | UsersReorderMutationV1
    | FavoriteUpsertMutationV1
    | FavoriteDeleteMutationV1
    | FavoritesReorderMutationV1
    | SettingsPatchMutationV1
    | NearcadePatchMutationV1
    | HistoryAppendMutationV1
    | HistoryResetMutationV1;

export interface CreateSyncAccountRequestV1 {
    requestId: string;
    snapshot: SaltNetSyncSnapshotV1;
}

export interface ReplaceSyncSnapshotRequestV1 {
    baseRevision: number;
    operationId: string;
    snapshot: SaltNetSyncSnapshotV1;
}

export interface PushSyncChangesRequestV1 {
    baseRevision: number;
    operationId: string;
    mutations: SyncMutationV1[];
}

export interface SyncAccountMetadataV1 {
    accountId: string;
    revision: number;
    createdAt: number;
    updatedAt: number;
}

export interface SyncCommitResultV1 extends SyncAccountMetadataV1 {
    currentRevision: number;
    applied: boolean;
}

export interface SyncSnapshotResponseV1 extends SyncAccountMetadataV1 {
    snapshot: SaltNetSyncSnapshotV1;
}

export interface PulledSyncChangeV1 {
    operationId: string;
    baseRevision: number;
    revision: number;
    mutations: SyncMutationV1[];
}

export interface PullSyncChangesResponseV1 {
    accountId: string;
    fromRevision: number;
    toRevision: number;
    currentRevision: number;
    requiresSnapshot: boolean;
    hasMore: boolean;
    changes: PulledSyncChangeV1[];
}

function isObject(value: unknown): value is Record<string, unknown> {
    return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function assertString(value: unknown, field: string): string {
    if (typeof value !== "string" || !value) throw new Error(`${field} 无效`);
    return value;
}

function assertStringArray(value: unknown, field: string): string[] {
    if (!Array.isArray(value) || value.some(item => typeof item !== "string" || !item)) {
        throw new Error(`${field} 无效`);
    }
    return value as string[];
}

export function parseSyncMutations(value: unknown): SyncMutationV1[] {
    if (!Array.isArray(value) || !value.length) throw new Error("同步修改列表无效");
    return value.map((raw, index) => {
        if (!isObject(raw) || typeof raw.type !== "string") {
            throw new Error(`同步修改 ${index + 1} 无效`);
        }
        switch (raw.type) {
            case "user.upsert":
                if (!isObject(raw.user)) break;
                return { type: raw.type, user: raw.user as unknown as SyncUserV1 };
            case "user.delete":
                return { type: raw.type, userUid: assertString(raw.userUid, "userUid") };
            case "users.reorder":
                return { type: raw.type, userUids: assertStringArray(raw.userUids, "userUids") };
            case "favorite.upsert":
                if (!isObject(raw.favorite)) break;
                return {
                    type: raw.type,
                    favorite: raw.favorite as unknown as SyncFavoriteV1,
                };
            case "favorite.delete":
                return {
                    type: raw.type,
                    favoriteUid: assertString(raw.favoriteUid, "favoriteUid"),
                };
            case "favorites.reorder":
                return {
                    type: raw.type,
                    favoriteUids: assertStringArray(raw.favoriteUids, "favoriteUids"),
                };
            case "settings.patch":
                if (isObject(raw.values)) {
                    return { type: raw.type, values: raw.values as Partial<AppSettings> };
                }
                break;
            case "nearcade.patch":
                if (isObject(raw.values)) {
                    return { type: raw.type, values: raw.values as Partial<NearcadeData> };
                }
                break;
            case "history.append":
                if (Array.isArray(raw.events) && raw.events.length) {
                    return {
                        type: raw.type,
                        generationId: assertString(raw.generationId, "generationId"),
                        events: raw.events as ScoreHistoryEventV1[],
                    };
                }
                break;
            case "history.reset":
                return {
                    type: raw.type,
                    generationId: assertString(raw.generationId, "generationId"),
                };
        }
        throw new Error(`同步修改 ${index + 1} 字段无效`);
    });
}
