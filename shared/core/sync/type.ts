import type {
    DivingFishB50,
    DivingFishFullRecord,
    DivingFishRecordsResponse,
    DivingFishResponse,
} from "../integrations/diving-fish/type";
import type { SaltAPIEndpoints } from "../integrations/saltnet/client";
import type {
    UserCharacter,
    UserFavoriteMusic,
    UserFavorites,
    UserInfo,
    UserItem,
    UserMap,
    UserMusic,
} from "../user/inGame";
import type { ScoreHistorySource } from "../user/scoreHistory/type";
import type { DetailedData, User } from "../user/type";

export interface UpdateUserResponse {
    userId: number;
    userName: string;
    iconId: number;
    rating: number;
    userMusicList: UserMusic[];
    divingFishData: DivingFishFullRecord[];
    b50: DivingFishB50;
    isLogin: boolean;
    items: UserItem[][];
    characters: UserCharacter[];
    /** Absent from backends that do not read areas yet, and null when reading them failed. */
    maps?: UserMap[] | null;
    /** Favorite collection ids by kind; absent or null when the sync could not read them. */
    favorites?: UserFavorites | null;
    favoriteMusics?: UserFavoriteMusic[] | null;
    info: UserInfo;
}

export interface LXNSScoreData {
    name: string;
    rating: number;
    scores: DetailedData;
    b50: DivingFishB50;
    updateTime: number;
}

export interface SyncClients {
    fetchDivingFishPlayer: (name: string) => Promise<DivingFishResponse>;
    fetchDivingFishRecords: (importToken: string) => Promise<DivingFishRecordsResponse>;
    /**
     * Fetches records with a Diving Fish OAuth access token. The caller refreshes the token before
     * a sync starts: a sync never refreshes it, so it cannot replay a rotated refresh token.
     */
    fetchDivingFishRecordsWithAccessToken?: (
        accessToken: string
    ) => Promise<DivingFishRecordsResponse>;
    calculateB50FromRecords: (records: DivingFishFullRecord[]) => Promise<DivingFishB50>;
    fetchLXNSScore: (user: User) => Promise<LXNSScoreData>;
    postGameAPIJSON: <T>(endpoint: SaltAPIEndpoints, body: object) => Promise<T>;
}

export interface SyncOptions {
    clients: SyncClients;
    report?: (message: string, errorMsg?: string) => void;
    /** Receives the caught error itself, with its stack, before `report` gets the message. */
    onError?: (error: unknown) => void;
    uploadToDivingFish?: (records: DivingFishFullRecord[], importToken: string) => unknown;
    uploadToLXNS?: (records: DivingFishFullRecord[], user: User) => unknown;
    now?: () => number;
}

export type SyncSourceKind =
    | "inGame"
    | "lxns"
    | "divingFishOAuth"
    | "divingFishImportToken"
    | "divingFishName";

export interface SyncUpdate {
    rating: number;
    name: string;
    b50: DivingFishB50;
    updateTime: number;
    scoreHistorySource: ScoreHistorySource;
    detailed?: DetailedData;
    userId?: number | null;
    items?: UserItem[][];
    characters?: UserCharacter[];
    maps?: UserMap[];
    favorites?: UserFavorites;
    favoriteMusics?: UserFavoriteMusic[];
    info?: UserInfo;
    lxns?: User["lxns"];
    /** The prober username a Diving Fish OAuth sync saw; applied to the stored authorization. */
    divingFishUsername?: string;
}
