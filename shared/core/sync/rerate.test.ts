import type { DivingFishFullRecord } from "../integrations/diving-fish/type";
import type { Chart } from "../music/type";
import type { SyncUpdate } from "./type";
import { describe, expect, it } from "vitest";
import { ComboStatus, RankRate, SyncStatus } from "../mai/types";
import { convertDetailed } from "../user/type";
import { rerateSyncUpdate } from "./rerate";

function chart(id: number, isNew = false, constant = 13, grade = 3): Chart {
    return {
        id,
        info: { grade, constant, level: "13" },
        music: { id, info: { id, title: `Song ${id}`, type: "SD", isNew } },
    } as unknown as Chart;
}

function record(songId: number, overrides: Partial<DivingFishFullRecord> = {}) {
    return {
        achievements: 100.5,
        ds: 13,
        dxScore: 2000,
        fc: ComboStatus.None,
        fs: SyncStatus.None,
        level: "13",
        level_index: 3,
        level_label: "Master",
        ra: 1,
        rate: RankRate.sssp,
        song_id: songId,
        title: `Song ${songId}`,
        type: "SD",
        ...overrides,
    } as DivingFishFullRecord;
}

function update(records: DivingFishFullRecord[]): SyncUpdate {
    return {
        rating: 15000,
        name: "Test",
        b50: { sd: [], dx: [] },
        detailed: convertDetailed(records),
        updateTime: 1,
        scoreHistorySource: "inGame",
    };
}

const range = (from: number, count: number) => Array.from({ length: count }, (_, i) => from + i);

describe("rerateSyncUpdate", () => {
    it("rates by the catalog's constants and adds the AP bonus", () => {
        const result = rerateSyncUpdate(
            update([record(1), record(2, { fc: ComboStatus.AllPerfect })]),
            [chart(1), chart(2, true)]
        );
        // 13.0 at 100.5% is 292.
        expect(result.rating).toBe(292 + 293);
        expect(result.b50.sd).toMatchObject([{ song_id: 1, ra: 292 }]);
        expect(result.b50.dx).toMatchObject([{ song_id: 2, ra: 293 }]);
        expect(Object.values(result.detailed!).map(item => item.ra)).toEqual([292, 293]);
    });

    it("counts the best 35 old and 15 new charts of all the scores", () => {
        const old = range(1, 40);
        const newer = range(101, 20);
        const result = rerateSyncUpdate(update([...old, ...newer].map(id => record(id))), [
            ...old.map(id => chart(id, false, id <= 35 ? 13 : 10)),
            ...newer.map(id => chart(id, true, id <= 115 ? 13 : 10)),
        ]);
        expect(result.b50.sd.map(item => item.song_id).sort((a, b) => a - b)).toEqual(range(1, 35));
        expect(result.b50.dx.map(item => item.song_id).sort((a, b) => a - b)).toEqual(
            range(101, 15)
        );
        expect(result.rating).toBe(50 * 292);
    });

    it("finds DX songs stored without the id offset and leaves banquet scores out", () => {
        const banquet = record(100018, { type: "DX", level_index: 10, ra: 999 });
        const result = rerateSyncUpdate(update([record(5, { type: "DX" }), banquet]), [
            chart(10005),
        ]);
        expect(result.rating).toBe(292);
        expect(result.detailed!["100018-10"]).toEqual(banquet);
    });

    it("keeps the source's result when a missing chart could be in the B50", () => {
        const input = update([record(1), record(2, { ra: 290 })]);
        expect(rerateSyncUpdate(input, [chart(1)])).toBe(input);
    });

    it("ignores a missing chart that is below both sections", () => {
        const known = [...range(1, 35), ...range(101, 15)];
        const charts = known.map(id => chart(id, id > 100));
        const records = known.map(id => record(id));
        const low = update([...records, record(999, { ra: 200 })]);
        expect(rerateSyncUpdate(low, charts).rating).toBe(50 * 292);
        const high = update([...records, record(999, { ra: 300 })]);
        expect(rerateSyncUpdate(high, charts)).toBe(high);
    });

    it("leaves an update without full records or a catalog alone", () => {
        const publicB50 = { ...update([]), detailed: undefined };
        expect(rerateSyncUpdate(publicB50, [chart(1)])).toBe(publicB50);
        const empty = update([]);
        expect(rerateSyncUpdate(empty, [chart(1)])).toBe(empty);
        const full = update([record(1)]);
        expect(rerateSyncUpdate(full, [])).toBe(full);
    });
});
