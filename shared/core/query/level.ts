const LEVEL = /^(\d{1,2})(\+?)\??$/;

/** A level's place on the scale, or undefined for text that is not a level. */
export function levelValue(level: string): number | undefined {
    const match = LEVEL.exec(level.trim());
    return match ? Number(match[1]) + (match[2] ? 0.5 : 0) : undefined;
}

/** Both ends included; a missing end is open. */
export interface LevelRange {
    readonly from: number | null;
    readonly to: number | null;
}

export function levelInRange(level: string, range: LevelRange): boolean {
    const value = levelValue(level);
    if (value === undefined) return false;
    return (range.from === null || value >= range.from) && (range.to === null || value <= range.to);
}
