import { describe, expect, it } from "vitest";
import { getChartConstantLabel } from "./difficulty";

describe("getChartConstantLabel", () => {
    it("shows the constant with one decimal", () => {
        expect(getChartConstantLabel({ grade: 3, level: "14", constant: 14 })).toBe("14.0");
        expect(getChartConstantLabel({ grade: 3, level: "14", constant: 14 }, 13.96)).toBe("14.0");
    });

    it.each([0, 12.7])("shows the level of a banquet chart, whatever its constant (%d)", value => {
        const info = { grade: 10, level: "12+?", constant: value };
        expect(getChartConstantLabel(info)).toBe("12+?");
        expect(getChartConstantLabel(info, 13.2)).toBe("12+?");
    });
});
