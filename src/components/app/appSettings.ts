export type RatingDisplayMode = "简洁" | "吃分" | "完整";
export type SongsCardTopRightDisplay = "排序" | "无" | "游玩次数";

export interface AppSettings {
    defaultChartRatingDisplayMode: RatingDisplayMode;
    showDxScoreInB50: boolean;
    reverseSongsDifficultyAndVersionTabs: boolean;
    songsCardTopRightDisplay: SongsCardTopRightDisplay;
}

export const DEFAULT_APP_SETTINGS: AppSettings = {
    defaultChartRatingDisplayMode: "简洁",
    showDxScoreInB50: false,
    reverseSongsDifficultyAndVersionTabs: false,
    songsCardTopRightDisplay: "排序",
};

const RATING_DISPLAY_MODES = new Set<RatingDisplayMode>(["简洁", "吃分", "完整"]);
const CARD_TOP_RIGHT_DISPLAYS = new Set<SongsCardTopRightDisplay>(["排序", "无", "游玩次数"]);

export function normalizeAppSettings(value: unknown): AppSettings {
    const candidate =
        value && typeof value === "object" ? (value as Partial<AppSettings>) : DEFAULT_APP_SETTINGS;
    return {
        defaultChartRatingDisplayMode: RATING_DISPLAY_MODES.has(
            candidate.defaultChartRatingDisplayMode as RatingDisplayMode
        )
            ? (candidate.defaultChartRatingDisplayMode as RatingDisplayMode)
            : DEFAULT_APP_SETTINGS.defaultChartRatingDisplayMode,
        showDxScoreInB50:
            typeof candidate.showDxScoreInB50 === "boolean"
                ? candidate.showDxScoreInB50
                : DEFAULT_APP_SETTINGS.showDxScoreInB50,
        reverseSongsDifficultyAndVersionTabs:
            typeof candidate.reverseSongsDifficultyAndVersionTabs === "boolean"
                ? candidate.reverseSongsDifficultyAndVersionTabs
                : DEFAULT_APP_SETTINGS.reverseSongsDifficultyAndVersionTabs,
        songsCardTopRightDisplay: CARD_TOP_RIGHT_DISPLAYS.has(
            candidate.songsCardTopRightDisplay as SongsCardTopRightDisplay
        )
            ? (candidate.songsCardTopRightDisplay as SongsCardTopRightDisplay)
            : DEFAULT_APP_SETTINGS.songsCardTopRightDisplay,
    };
}
