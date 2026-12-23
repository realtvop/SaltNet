// src/types/user.ts
import type {
    DivingFishAuth,
    DivingFishB50,
    DivingFishFullRecord,
} from "../integrations/diving-fish/type";
import type { LXNSAuth } from "../integrations/lxns/type";
import type { Chart } from "../music/type";
import type {
    Level,
    UserCharacter,
    UserFavoriteMusic,
    UserFavorites,
    UserInfo,
    UserItem,
    UserMap,
} from "./inGame";
import { getSaltNetMusicIdForChartType } from "../music/saltmeta";

export interface User {
    uid?: string;
    remark?: string | null;
    divingFish: {
        name: string | null;
        importToken?: string | null;
        /** Account authorization through Diving Fish OAuth; never exported in a backup. */
        auth?: DivingFishAuth | null;
    };
    lxns?: {
        auth: LXNSAuth | null;
        name: string | null;
        id: number | null;
    };
    inGame: {
        name?: string | null;
        id: number | null;
        enabled?: boolean;
        useFastUpdate?: boolean;
    };

    settings: {
        manuallyUpdate: boolean;
    };
    data: {
        updateTime: number | null;
        name: string | null;
        rating: number | null;
        ratingHistory?: RatingHistoryEntry[];
        b50?: DivingFishB50;
        detailed?: DetailedData;
        items?: UserItem[][];
        characters?: UserCharacter[];
        maps?: UserMap[];
        favorites?: UserFavorites;
        favoriteMusics?: UserFavoriteMusic[];
        info?: UserInfo;
    };
}

export interface RatingHistoryEntry {
    time: number;
    rating: number;
}
export interface ChartsSortCached {
    identifier: {
        name: string;
        updateTime: number;
        verBuildTime: number;
    };
    charts: Chart[];
}

// favorite charts
export interface FavoriteList {
    uid?: string;
    name: string;
    charts: FavoriteChart[];
}
export interface FavoriteChart {
    i: number; // id
    d: Level;
}

export type DetailedData = Record<string, DivingFishFullRecord>;

export function convertDetailed(data: DivingFishFullRecord[]): DetailedData {
    const result: DetailedData = {};

    for (const item of data) {
        const musicId = getSaltNetMusicIdForChartType(item.song_id, item.type);
        result[`${musicId}-${item.level_index}`] = item;
    }

    return result;
}

export function getUserDisplayName(user: User, fallback: string = "wmc"): string {
    if (!user) return fallback;

    return (
        user.remark ??
        user.data.name ??
        user.inGame.name ??
        user.divingFish.name ??
        (user.inGame.id ? user.inGame.id.toString() : fallback)
    );
}
