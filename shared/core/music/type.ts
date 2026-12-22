import type { ChartStats } from "../integrations/diving-fish/type";
import type {
    ChartType,
    ComboStatus,
    MusicGenre,
    MusicOrigin,
    RankRate,
    SyncStatus,
} from "../mai/types";

/** The servers whose chart data the app can show. */
export const GAME_SERVERS = ["cn", "intl", "jp"] as const;
export type GameServer = (typeof GAME_SERVERS)[number];
export const DEFAULT_GAME_SERVER: GameServer = "cn";

export type ServerVersions = Partial<Record<GameServer, string>>;

/** What one server says about a chart; none of it can be assumed to match another server. */
export interface ChartServerInfo {
    version: string;
    level: string;
    constant: number;
}

export interface Music {
    id: number;
    info: MusicInfo;

    charts: Chart[];
}
export interface MusicInfo {
    id: number;
    title: string;

    aliases?: string[];
    searchIndex?: string[];

    artist: string;
    genre: MusicGenre;
    bpm: number;
    from: MusicOrigin;
    isNew: boolean;
    type: ChartType;
}

export interface Chart {
    id: number;
    info: ChartInfo;

    score?: ChartScore;

    music: Music;
}

export interface ChartInfo {
    notes: [number, number, number, number, number?];
    charter: string;
    searchIndex?: string[];
    level: string; // 难度(..., 13+, 14, ...)
    grade: number; // 难度对应index(0/1/2/3/4/10, 对应绿黄红紫白宴)
    constant: number; // 定数(小数点后的一位, 0, 1, ..., 9)
    deluxeScoreMax: number;
    stat?: ChartStats;
    /** Every server that has this chart, the list's own server included. */
    servers?: Partial<Record<GameServer, ChartServerInfo>>;
}
export interface ChartScore {
    rankRate: RankRate;
    achievements: number | null; // 已小数化

    comboStatus: ComboStatus;
    syncStatus: SyncStatus;

    deluxeScore: number;

    deluxeRating: number; // 单曲rating

    playCount?: number; // 游玩次数
    isPlayCountEstimated?: boolean; // 游玩次数是否为预估
    lastChangedAt?: number; // SaltNet 观测到该成绩最后发生变动的时间

    index?: {
        all: ChartIndex;
        difficult: ChartIndex;
        queried?: ChartIndex;
    };
}
export interface ChartIndex {
    index: number; // 索引
    total: number; // 总数
}

export interface SavedMusicList {
    musicList: Record<number, Music>;
    chartList: Record<number, Chart>;
}

export interface MusicMetadataState {
    /** The versions in use, named as the server the list was built for names them. */
    cnVersions: {
        name: string;
        word: string;
    }[];
}

// 用户成绩类型
export interface UserChartScore {
    achievements: number | null;
    fc: string | null;
    fs: string | null;
    rate: string | null;
}

// 曲目缓存类型
export interface CachedMusicData {
    musicList: Record<number, Music>;
    chartList: Record<number, Chart>;
    metadata?: MusicMetadataState;
    metadataUpdatedAt?: number;
    /** The server the list was built for. */
    region: string;
    serverVersions?: ServerVersions;
    cachedAt: number;
    verBuildTime?: string;
    searchIndexVersion?: number;
}
