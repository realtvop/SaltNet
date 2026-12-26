import type { DivingFishFullRecord } from "../integrations/diving-fish/type";
import type { Chart } from "../music/type";
import type { DetailedData } from "../user/type";
import type { SyncUpdate } from "./type";
import { isUtageGrade } from "../chart/difficulty";
import { rateRecord } from "../chart/scoreLookup";
import { getCatalogMusicId, isUtageMusicId } from "../music/saltmeta";
import { createMusicChartMap, selectB50Charts, sumChartRatings } from "../query/b50";

const OLD_CHARTS = 35;
const NEW_CHARTS = 15;

/** The lowest rating a chart must beat to enter a section. */
function sectionFloor(section: readonly Chart[], size: number): number {
    return section.length < size ? 0 : (section.at(-1)?.score?.deluxeRating ?? 0);
}

/**
 * Works out the ratings, the B50 and the total of a sync from its full records and the chart data
 * in use, instead of taking what the source answered. A source can rate a record before its combo
 * status is known (a fast update gets it from LXNS or Diving Fish afterwards), or by other
 * constants.
 *
 * The update comes back unchanged when it has no full records, or when the catalog lacks a chart
 * whose record could be in the B50: the total would then come out too low.
 */
export function rerateSyncUpdate(update: SyncUpdate, charts: Chart[]): SyncUpdate {
    const entries = Object.entries(update.detailed ?? {});
    if (!entries.length || !charts.length) return update;

    const chartMap = createMusicChartMap(charts);
    const detailed: DetailedData = {};
    const recordByChart = new Map<string, DivingFishFullRecord>();
    let highestMissing = 0;
    for (const [key, record] of entries) {
        const chartKey = `${getCatalogMusicId(record.song_id, record.type)}-${record.level_index}`;
        const chart = chartMap.get(chartKey);
        // Banquet charts have no rating and are never in the B50.
        const isUtage = isUtageMusicId(record.song_id) || isUtageGrade(record.level_index);
        if (!chart && !isUtage) highestMissing = Math.max(highestMissing, record.ra || 0);
        const rated =
            chart && !isUtage ? { ...record, ra: rateRecord(record, chart.info.constant) } : record;
        detailed[key] = rated;
        recordByChart.set(chartKey, rated);
    }

    const { old, newer } = selectB50Charts({ ...update, detailed }, chartMap, {
        fitDiff: false,
        nb50: false,
        comboFilter: null,
        pc50: false,
    });
    const floor = Math.min(sectionFloor(old, OLD_CHARTS), sectionFloor(newer, NEW_CHARTS));
    if (highestMissing > floor) return update;

    const toRecords = (section: Chart[]) =>
        section.map(chart => recordByChart.get(`${chart.music.id}-${chart.info.grade}`)!);
    return {
        ...update,
        rating: sumChartRatings(old) + sumChartRatings(newer),
        b50: { sd: toRecords(old), dx: toRecords(newer) },
        detailed,
    };
}
