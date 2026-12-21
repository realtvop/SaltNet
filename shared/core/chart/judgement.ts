/** Number of notes of each kind in a chart. */
export interface NoteTotals {
    tap: number;
    hold: number;
    slide: number;
    touch: number;
    break: number;
}

/** Critical Perfect and Perfect give the same achievement here, so both count as `perfect`. */
export interface JudgementCounts {
    perfect: number;
    great: number;
    good: number;
    miss: number;
}

export interface NormalJudgements {
    /** Tap and Touch together: they are worth the same, so a score cannot tell them apart. */
    tap: JudgementCounts;
    hold: JudgementCounts;
    slide: JudgementCounts;
}

export interface BreakJudgements {
    criticalPerfect: number;
    /** Perfect with 75% / 50% of the bonus. */
    perfect75: number;
    perfect50: number;
    /** Great with 80% / 60% / 50% of the base score. */
    great80: number;
    great60: number;
    great50: number;
    good: number;
    miss: number;
}

export interface BreakCombination {
    counts: BreakJudgements;
    /** What the other notes have to lose; pass it to `enumerateNormalJudgements`. */
    normalLoss: number;
}

export interface NormalCombinations {
    /** How many combinations there are; only approximate above 2^53. */
    total: number;
    items: Generator<NormalJudgements>;
}

/*
 * Everything is counted as integer loss from a perfect play:
 * - base loss: a tenth of a Tap, so a Tap loses 2 / 5 / 10 for Great / Good / Miss, a Hold twice and
 *   a Slide three times that; the whole chart is worth 10 * weight.
 * - bonus loss: a twentieth of one Break's bonus, so the whole bonus is worth 20 * breaks.
 * Achievements are integers in units of 0.0001%, truncated like the game does.
 */
const ALL_PERFECT = 1_000_000;
const BONUS = 10_000;

/** [relative likelihood, base loss, bonus loss]; only decides which combinations come first. */
type Tier = readonly [prior: number, base: number, bonus: number];
const NORMAL_TIERS: Tier[] = [
    [1, 0, 0],
    [0.08, 2, 0],
    [0.015, 5, 0],
    [0.02, 10, 0],
];
const BREAK_TIERS: Tier[] = [
    [1, 0, 0],
    [0.5, 0, 5],
    [0.25, 0, 10],
    [0.05, 10, 12],
    [0.02, 20, 12],
    [0.01, 25, 12],
    [0.005, 30, 14],
    [0.01, 50, 20],
];

/** Break combinations are ranked in chunks of about this many groups. */
const CHUNK_SIZE = 5000;
/** How many groups the first pass over a chunk takes a combination from; doubles every pass. */
const FIRST_PASS = 20;

interface Context {
    totals: NoteTotals;
    /** Tap and Touch are worth the same. */
    taps: number;
    weight: number;
    /** Divisor of the bonus loss; 1 when there is no Break. */
    breaks: number;
    max: number;
    /** Largest base loss of the notes that are not Breaks. */
    normalMax: number;
    reachable: Map<number, boolean>;
}

function createContext(totals: NoteTotals): Context | null {
    const taps = totals.tap + totals.touch;
    const normalWeight = taps + 2 * totals.hold + 3 * totals.slide;
    const weight = normalWeight + 5 * totals.break;
    const counts = Object.values(totals);
    if (weight <= 0 || counts.some(count => !Number.isInteger(count) || count < 0)) return null;
    return {
        totals,
        taps,
        weight,
        breaks: totals.break || 1,
        max: ALL_PERFECT + (totals.break ? BONUS : 0),
        normalMax: 10 * normalWeight,
        reachable: new Map(),
    };
}

function achievementOf(ctx: Context, baseLoss: number, bonusLoss: number): number {
    const scale = ctx.weight * ctx.breaks;
    const loss = 100_000 * baseLoss * ctx.breaks + 500 * bonusLoss * ctx.weight;
    return Math.floor((ctx.max * scale - loss) / scale);
}

