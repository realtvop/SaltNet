// In-Game Data
import { CollectionKind } from "../collection/type";

export enum Level {
    Basic,
    Advanced,
    Expert,
    Master,
    ReMaster,
}
export enum ComboStatus {
    None,
    FC,
    FCP,
    AP,
    APP,
}
export enum SyncStatus {
    None,
    Sync,
    FS,
    FSP,
    FDX,
    FDXP,
}

export interface SongInfo {
    musicId: number;
    level: Level;
    playCount: number;
    achievement: number;
    comboStatus: ComboStatus;
    syncStatus: SyncStatus;
    deluxscoreMax: number;
    scoreRank: number;
}
export interface UserMusic {
    UserMusicDetailList: SongInfo[];
    length: number;
}
export interface MusicAllResponse {
    userId: number;
    length: number;
    nextIndex: number;
    userMusicList: UserMusic[];
}

export interface UserItem {
    itemKind: CollectionKind;
    itemId: number;
    stock: 0 | 1;
    isValid: boolean;
}

export interface UserInfo {
    lastDataVersion: string;
    lastRomVersion: string;
    banState: number;
    iconId: number;
    totalAwake: number;
    dispRate: number; // rating 显示 这什么几把命名
    rivals?: string[];
    /** Equipped collection ids; absent from syncs that cannot read them. */
    nameplateId?: number;
    trophyId?: number;
    frameId?: number;
    partnerId?: number;
}

/** One entry of the favorite music list: its position in the list and the music id. */
export interface UserFavoriteMusic {
    orderId: number;
    id: number;
}

/** Favorite collection ids by collection kind (the same kinds as `items`). */
export type UserFavorites = Record<number, number[]>;

/** One area's run progress, as the game's GetUserMapApi returns it. `distance` is in meters. */
export interface UserMap {
    mapId: number;
    distance: number;
    isLock: boolean;
    isClear: boolean;
    isComplete: boolean;
    unlockFlag?: number;
}

export interface UserCharacter {
    characterId: number;
    point: number;
    useCount: number;
    level: number;
    nextAwake: number;
    nextAwakePercent: number;
    awakening: number;
}
