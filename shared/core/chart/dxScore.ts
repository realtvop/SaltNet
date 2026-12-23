/**
 * The number of DX stars shown for a score, using the game's five percentage thresholds. None when
 * the maximum is unknown (0), as for banquet charts without note counts.
 */
export function getDeluxeScoreTier(deluxeScore: number, deluxeScoreMax: number): number {
    if (!deluxeScoreMax) return 0;
    const deluxeScorePercent = deluxeScore / deluxeScoreMax;
    if (deluxeScorePercent >= 0.97) {
        return 5;
    }
    if (deluxeScorePercent >= 0.95) {
        return 4;
    }
    if (deluxeScorePercent >= 0.93) {
        return 3;
    }
    if (deluxeScorePercent >= 0.9) {
        return 2;
    }
    if (deluxeScorePercent >= 0.85) {
        return 1;
    }
    return 0;
}
