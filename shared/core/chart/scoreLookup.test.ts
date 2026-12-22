import type { DivingFishFullRecord } from "../integrations/diving-fish/type";
import type { Chart } from "../music/type";
import { describe, expect, it } from "vitest";
import { ComboStatus } from "../mai/types";
import { rateRecord, toChartScore } from "./scoreLookup";

const record = {
    achievements: 100.5,
    fc: ComboStatus.AllPerfect,
    fs: "",
    rate: "sssp",
    ra: 1,
    dxScore: 0,
} as unknown as DivingFishFullRecord;

describe("rating a stored record", () => {
    it("uses the constant of the chart data in use", () => {
        expect(rateRecord(record, 13)).toBe(293);
        expect(rateRecord(record, 14)).toBe(316);
    });

    it("keeps the stored rating without a usable constant", () => {
        expect(rateRecord(record, 0)).toBe(1);
        expect(rateRecord(record, undefined)).toBe(1);
    });

    it("rates a chart score only when the chart is given, and never a banquet chart", () => {
        const chart = (grade: number) => ({ info: { grade, constant: 13 } }) as Chart;
        expect(toChartScore(record)?.deluxeRating).toBe(1);
        expect(toChartScore(record, chart(3))?.deluxeRating).toBe(293);
        expect(toChartScore(record, chart(10))?.deluxeRating).toBe(1);
    });
});
