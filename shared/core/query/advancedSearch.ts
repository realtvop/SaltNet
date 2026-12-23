import type { VersionPlate } from "../collection/type";
import type { Chart } from "../music/type";
import { getChartDifficultyMeta, isUtageGrade } from "../chart/difficulty";
import {
    checkCollectionChartFinish,
    getCollectionRequirementForChart,
} from "../collection/versionPlate";
import { getGameMusicId } from "../music/saltmeta";
import { calculateRating, getB50Gain } from "./b50";
import { levelValue } from "./level";
import { findScoreCondition, scoreReachesCondition } from "./scoreCondition";
import { searchCharts } from "./search";

export interface SearchContext {
    b50?: { old: Chart[]; newer: Chart[] };
    favorites?: readonly { name: string; charts: readonly { i: number }[] }[];
    plates?: readonly VersionPlate[];
    hasScores?: boolean;
}

type Predicate = (chart: Chart) => boolean;
type Metric = (chart: Chart) => number | null | undefined;
const fields = new Set(
    "title alias artist designer genre version type diff level id ds bpm acc rating plays dxscore gain is fav plate sort target".split(
        " "
    )
);

function decimal(text: string) {
    return /^\d+(?:\.\d+)?$/.test(text) ? Number(text) : undefined;
}

function comparison(metric: Metric, value: string, parse = decimal): Predicate | undefined {
    const parts = value.split("..");
    if (parts.length === 2 && (parts[0] || parts[1])) {
        const min = parts[0] ? parse(parts[0]) : -Infinity;
        const max = parts[1] ? parse(parts[1]) : Infinity;
        if (min === undefined || max === undefined || min > max) return;
        return chart => {
            const n = metric(chart);
            return n != null && n >= min && n <= max;
        };
    }
    const op = /^(?:>=|<=|[><=])/.exec(value)?.[0] ?? "";
    const threshold = parse(value.slice(op.length));
    if (threshold === undefined) return;
    return chart => {
        const n = metric(chart);
        if (n == null) return false;
        switch (op) {
            case ">":
                return n > threshold;
            case "<":
                return n < threshold;
            case ">=":
                return n >= threshold;
            case "<=":
                return n <= threshold;
            default:
                return n === threshold;
        }
    };
}

function played(chart: Chart) {
    return typeof chart.score?.achievements === "number";
}

function status(
    value: string,
    context: SearchContext,
    plate?: VersionPlate
): Predicate | undefined {
    switch (value) {
        case "new":
            return c => c.music.info.isNew === true;
        case "old":
            return c => c.music.info.isNew === false;
        case "played":
            return played;
        case "unplayed":
            return c => !played(c);
        case "missing":
            return plate && (c => !checkCollectionChartFinish(plate, c));
        case "b50":
        case "b35":
        case "b15": {
            const b50 = context.b50;
            if (!b50) return;
            const section =
                value === "b35"
                    ? b50.old
                    : value === "b15"
                      ? b50.newer
                      : [...b50.old, ...b50.newer];
            const ids = new Set(section.map(c => c.id));
            return c => ids.has(c.id);
        }
    }
    const condition = findScoreCondition(value);
    if (!condition) return;
    return ({ score }) =>
        scoreReachesCondition(
            score && {
                achievements: score.achievements,
                rate: score.rankRate,
                fc: score.comboStatus,
                fs: score.syncStatus,
            },
            condition
        );
}

function textFilter(key: string, value: string, context: SearchContext): Predicate | undefined {
    const includes = (text: string) => text.toLowerCase().includes(value);
    switch (key) {
        case "title":
            return c => includes(c.music.info.title);
        case "alias":
            return c => !!c.music.info.aliases?.some(includes);
        case "artist":
            return c => includes(c.music.info.artist);
        case "designer":
            return c => includes(c.info.charter);
        case "genre":
            return c => includes(c.music.info.genre);
        case "version":
            return c => String(c.music.info.from).toLowerCase() === value;
        case "type":
            return c => c.music.info.type.toLowerCase() === value;
        case "fav": {
            const list = context.favorites?.find(f => f.name.toLowerCase() === value);
            if (!list) return;
            const ids = new Set(list.charts.map(item => item.i));
            return c => ids.has(c.music.id);
        }
        case "diff":
            return c => {
                const meta = getChartDifficultyMeta(c.info.grade);
                return [
                    meta.shortLabel,
                    meta.fullLabel,
                    meta.searchLabel,
                    c.info.grade.toString(),
                    ...(c.info.grade === 4 ? ["remas"] : []),
                ].some(label => label.toLowerCase() === value);
            };
    }
}