/** The largest base loss that still scores at least `target`; negative when there is none. */
function maxBaseLoss(ctx: Context, target: number, bonusLoss: number): number {
    const scale = ctx.weight * ctx.breaks;
    const loss = (ctx.max - target) * scale - 500 * bonusLoss * ctx.weight;
    return Math.floor(loss / (100_000 * ctx.breaks));
}

/** Whether 2 * great + 5 * good + 10 * miss can be `loss` with at most `count` notes. */
function canLose(loss: number, count: number): boolean {
    if (loss < 0) return false;
    // One Good at most, then as many Misses as possible, uses the fewest notes.
    const good = loss % 2;
    const rest = loss - 5 * good;
    if (rest < 0) return false;
    return good + Math.floor(rest / 10) + (rest % 10) / 2 <= count;
}

/** Whether the notes other than Breaks can lose exactly `loss`. */
function canNormalLose(ctx: Context, loss: number): boolean {
    if (loss < 0 || loss > ctx.normalMax) return false;
    const known = ctx.reachable.get(loss);
    if (known !== undefined) return known;

    const { hold, slide } = ctx.totals;
    const tapMax = 10 * ctx.taps;
    const holdMax = 10 * hold;
    let found = false;
    const slideFrom = Math.max(0, Math.ceil((loss - tapMax - 2 * holdMax) / 3));
    const slideTo = Math.min(10 * slide, Math.floor(loss / 3));
    for (let s = slideFrom; s <= slideTo && !found; s++) {
        if (!canLose(s, slide)) continue;
        const rest = loss - 3 * s;
        const holdFrom = Math.max(0, Math.ceil((rest - tapMax) / 2));
        const holdTo = Math.min(holdMax, Math.floor(rest / 2));
        for (let h = holdFrom; h <= holdTo && !found; h++) {
            found = canLose(h, hold) && canLose(rest - 2 * h, ctx.taps);
        }
    }
    ctx.reachable.set(loss, found);
    return found;
}

/** No play gets closer to the target than this, whether or not its judgements exist. */
function distanceBound(ctx: Context, target: number): number {
    let bound = Infinity;
    for (let bonusLoss = 0; bonusLoss <= 20 * ctx.totals.break; bonusLoss++) {
        const limit = Math.max(-1, maxBaseLoss(ctx, target, bonusLoss));
        for (const baseLoss of [limit, limit + 1]) {
            if (baseLoss < 0) continue;
            const distance = Math.abs(achievementOf(ctx, baseLoss, bonusLoss) - target);
            bound = Math.min(bound, distance);
        }
    }
    return bound;
}

/**
 * The achievement closest to the target that some play of the chart really gives; the target itself
 * when it exists. Null for a chart without notes or a target outside 0% to 101%.
 */
export function findNearestAchievement(totals: NoteTotals, target: number): number | null {
    const ctx = createContext(totals);
    if (!ctx || !Number.isInteger(target) || target < 0 || target > ALL_PERFECT + BONUS) {
        return null;
    }
    const total = totals.break;
    const bound = distanceBound(ctx, target);
    let best: number | null = null;
    let bestDistance = Infinity;

    // Greats lose 10, 20 or 25 each: 10 * great plus any multiple of 5 up to 15 * great, except 5.
    const exists = (greatAndNormalLoss: number, great: number) => {
        for (let extra = 0; extra <= 3 * great; extra++) {
            if (extra !== 1 && canNormalLose(ctx, greatAndNormalLoss - 5 * extra)) return true;
        }
        return false;
    };

    for (let miss = 0; miss <= total; miss++) {
        for (let good = 0; good <= total - miss; good++) {
            for (let great = 0; great <= total - miss - good; great++) {
                const perfects = total - miss - good - great;
                const minBase = 10 * great + 30 * good + 50 * miss;
                const maxBase = minBase + 15 * great + ctx.normalMax;
                const minBonus = 12 * great + 14 * good + 20 * miss;
                if (target - achievementOf(ctx, minBase, minBonus) >= bestDistance) break;
                const lowest = achievementOf(ctx, maxBase, minBonus + 10 * perfects);
                if (lowest - target >= bestDistance) continue;
                for (let steps = 0; steps <= 2 * perfects; steps++) {
                    const bonusLoss = minBonus + 5 * steps;
                    const limit = maxBaseLoss(ctx, target, bonusLoss);
                    // Walk away from the target in both directions until a play exists.
                    for (const direction of [-1, 1]) {
                        let base =
                            direction < 0 ? Math.min(limit, maxBase) : Math.max(limit + 1, minBase);
                        for (; base >= minBase && base <= maxBase; base += direction) {
                            const achievement = achievementOf(ctx, base, bonusLoss);
                            const distance = Math.abs(achievement - target);
                            if (distance >= bestDistance) break;
                            if (!exists(base - minBase, great)) continue;
                            best = achievement;
                            bestDistance = distance;
                            break;
                        }
                    }
                    if (bestDistance <= bound) return best;
                }
            }
        }
    }
    return best;
}

