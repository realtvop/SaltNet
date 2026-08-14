import type { AppSettings } from "@/components/app/appSettings";
import type { FavoriteList, User } from "@/components/data/user/type";
import type { ScoreHistoryEventV1 } from "@/components/data/user/scoreHistory";
import type { NearcadeData } from "@/components/integrations/nearcade/type";

export type SyncUserV1 = User & { uid: string };
export type SyncFavoriteV1 = FavoriteList & { uid: string };

export interface SaltNetSyncSnapshotV1 {
    schemaVersion: 1;
    historyGeneration: string;
    users: SyncUserV1[];
    scoreHistory: ScoreHistoryEventV1[];
    favorites: SyncFavoriteV1[];
    appSettings: AppSettings;
    nearcadeData: NearcadeData;
}

export interface LocalSyncDataV1 {
    users: User[];
    favorites: FavoriteList[];
    appSettings: AppSettings;
    nearcadeData: NearcadeData;
}
