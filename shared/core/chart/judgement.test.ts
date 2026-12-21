import type { BreakJudgements, JudgementCounts, NormalJudgements, NoteTotals } from "./judgement";
import { describe, expect, it } from "vitest";
import {
    enumerateBreakJudgements,
    enumerateNormalJudgements,
    findNearestAchievement,
} from "./judgement";

type Play = NormalJudgements & { break: BreakJudgements };

const sum = (counts: object) => Object.values(counts).reduce((a: number, b: number) => a + b, 0);

/** Independent exact scoring with the game's score table. */
function score(totals: NoteTotals, play: Play) {
    const normal = (value: number, counts: JudgementCounts) =>
        value * (counts.perfect * 10 + counts.great * 8 + counts.good * 5);
    const b = play.break;
    const base =
        normal(50, play.tap) +
        normal(100, play.hold) +
        normal(150, play.slide) +
        normal(50, play.touch) +
        2500 * (b.criticalPerfect + b.perfect75 + b.perfect50) +
        2000 * b.great80 +
        1500 * b.great60 +
        1250 * b.great50 +
        1000 * b.good;
    const bonus =
        100 * b.criticalPerfect +
        75 * b.perfect75 +
        50 * b.perfect50 +
        40 * (b.great80 + b.great60 + b.great50) +
        30 * b.good;
    const full =
        500 * (totals.tap + totals.touch + 2 * totals.hold + 3 * totals.slide + 5 * totals.break);
    const breaks = BigInt(totals.break || 1);
    const top = BigInt(base) * 1_000_000n * breaks + BigInt(bonus) * 100n * BigInt(full);
    return Number(top / (BigInt(full) * breaks));
}

function take<T>(items: Generator<T>, count: number): T[] {
    const taken: T[] = [];
    while (taken.length < count) {
        const next = items.next();
        if (next.done) break;
        taken.push(next.value);
    }
    return taken;
}

function splits(count: number, parts: number): number[][] {
    if (parts === 1) return [[count]];
    return Array.from({ length: count + 1 }, (_, first) =>
        splits(count - first, parts - 1).map(rest => [first, ...rest])
    ).flat();
}

function key(play: Play) {
    return [play.tap, play.hold, play.slide, play.touch]
        .flatMap(c => [c.perfect, c.great, c.good, c.miss])
        .concat(
            play.break.criticalPerfect,
            play.break.perfect75,
            play.break.perfect50,
            play.break.great80,
            play.break.great60,
            play.break.great50,
            play.break.good,
            play.break.miss
        )
        .join();
}

/** Every play of a tiny chart, by achievement. */
function allPlays(totals: NoteTotals): Map<number, string[]> {
    const normal = (count: number) =>
        splits(count, 4).map(([perfect, great, good, miss]) => ({ perfect, great, good, miss }));
    const breakSplits = splits(totals.break, 8).map(counts => ({
        criticalPerfect: counts[0],
        perfect75: counts[1],
        perfect50: counts[2],
        great80: counts[3],
        great60: counts[4],
        great50: counts[5],
        good: counts[6],
        miss: counts[7],
    }));
    const plays = new Map<number, string[]>();
    for (const tap of normal(totals.tap)) {
        for (const hold of normal(totals.hold)) {
            for (const slide of normal(totals.slide)) {
                for (const touch of normal(totals.touch)) {
                    for (const breaks of breakSplits) {
                        const play = { tap, hold, slide, touch, break: breaks };
                        const achievement = score(totals, play);
                        plays.set(achievement, [...(plays.get(achievement) ?? []), key(play)]);
                    }
                }
            }
        }
    }
    return plays;
}

