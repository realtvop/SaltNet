import type { AppSettings } from "@/components/app/appSettings";
import type { ScoreHistoryEventV1 } from "@/components/data/user/scoreHistory";
import type { NearcadeData } from "@/components/integrations/nearcade/type";
import type { SaltNetSyncSnapshotV1, SyncFavoriteV1, SyncUserV1 } from "./type";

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