/** Tilts the likelihoods of `groups` (tiers and note count) until their expected loss is `target`. */
function tilt(ctx: Context, groups: [Tier[], number][], target: number): number[][] {
    const loss = ([, base, bonus]: Tier) =>
        (100_000 * base) / ctx.weight + (500 * bonus) / ctx.breaks;
    // The same tilt applies to every kind: compare losses relative to the note's own worth.
    const chancesAt = (strength: number) =>
        groups.map(([tiers]) => {
            const worst = loss(tiers[tiers.length - 1]);
            const weights = tiers.map(tier => tier[0] * Math.exp((-strength * loss(tier)) / worst));
            const sum = weights.reduce((a, b) => a + b, 0);
            return weights.map(weight => weight / sum);
        });
    let low = -60;
    let high = 60;
    for (let i = 0; i < 40; i++) {
        const strength = (low + high) / 2;
        const chances = chancesAt(strength);
        const expected = groups.reduce(
            (sum, [tiers, count], g) =>
                sum + count * tiers.reduce((acc, tier, t) => acc + chances[g][t] * loss(tier), 0),
            0
        );
        if (expected > target) low = strength;
        else high = strength;
    }
    return chancesAt(high);
}

/** Every integer from `min` to `max`, the closest to `center` first. */
function* outward(center: number, min: number, max: number): Generator<number> {
    if (min > max) return;
    const start = Math.min(max, Math.max(min, Math.round(center)));
    yield start;
    for (let offset = 1; start - offset >= min || start + offset <= max; offset++) {
        if (start - offset >= min) yield start - offset;
        if (start + offset <= max) yield start + offset;
    }
}

/** Break combinations that share these numbers differ only in how Perfects and Greats split. */
interface BreakGroup {
    great: number;
    good: number;
    miss: number;
    /** Bonus lost by Perfects: one per 75% Perfect, two per 50% Perfect. */
    steps: number;
    /** Base loss left for the Greats' own difference and for the other notes. */
    left: number;
    score: number;
}

function* splitGroup(
    ctx: Context,
    group: BreakGroup,
    chances: number[]
): Generator<BreakCombination> {
    const { great, good, miss, steps, left } = group;
    const perfects = ctx.totals.break - great - good - miss;
    const greatChance = chances[3] + chances[4] + chances[5] || 1;
    const share50 = chances[2] / (chances[1] + 2 * chances[2] || 1);
    for (const great50 of outward((great * chances[5]) / greatChance, 0, great)) {
        for (const great60 of outward((great * chances[4]) / greatChance, 0, great - great50)) {
            const normalLoss = left - 10 * great60 - 15 * great50;
            if (!canNormalLose(ctx, normalLoss)) continue;
            const min50 = Math.max(0, steps - perfects);
            for (const perfect50 of outward(steps * share50, min50, Math.floor(steps / 2))) {
                const perfect75 = steps - 2 * perfect50;
                yield {
                    counts: {
                        criticalPerfect: perfects - perfect75 - perfect50,
                        perfect75,
                        perfect50,
                        great80: great - great60 - great50,
                        great60,
                        great50,
                        good,
                        miss,
                    },
                    normalLoss,
                };
            }
        }
    }
}

/**
 * Every Break combination that some judgements of the other notes complete to exactly this
 * achievement, natural looking ones first. There can be millions, so take them in batches.
 */