interface Term {
    key: string;
    value: string;
    exclude: boolean;
}

function tokenize(query: string) {
    const groups: Term[][] = [[]];
    let advanced = false;
    for (const [token] of query.matchAll(/(?:[^"\s]|"[^"]*"?)+/gu)) {
        if (token === "OR") {
            groups.push([]);
            continue;
        }
        const match = /^(-?)([a-z]+):(.*)$/i.exec(token);
        const key = match?.[2].toLowerCase() ?? "";
        const known = fields.has(key);
        advanced ||= known;
        groups[groups.length - 1].push({
            key: known ? key : "",
            value: (known && match ? match[3] : token).replace(/"/g, ""),
            exclude: known && match?.[1] === "-",
        });
    }
    return advanced ? groups : undefined;
}

/** OR joins branches in input order. Each branch preserves ordinary text relevance. */
export function searchSongs<T extends Chart>(
    charts: T[],
    query: string,
    context: SearchContext = {}
): T[] {
    const groups = tokenize(query);
    if (!groups) return searchCharts(charts, query);
    const terms = groups.flat();
    if (
        terms.filter(t => t.key === "sort").length > 1 ||
        terms.filter(t => t.key === "target").length > 1
    ) {
        return [];
    }
    const target = decimal(terms.find(t => t.key === "target")?.value ?? "100.5");
    if (target === undefined || target > 101) return [];
    const gains = new Map<Chart, number | null>();
    const metrics = new Map<string, Metric>([
        ["id", c => getGameMusicId(c.music.id)],
        ["level", c => levelValue(c.info.level)],
        ["bpm", c => c.music.info.bpm],
        ["ds", c => (!isUtageGrade(c.info.grade) && c.info.constant > 0 ? c.info.constant : null)],
        ["acc", c => c.score?.achievements],
        ["rating", c => (played(c) ? c.score?.deluxeRating : null)],
        ["plays", c => (played(c) ? c.score?.playCount : null)],
        ["dxscore", c => (played(c) ? c.score?.deluxeScore : null)],
        [
            "gain",
            c => {
                if (!context.b50 || !(c.info.constant > 0)) return null;
                if (!gains.has(c)) {
                    const rating = calculateRating(target, c.info.constant, c.score?.comboStatus);
                    gains.set(c, getB50Gain(context.b50, c, rating));
                }
                return gains.get(c);
            },
        ],
    ]);
    const sort = terms.find(t => t.key === "sort")?.value.toLowerCase();
    const order = sort && metrics.get(sort);
    if ((sort === "gain" || terms.some(t => t.key === "gain")) && !context.b50) return [];
    if (sort !== undefined && !order) return [];
    const result = new Set<T>();
    for (const group of groups) {
        if (!group.length) continue;
        const plateName = group.find(t => t.key === "plate")?.value;
        if (group.filter(t => t.key === "plate").length > 1) return [];
        const plate = plateName ? context.plates?.find(p => p.name === plateName) : undefined;
        const filters: Predicate[] = [];
        const words: string[] = [];
        for (const { key, value: raw, exclude } of group) {
            if (!key) {
                words.push(raw);
                continue;
            }
            if (!raw) return [];
            const value = raw.toLowerCase();
            if (key === "sort" || key === "target") {
                if (exclude) return [];
                continue;
            }
            if (
                context.hasScores === false &&
                (["acc", "rating", "plays", "dxscore", "gain"].includes(key) ||
                    (key === "is" && !["new", "old"].includes(value)))
            ) {
                return [];
            }
            const metric = metrics.get(key);
            let test: Predicate | undefined;
            if (metric) test = comparison(metric, value, key === "level" ? levelValue : decimal);
            else if (key === "plate" && plate)
                test = c => !!getCollectionRequirementForChart(plate, c);
            else if (key === "is") test = status(value, context, plate);
            else test = textFilter(key, value, context);
            if (!test) return [];
            filters.push(exclude ? c => !test(c) : test);
        }
        const candidates = charts.filter(c => filters.every(test => test(c)));
        for (const chart of searchCharts(candidates, words.join(" "))) result.add(chart);
    }
    const matches = [...result];
    if (order) matches.sort((a, b) => (order(b) ?? -Infinity) - (order(a) ?? -Infinity));
    return matches;
}
