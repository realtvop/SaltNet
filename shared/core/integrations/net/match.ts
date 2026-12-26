import type { Chart, SavedMusicList } from "../../music/type";
import type { SyncUpdate } from "../../sync/type";
import type { ScoreHistorySource } from "../../user/scoreHistory/type";
import type { DetailedData } from "../../user/type";
import type { DivingFishFullRecord } from "../diving-fish/type";
import type { NetRecord, NetScores } from "./type";
import { rateRecord } from "../../chart/scoreLookup";
import { getRankRateByAchievement, MusicGenre } from "../../mai/types";
import { migrateB50, migrateRecordList } from "../../user/migrateData";
import { convertDetailed } from "../../user/type";
import { toHalfWidth } from "../../util/toHalfWidth";

const LEVEL_LABELS = ["Basic", "Advanced", "Expert", "Master", "Re:Master"];

// Only told apart where two songs share a title, so just the genres of such songs matter; the
// others are listed for the next pair. The two websites name some genres differently.
const GENRES: Record<string, MusicGenre> = {
    "POPS＆ANIME": MusicGenre["流行&动漫"],
    "POPS＆アニメ": MusicGenre["流行&动漫"],
    "niconico＆VOCALOID™": MusicGenre["niconico & VOCALOID"],
    "niconico＆ボーカロイド": MusicGenre["niconico & VOCALOID"],
    東方Project: MusicGenre["东方Project"],
    "GAME＆VARIETY": MusicGenre["其他游戏"],
    "ゲーム＆バラエティ": MusicGenre["其他游戏"],
    maimai: MusicGenre["舞萌"],
    "オンゲキ＆CHUNITHM": MusicGenre["音击&中二节奏"],
};

export interface NetMatchResult {
    records: DivingFishFullRecord[];
    b50: { sd: DivingFishFullRecord[]; dx: DivingFishFullRecord[] };
    /** The B50 total by the chart data in use. */
    rating: number;
    unmatched: NetRecord[];
}

function chartKey(title: string, type: string, difficulty: number): string {
    return `${type}-${difficulty}-${title}`;
}

function toRecord(record: NetRecord, chart: Chart): DivingFishFullRecord {
    const base: DivingFishFullRecord = {
        achievements: record.achievements,
        ds: chart.info.constant,
        dxScore: record.dxScore,
        fc: record.fc,
        fs: record.fs,
        level: chart.info.level,
        level_index: record.difficulty,
        level_label: LEVEL_LABELS[record.difficulty]!,
        ra: 0,
        rate: getRankRateByAchievement(record.achievements),
        song_id: chart.music.id,
        title: record.title,
        type: record.type,
    };
    return { ...base, ra: rateRecord(base, chart.info.constant) };
}

function isSameSong(record: NetRecord, chart: Chart): boolean {
    return record.genre === null
        ? chart.info.deluxeScoreMax === record.dxScoreMax
        : chart.music.info.genre === GENRES[record.genre];
}

/** Finds the chart of every score. The website shows no song ids, only titles. */
export function matchNetScores(
    scores: Pick<NetScores, "records">,
    music: SavedMusicList
): NetMatchResult {
    const charts = new Map<string, Chart[]>();
    for (const chart of Object.values(music.chartList)) {
        const { title, type } = chart.music.info;
        const key = chartKey(title, type, chart.info.grade);
        const same = charts.get(key);
        if (same) same.push(chart);
        else charts.set(key, [chart]);
    }

    const unmatched: NetRecord[] = [];
    const old: DivingFishFullRecord[] = [];
    const newer: DivingFishFullRecord[] = [];
    for (const record of scores.records) {
        let found = charts.get(chartKey(record.title, record.type, record.difficulty)) ?? [];
        if (found.length > 1) {
            found = found.filter(chart => isSameSong(record, chart));
        }
        if (found.length !== 1) unmatched.push(record);
        else (found[0]!.music.info.isNew ? newer : old).push(toRecord(record, found[0]!));
    }

    const best = (records: DivingFishFullRecord[], count: number) =>
        [...records].sort((a, b) => b.ra - a.ra || b.achievements - a.achievements).slice(0, count);
    const b50 = { sd: best(old, 35), dx: best(newer, 15) };
    return {
        records: [...old, ...newer],
        b50,
        rating: [...b50.sd, ...b50.dx].reduce((sum, record) => sum + record.ra, 0),
        unmatched,
    };
}

export function createNetSyncUpdate(
    scores: NetScores,
    matched: NetMatchResult,
    existing: DetailedData | undefined,
    source: ScoreHistorySource = "net"
): SyncUpdate {
    const { collectedAt } = scores;
    return {
        // Without some of the scores the total could be too low, so the source's own stands.
        rating: matched.unmatched.length ? scores.player.rating : matched.rating,
        name: toHalfWidth(scores.player.name),
        b50: migrateB50(existing, matched.b50, collectedAt),
        detailed: convertDetailed(migrateRecordList(existing, matched.records, collectedAt)),
        updateTime: collectedAt,
        scoreHistorySource: source,
    };
}