export function* enumerateBreakJudgements(
    totals: NoteTotals,
    achievement: number
): Generator<BreakCombination> {
    const ctx = createContext(totals);
    if (!ctx) return;
    const total = totals.break;
    // For one bonus loss at most one base loss fits, unless the chart weighs over 100000 Taps.
    const exact: [bonusLoss: number, baseLoss: number][] = [];
    for (let bonusLoss = 0; bonusLoss <= 20 * total; bonusLoss++) {
        for (let base = maxBaseLoss(ctx, achievement, bonusLoss); base >= 0; base--) {
            if (achievementOf(ctx, base, bonusLoss) !== achievement) break;
            exact.push([bonusLoss, base]);
        }
    }
    if (!exact.length) return;

    const [normalChances, chances] = tilt(
        ctx,
        [
            [NORMAL_TIERS, ctx.normalMax / 10],
            [BREAK_TIERS, total],
        ],
        ctx.max - achievement
    );
    const logFactorials = [0];
    for (let i = 1; i <= total; i++) logFactorials.push(logFactorials[i - 1] + Math.log(i));
    const log = (chance: number) => Math.log(Math.max(chance, 1e-300));
    const term = (count: number, chanceLog: number) => count * chanceLog - logFactorials[count];
    const perfectLog = log(chances[0] + chances[1] + chances[2]);
    const greatLog = log(chances[3] + chances[4] + chances[5]);
    const goodLog = log(chances[6]);
    const missLog = log(chances[7]);
    const perfectChance = chances[0] + chances[1] + chances[2] || 1;
    const stepMean = (chances[1] + 2 * chances[2]) / perfectChance;
    const stepVariance = (chances[1] + 4 * chances[2]) / perfectChance - stepMean ** 2;
    const moment = (power: number) =>
        NORMAL_TIERS.reduce((sum, tier, i) => sum + normalChances[i] * tier[1] ** power, 0);
    const normalMean = (moment(1) * ctx.normalMax) / 10;
    const normalVariance =
        (moment(2) - moment(1) ** 2) * (ctx.taps + 4 * totals.hold + 9 * totals.slide) + 1;

    const collect = (below: number, groups: BreakGroup[]) => {
        for (let miss = 0; miss <= below; miss++) {
            for (let good = 0; good <= below - miss; good++) {
                const great = below - miss - good;
                const perfects = total - below;
                const minBonus = 12 * great + 14 * good + 20 * miss;
                const minBase = 10 * great + 30 * good + 50 * miss;
                const counts =
                    term(perfects, perfectLog) +
                    term(great, greatLog) +
                    term(good, goodLog) +
                    term(miss, missLog);
                for (const [bonusLoss, baseLoss] of exact) {
                    const steps = (bonusLoss - minBonus) / 5;
                    const left = baseLoss - minBase;
                    if (steps < 0 || steps > 2 * perfects || !Number.isInteger(steps)) continue;
                    if (left < 0 || left > 15 * great + ctx.normalMax) continue;
                    const score =
                        counts -
                        (steps - perfects * stepMean) ** 2 / (2 * perfects * stepVariance + 1) -
                        (left - normalMean) ** 2 / (2 * normalVariance);
                    groups.push({ great, good, miss, steps, left, score });
                }
            }
        }
    };

    // Rank the groups in chunks, starting from the usual number of Breaks below Perfect.
    let groups: BreakGroup[] = [];
    let remaining = total + 1;
    for (const below of outward(total * (1 - perfectChance), 0, total)) {
        collect(below, groups);
        remaining--;
        if (groups.length < CHUNK_SIZE && remaining > 0) continue;
        groups.sort((a, b) => b.score - a.score);
        // Take turns between the groups: the splits within one look almost the same.
        let waiting = 0;
        let active: Generator<BreakCombination>[] = [];
        for (let size = FIRST_PASS; active.length || waiting < groups.length; size *= 2) {
            while (waiting < groups.length && waiting < size) {
                active.push(splitGroup(ctx, groups[waiting++], chances));
            }
            const unfinished: Generator<BreakCombination>[] = [];
            for (const generator of active) {
                const next = generator.next();
                if (next.done) continue;
                yield next.value;
                unfinished.push(generator);
            }
            active = unfinished;
        }
        groups = [];
    }
}