const tinyCharts: NoteTotals[] = [
    { tap: 1, hold: 0, slide: 0, touch: 0, break: 0 },
    { tap: 2, hold: 1, slide: 1, touch: 1, break: 0 },
    { tap: 0, hold: 2, slide: 2, touch: 0, break: 1 },
    { tap: 2, hold: 1, slide: 1, touch: 0, break: 2 },
    { tap: 0, hold: 0, slide: 0, touch: 0, break: 4 },
];
const chart: NoteTotals = { tap: 512, hold: 71, slide: 93, touch: 48, break: 37 };

describe("findNearestAchievement", () => {
    it.each(tinyCharts)("matches a full enumeration of %o", totals => {
        const scores = [...allPlays(totals).keys()];
        for (let target = 0; target <= 1_010_000; target += 7_919) {
            const distance = Math.min(...scores.map(value => Math.abs(value - target)));
            const nearest = findNearestAchievement(totals, target)!;
            expect(scores).toContain(nearest);
            expect(Math.abs(nearest - target)).toBe(distance);
        }
        for (const target of scores.slice(0, 200)) {
            expect(findNearestAchievement(totals, target)).toBe(target);
        }
    });

    it("returns the closest score when the target does not exist", () => {
        expect(findNearestAchievement(chart, 1_009_999)).toBe(1_010_000);
        expect(findNearestAchievement({ ...chart, break: 0 }, 1_005_000)).toBe(1_000_000);
    });

    it("rejects charts without notes and targets out of range", () => {
        const empty = { tap: 0, hold: 0, slide: 0, touch: 0, break: 0 };
        expect(findNearestAchievement(empty, 1_000_000)).toBeNull();
        expect(findNearestAchievement(chart, 1_010_001)).toBeNull();
        expect(findNearestAchievement(chart, -1)).toBeNull();
        expect(findNearestAchievement(chart, Number.NaN)).toBeNull();
    });
});

describe("enumerating judgements", () => {
    it.each(tinyCharts)("lists every play of %o exactly once", totals => {
        for (const [achievement, expected] of [...allPlays(totals)].slice(0, 300)) {
            const found: string[] = [];
            for (const { counts, normalLoss } of enumerateBreakJudgements(totals, achievement)) {
                const { total, items } = enumerateNormalJudgements(totals, normalLoss);
                const normals = [...items];
                expect(normals.length).toBe(total);
                found.push(...normals.map(normal => key({ ...normal, break: counts })));
            }
            expect(found.sort()).toEqual(expected.sort());
        }
    });

    it.each([1_010_000, 1_005_000, 1_000_000, 970_000, 800_000, 500_000, 0])(
        "gives distinct plays of %i in batches on a regular chart",
        achievement => {
            const combinations = take(enumerateBreakJudgements(chart, achievement), 40);
            expect(combinations.length).toBeGreaterThan(0);
            const keys = combinations.flatMap(({ counts, normalLoss }) =>
                take(enumerateNormalJudgements(chart, normalLoss).items, 5).map(normal => {
                    const play = { ...normal, break: counts };
                    for (const note of ["tap", "hold", "slide", "touch", "break"] as const) {
                        expect(sum(play[note])).toBe(chart[note]);
                        expect(Math.min(...Object.values(play[note]))).toBeGreaterThanOrEqual(0);
                    }
                    expect(score(chart, play)).toBe(achievement);
                    return key(play);
                })
            );
            expect(new Set(keys).size).toBe(keys.length);
        }
    );

    it("puts a natural play before an extreme one with the same score", () => {
        // 18 Perfects at 50% also give 100.5%, but so do a few Break Greats.
        const totals = { tap: 690, hold: 62, slide: 107, touch: 133, break: 18 };
        const combinations = [...enumerateBreakJudgements(totals, 1_005_000)];
        expect(combinations[0].counts.criticalPerfect).toBeGreaterThan(0);
        expect(combinations.some(({ counts }) => counts.perfect50 === 18)).toBe(true);
    });

    it("lists nothing for a score that does not exist", () => {
        expect([...enumerateBreakJudgements(chart, 1_009_999)]).toEqual([]);
    });
});
