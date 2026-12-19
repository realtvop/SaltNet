import type { ScoreCondition } from "@core/query/scoreCondition";
import { ACHIEVEMENT_RATE_THRESHOLDS, RankRate } from "@core/mai/types";
import { findScoreCondition, rankLabel, RANKS, SCORE_CONDITIONS } from "@core/query/scoreCondition";
import { usageError } from "../errors";

export * from "@core/query/scoreCondition";

export function parseScoreCondition(text: string): ScoreCondition {
    const condition = findScoreCondition(text);
    if (condition) return condition;
    throw usageError(`成绩条件「${text}」无效；可用：${SCORE_CONDITIONS.join("、")}`);
}

/** Parses a target rank (any case) or numeric achievement rate (0 to 101) into an achievement rate number. */
export function parseTargetRate(text: string): number {
    const folded = text.trim().toLowerCase();
    const rank = RANKS.find(
        value => value.toLowerCase() === folded || rankLabel(value).toLowerCase() === folded
    );
    if (rank !== undefined) {
        if (rank === RankRate.d) return 0;
        const found = ACHIEVEMENT_RATE_THRESHOLDS.find(t => t.rank === rank);
        if (found) return found.threshold;
    }
    if (/^\d+(?:\.\d+)?$/.test(text.trim())) {
        const numVal = Number(text.trim());
        if (numVal >= 0 && numVal <= 101) {
            return numVal;
        }
    }
    throw usageError(`目标「${text}」无效；应为评级（如 sss+）或 0 到 101 之间的达成率`);
}