/** For every loss up to `max`, in how many ways `count` notes can lose it. */
function countWays(count: number, max: number): Float64Array {
    const ways = new Float64Array(Math.min(max, 10 * count) + 1);
    for (let loss = 0; loss < ways.length; loss++) {
        let sum = 0;
        for (let good = loss % 2; good <= count && 5 * good <= loss; good += 2) {
            const rest = loss - 5 * good;
            const minMiss = Math.max(0, Math.ceil((rest / 2 + good - count) / 4));
            sum += Math.max(0, Math.floor(rest / 10) - minMiss + 1);
        }
        ways[loss] = sum;
    }
    return ways;
}

const NORMAL_NOTES = [
    ["tap", 1],
    ["hold", 2],
    ["slide", 3],
] as const;

/** Every way the notes other than Breaks lose exactly `loss`, natural looking ones first. */
export function enumerateNormalJudgements(totals: NoteTotals, loss: number): NormalCombinations {
    const none = (function* (): Generator<NormalJudgements> {})();
    const ctx = createContext(totals);
    if (!ctx || !Number.isInteger(loss) || loss < 0 || loss > ctx.normalMax) {
        return { total: 0, items: none };
    }

    const noteCounts = { tap: ctx.taps, hold: totals.hold, slide: totals.slide };
    // ways[i][l]: in how many ways the first i kinds of notes lose l. Never entering a branch with
    // zero ways keeps the enumeration free of dead ends.
    const ways = [Float64Array.of(1)];
    NORMAL_NOTES.forEach(([note, unit], i) => {
        const previous = ways[i];
        const own = countWays(noteCounts[note], Math.floor(loss / unit));
        const last = i === NORMAL_NOTES.length - 1;
        const size = Math.min(loss, previous.length - 1 + unit * (own.length - 1));
        const next = new Float64Array(size + 1);
        own.forEach((count, ownLoss) => {
            if (!count) return;
            const shift = unit * ownLoss;
            // Only the full loss matters once every kind is included.
            const from = last ? loss - shift : 0;
            const to = Math.min(previous.length - 1, loss - shift);
            for (let l = from; l <= to; l++) next[l + shift] += count * previous[l];
        });
        ways.push(next);
    });
    const total = ways[NORMAL_NOTES.length][loss] ?? 0;

    const [chances] = tilt(
        ctx,
        [[NORMAL_TIERS, ctx.normalMax / 10]],
        (100_000 * loss) / ctx.weight
    );
    const result: NormalJudgements = {
        tap: { perfect: 0, great: 0, good: 0, miss: 0 },
        hold: { perfect: 0, great: 0, good: 0, miss: 0 },
        slide: { perfect: 0, great: 0, good: 0, miss: 0 },
    };
    function* visit(kind: number, left: number): Generator<NormalJudgements> {
        if (kind === 0) {
            yield { ...result };
            return;
        }
        const [note, unit] = NORMAL_NOTES[kind - 1];
        const count = noteCounts[note];
        const most = Math.floor(left / unit);
        const maxMiss = Math.min(count, Math.floor(most / 10));
        for (const miss of outward(count * chances[3], 0, maxMiss)) {
            const maxGood = Math.min(count - miss, Math.floor((most - 10 * miss) / 5));
            for (const good of outward(count * chances[2], 0, maxGood)) {
                const spare = most - 10 * miss - 5 * good;
                const maxGreat = Math.min(count - miss - good, Math.floor(spare / 2));
                for (const great of outward(count * chances[1], 0, maxGreat)) {
                    const rest = left - unit * (10 * miss + 5 * good + 2 * great);
                    if (!ways[kind - 1][rest]) continue;
                    result[note] = { perfect: count - miss - good - great, great, good, miss };
                    yield* visit(kind - 1, rest);
                }
            }
        }
    }
    return { total, items: total ? visit(NORMAL_NOTES.length, loss) : none };
}
