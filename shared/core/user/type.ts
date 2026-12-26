// src/types/user.ts
import type {
    DivingFishAuth,
    DivingFishB50,
    DivingFishFullRecord,
} from "../integrations/diving-fish/type";
import type { LXNSAuth } from "../integrations/lxns/type";
import type { Chart, GameServer } from "../music/type";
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
import { DEFAULT_GAME_SERVER, GAME_SERVERS } from "../music/type";

export interface User {
    uid?: string;
    remark?: string | null;
    /** The server the account is on, fixed once the user is created; the CN server when absent. */
    server?: GameServer;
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

    /** The public maishift profile a user outside the CN server is updated from. */
    maishift?: { handle: string } | null;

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

export function getUserServer(user: User | null | undefined): GameServer {
    const server = user?.server;
    return server && GAME_SERVERS.includes(server) ? server : DEFAULT_GAME_SERVER;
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
        server?: GameServer;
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
        user.maishift?.handle ??
        (user.inGame.id ? user.inGame.id.toString() : fallback)
    );
}
