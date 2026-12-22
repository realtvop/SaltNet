import type { DivingFishFullRecord } from "../integrations/diving-fish/type";
import type { Chart, ChartScore } from "../music/type";
import type { DetailedData } from "../user/type";
import { getSaltNetMusicIdForChartType } from "../music/saltmeta";
import { isUtageGrade } from "./difficulty";
import { ScoreCoefficient } from "./rating/ScoreCoefficient";

function isSameConstant(a: number, b: number): boolean {
    return Math.abs(a - b) < 0.05;
}

function getRecordMusicId(record: DivingFishFullRecord): number {
    return getSaltNetMusicIdForChartType(record.song_id, record.type);
}

export type DetailedScoreLookup = {
    findScoreForChart: (chart: Chart | null | undefined) => DivingFishFullRecord | undefined;
};

export function createDetailedScoreLookup(
    detailed: DetailedData | undefined
): DetailedScoreLookup | null {
    if (!detailed) return null;

    const records = Object.values(detailed);
    const exactRecords = new Map<string, DivingFishFullRecord>();
    const recordsByMusicId = new Map<number, DivingFishFullRecord[]>();

    for (const record of records) {
        const musicId = getRecordMusicId(record);
        const key = `${musicId}-${record.level_index}`;
        if (!exactRecords.has(key)) exactRecords.set(key, record);

        const siblings = recordsByMusicId.get(musicId);
        if (siblings) siblings.push(record);
        else recordsByMusicId.set(musicId, [record]);
    }

    function findScoreForChart(chart: Chart | null | undefined): DivingFishFullRecord | undefined {
        if (!chart) return undefined;

        const exact = exactRecords.get(`${chart.music.id}-${chart.info.grade}`);
        if (exact) return exact;

        if (!isUtageGrade(chart.info.grade)) return undefined;

        const candidates = (recordsByMusicId.get(chart.music.id) ?? []).filter(
            record => record.type === "DX"
        );
        if (candidates.length === 0) return undefined;

        const sameLevel = candidates.filter(record => record.level === chart.info.level);
        const levelMatched = sameLevel.length > 0 ? sameLevel : candidates;

        const sameConstant = levelMatched.filter(record =>
            isSameConstant(record.ds, chart.info.constant)
        );
        const narrowed = sameConstant.length > 0 ? sameConstant : levelMatched;

        const utageCharts = chart.music.charts.filter(sibling => isUtageGrade(sibling.info.grade));
        const siblingIndex = utageCharts.findIndex(sibling => sibling.id === chart.id);
        if (siblingIndex === -1) return narrowed[0];

        const orderedCandidates = [...narrowed].sort(
            (a, b) => a.level_index - b.level_index || a.ds - b.ds
        );

        return orderedCandidates[siblingIndex] ?? orderedCandidates[0];
    }

    return { findScoreForChart };
}

export function findDetailedScoreForChart(
    detailed: DetailedData | undefined,
    chart: Chart | null | undefined
): DivingFishFullRecord | undefined {
    return createDetailedScoreLookup(detailed)?.findScoreForChart(chart);
}

/**
 * The record's rating by the constant of the chart data in use. The stored `ra` was worked out with
 * the constants of the moment and server it was synced from, so it only stands in for a chart
 * without a constant.
 */
export function rateRecord(
    record: Pick<DivingFishFullRecord, "achievements" | "fc" | "ra">,
    constant: number | undefined
): number {
    if (!constant || typeof record.achievements !== "number") return record.ra;
    return new ScoreCoefficient(record.achievements).ra(constant, record.fc);
}

/** `chart` is the chart the record is shown on; its constant decides the rating. */
export function toChartScore(
    record: DivingFishFullRecord | undefined,
    chart?: Chart
): ChartScore | undefined {
    if (
        !record ||
        typeof record.achievements !== "number" ||
        record.fc === undefined ||
        record.fs === undefined ||
        record.rate === undefined
    ) {
        return undefined;
    }

    return {
        achievements: record.achievements,
        comboStatus: record.fc,
        syncStatus: record.fs,
        rankRate: record.rate,
        deluxeRating:
            chart && !isUtageGrade(chart.info.grade)
                ? rateRecord(record, chart.info.constant)
                : record.ra,
        deluxeScore: record.dxScore,
        playCount: record.play_count,
        lastChangedAt: record.lastChangedAt,
    };
}
