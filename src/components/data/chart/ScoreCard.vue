<script setup lang="ts">
    import { defineProps, defineEmits, computed } from "vue";
    import type { Chart } from "@core/music/type";
    import { getCoverURL } from "@/components/integrations/assets";
    import { useShared } from "@/components/app/shared";
    import { ComboStatus, RankRate, SyncStatus } from "@core/mai/types";
    import { getDeluxeScoreStarsImg, getDeluxeScoreTier } from "@/utils";

    const { data, rating, cover, compact, compactFilter, rendering, showDxScoreNum } = defineProps<{
        data: Chart;
        rating?: number | string;
        cover?: string;
        compact?: "rankRate" | "comboStatus" | "syncStatus";
        compactFilter?: RankRate | ComboStatus | SyncStatus;
        rendering?: boolean;
        showDxScoreNum?: boolean;
    }>();
    const { isDarkMode } = useShared();

    const constantToDisplay = computed(() => {
        const fitConstant = (data.score as Record<string, unknown> | undefined)?.["fitConstant"];
        const value =
            typeof fitConstant === "number" && !Number.isNaN(fitConstant)
                ? fitConstant
                : data.info.constant;
        return typeof value === "number" && !Number.isNaN(value) ? value : null;
    });

    const showScoreInMinimized = computed<string | null>(() => {
        if (!data.score) return null;
        if (compact === "rankRate") {
            return Object.values(RankRate).indexOf(data.score.rankRate) >=
                Object.values(RankRate).indexOf((compactFilter as RankRate) || RankRate.sss)
                ? data.score.rankRate.replace("p", "plus")
                : null;
        } else if (compact === "comboStatus") {
            return Object.values(ComboStatus).indexOf(data.score.comboStatus) >=
                Object.values(ComboStatus).indexOf(
                    (compactFilter as ComboStatus) || ComboStatus.FullCombo
                )
                ? `music_icon_${data.score.comboStatus}`
                : null;
        } else if (compact === "syncStatus") {
            return Object.values(SyncStatus).indexOf(data.score.syncStatus) >=
                Object.values(SyncStatus).indexOf(
                    (compactFilter as SyncStatus) || SyncStatus.FullSyncDX
                )
                ? `music_icon_${data.score.syncStatus.replace("sd", "dx")}`
                : null;
        }
        return null;
    });

    const dxScoreStars = computed<number | null>(() => {
        if (!data.score?.deluxeScore) return null;
        return getDeluxeScoreTier(data.score.deluxeScore, data.info.deluxeScoreMax);
    });

    const emit = defineEmits(["click"]);
</script>

<template>
    <div
        class="maimai-card-wrapper"
        :class="{ 'mdui-theme-light': rendering, 'no-dx-score': !showDxScoreNum }"
    >
        <mdui-card
            :variant="rendering ? 'elevated' : isDarkMode ? 'filled' : 'elevated'"
            class="maimai-result-card-minimized"
            clickable
            @click="emit('click')"
            v-if="compact"
        >
            <img
                class="song-jacket-image"
                :src="cover || getCoverURL(data.music.info.id)"
                :alt="data.music.info.title"
                loading="lazy"
                crossorigin="anonymous"
            />
            <div class="song-jacket-filter" v-if="showScoreInMinimized" />
            <img
                class="info-icon"
                v-if="showScoreInMinimized"
                :style="{ height: compact === 'rankRate' ? '30%' : '50%' }"
                :src="`/icons/${showScoreInMinimized}.png`"
            />
            <div
                class="constant-pill"
                v-if="constantToDisplay !== null"
                :difficulty="data.info.grade"
            >
                {{ constantToDisplay.toFixed(1) }}
            </div>
        </mdui-card>
        <mdui-card
            :variant="rendering ? 'elevated' : isDarkMode ? 'filled' : 'elevated'"
            class="maimai-result-card"
            clickable
            @click="emit('click')"
            v-else
        >
            <div class="song-jacket-section">
                <img
                    class="song-jacket-image"
                    :src="cover || getCoverURL(data.music.info.id)"
                    :alt="data.music.info.title"
                    loading="lazy"
                    crossorigin="anonymous"
                />
            </div>
            <div class="result-details-section">
                <div class="result-header">
                    <div class="header-pill">
                        <div class="pill-section charttype" :type="data.music.info.type">
                            <span>{{ data.music.info.type }}</span>
                        </div>
                        <div class="pill-section level" :difficulty="data.info.grade">
                            <span>
                                {{ constantToDisplay !== null ? constantToDisplay.toFixed(1) : "" }}
                            </span>
                        </div>
                        <div class="pill-section points">
                            <span>{{ rating }}</span>
                        </div>
                    </div>
                </div>
                <div class="song-name">{{ data.music.info.title }}</div>
                <div class="achievement">
                    {{
                        typeof data.score?.achievements === "number"
                            ? data.score.achievements.toFixed(4)
                            : "-"
                    }}
                    <span
                        class="percentage-mark"
                        v-if="typeof data.score?.achievements === 'number'"
                    >
                        %
                    </span>
                </div>
                <div class="achievement-badges">
                    <div class="rank-achievement">
                        <img
                            class="achievement-icon"
                            :src="`/icons/${data.score?.rankRate?.replace('p', 'plus')}.png`"
                            v-if="data.score?.rankRate"
                        />
                        <div
                            class="dxscore-stars-mini"
                            v-if="!showDxScoreNum && dxScoreStars !== null"
                        >
                            <img
                                class="dxscore-star-mini"
                                :src="getDeluxeScoreStarsImg(dxScoreStars)"
                                v-for="_ in dxScoreStars"
                            />
                        </div>
                    </div>
                    <div class="fc-achievement">
                        <img
                            class="achievement-icon"
                            :src="`/icons/music_icon_${data.score?.comboStatus ?? ''}.png`"
                            v-if="data.score?.comboStatus"
                        />
                    </div>
                    <div class="sync-achievement">
                        <img
                            class="achievement-icon"
                            :src="`/icons/music_icon_${data.score?.syncStatus?.replace('sd', 'dx')}.png`"
                            v-if="data.score?.syncStatus"
                        />
                    </div>
                </div>
                <div class="dxscore" v-if="showDxScoreNum">
                    <span v-if="dxScoreStars !== null">&nbsp;</span>
                    <img
                        class="dxscore-star"
                        :src="`${getDeluxeScoreStarsImg(dxScoreStars)}`"
                        v-for="_ in dxScoreStars"
                        v-if="dxScoreStars !== null"
                    />
                    <span v-if="data.score?.deluxeScore !== undefined" class="dxscore-label">
                        {{
                            typeof data.score?.achievements === "number" // not the best way to tell 'if played', but works
                                ? data.score?.deluxeScore
                                : "-"
                        }}
                        / {{ data.info.deluxeScoreMax }}
                    </span>
                    <span v-if="dxScoreStars !== null">&nbsp;&nbsp;</span>
                </div>
            </div>
        </mdui-card>
    </div>
</template>

<style scoped>
    .maimai-card-wrapper {
        width: 100%;
        max-width: none;
        padding: 5px 5px;
        box-sizing: border-box;
        background-color: #00000000;
    }

    .maimai-result-card {
        display: flex;
        overflow: hidden;
        /* aspect-ratio: 2.5 / 1; */
        width: 100%;
        height: auto;
        min-height: 85px;
        text-align: left;
    }
    .maimai-result-card-minimized {
        overflow: hidden;
        aspect-ratio: 1;
        width: 100%;
        height: auto;
        min-height: 85px;
        text-align: left;
        position: relative;
    }
    .maimai-result-card-minimized > .info-icon {
        position: absolute;
        top: 50%;
        left: 50%;
        transform: translate(-50%, -50%);
        /* height: 30%; */
        object-fit: contain;
        z-index: 1;
    }

    .constant-pill {
        position: absolute;
        top: 6px;
        right: 6px;
        color: white;
        padding: 1px 7px;
        border-radius: 12px;
        font-size: 10px;
        font-weight: bold;
        backdrop-filter: blur(4px);
        z-index: 2;
        min-width: 24px;
        text-align: center;
        box-sizing: border-box;
    }
    .constant-pill[difficulty="0"] {
        background: var(--difficulty-0-color);
    }
    .constant-pill[difficulty="1"] {
        background: var(--difficulty-1-color);
    }
    .constant-pill[difficulty="2"] {
        background: var(--difficulty-2-color);
    }
    .constant-pill[difficulty="3"] {
        background: var(--difficulty-3-color);
    }
    .constant-pill[difficulty="4"] {
        background: var(--difficulty-4-color);
    }
    .constant-pill[difficulty="5"] {
        background: var(--difficulty-5-color);
    }
    .constant-pill[difficulty="10"] {
        background: var(--difficulty-10-color);
    }

    .song-jacket-section {
        flex: 0 0 40%;
        position: relative;
    }

    .song-jacket-image {
        width: 100%;
        height: 100%;
        object-fit: cover;
        object-position: center;
    }
    .song-jacket-filter {
        background-color: black;
        opacity: 0.25;
        object-fit: cover;
        object-position: center;
        position: absolute;
        top: 0;
        left: 0;
        right: 0;
        bottom: 0;
    }

    .result-details-section {
        flex: 0 0 60%;
        padding: 6px;
        color: var(--card-text-color, white);
        display: flex;
        flex-direction: column;
        height: 100%;
        width: 60%;
        box-sizing: border-box;
    }

    .result-header {
        height: 12px;
        flex-shrink: 0;
    }

    .header-pill {
        display: flex;
        height: 100%;
        border-radius: 7.5px;
        overflow: hidden;
        margin-left: 1.5%;
        width: 97.5%;
    }

    .pill-section {
        flex: 1;
        display: flex;
        align-items: center;
        justify-content: center;
        font-weight: bold;
        font-size: 9.5px;
        text-align: center;
        padding: 0 2.25px;
        line-height: 1;
    }

    .pill-section > span {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        height: 100%;
        line-height: 1;
        padding-top: 1px;
    }

    .pill-section.charttype {
        background-color: #63acf8;
        font-weight: 1000;
        flex-grow: 0.5;
        color: white;
    }
    .pill-section.charttype[type="DX"] {
        background-color: white;
        /* color: #ff6600; */
    }
    .pill-section.charttype[type="DX"] > span {
        background: linear-gradient(-20deg, #eb5639 55%, #efb03e 45%);
        background-clip: text;
        -webkit-background-clip: text;
        -webkit-text-fill-color: transparent;
    }

    .pill-section.level {
        color: white;
        flex-grow: 0.75;
    }
    .pill-section.level[difficulty="0"] {
        background: var(--difficulty-0-color);
    }
    .pill-section.level[difficulty="1"] {
        background: var(--difficulty-1-color);
    }
    .pill-section.level[difficulty="2"] {
        background: var(--difficulty-2-color);
    }
    .pill-section.level[difficulty="3"] {
        background: var(--difficulty-3-color);
    }
    .pill-section.level[difficulty="4"] {
        background: var(--difficulty-4-color);
    }
    .pill-section.level[difficulty="5"] {
        background: var(--difficulty-5-color);
    }
    .pill-section.level[difficulty="10"] {
        background: var(--difficulty-10-color);
    }

    .pill-section.points {
        background: linear-gradient(90deg, #ff9933 0%, #ff6600 100%);
        color: white;
    }

    .song-name {
        font-size: 9px;
        font-weight: bold;
        margin-top: 1.3px;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        flex-shrink: 0;
        width: 100%;
        max-width: 100%;
        display: block;
        box-sizing: border-box;
    }

    .achievement {
        font-size: 16.5px;
        font-weight: bold;
        line-height: 1;
        margin-bottom: 1.3px;
        flex-shrink: 0;
        white-space: nowrap;
        overflow: hidden;
        width: 100%;
        max-width: 100%;
        display: block;
        box-sizing: border-box;
    }

    .percentage-mark {
        font-size: 11.5px;
    }

    .achievement-badges {
        display: flex;
        justify-content: space-around;
        align-items: center;
        flex-shrink: 0;
    }

    .rank-achievement,
    .fc-achievement,
    .sync-achievement {
        width: 19.5px;
        height: 19.5px;
        display: flex;
        justify-content: center;
        align-items: center;
    }

    .rank-achievement {
        background: transparent;
        border: none;
        box-shadow: none;
        flex-grow: 0.4;
        position: relative;
    }

    .fc-achievement,
    .sync-achievement {
        background: var(--badge-bg-color, #666);
        border-radius: 50%;
        position: relative;
        overflow: hidden;
    }

    .dxscore {
        font-size: xx-small;
        display: flex;
        align-items: center;
        margin-top: 0.2em;
        line-height: 1;
    }

    .dxscore-label {
        margin-left: auto;
        line-height: 1;
    }

    .dxscore-star {
        height: 1em;
        width: auto;
    }

    .dxscore-stars-mini {
        display: flex;
        align-items: center;
        justify-content: center;
        line-height: 1;
    }

    .dxscore-star-mini {
        height: 7px;
        width: auto;
    }

    .no-dx-score .result-header {
        height: 15px;
    }

    .no-dx-score .pill-section {
        font-size: 9px;
        line-height: normal;
    }

    .no-dx-score .song-name {
        font-size: 10.5px;
        margin-top: 1.5px;
    }

    .no-dx-score .achievement {
        font-size: 19.5px;
        margin-bottom: 1.5px;
    }

    .no-dx-score .percentage-mark {
        font-size: 12px;
    }

    .no-dx-score .rank-achievement,
    .no-dx-score .fc-achievement,
    .no-dx-score .sync-achievement {
        width: 22.5px;
        height: 22.5px;
    }

    .dxscore-stars-mini {
        display: flex;
        align-items: center;
        justify-content: center;
        line-height: 1;
        gap: 0.5px;
        position: absolute;
        bottom: -4px;
        left: 50%;
        transform: translateX(-50%);
        z-index: 1;
    }

    .achievement-icon {
        width: 100%;
        height: 100%;
        object-fit: contain;
        position: absolute;
    }

    .rank-achievement .achievement-icon {
        position: relative;
        top: unset;
        left: unset;
        transform: none;
    }

    @media (max-width: 499px) {
        .achievement {
            font-size: 14px;
            overflow: visible;
        }
        .percentage-mark {
            font-size: 10px;
        }
        .no-dx-score .achievement {
            font-size: 16px;
        }
        .no-dx-score .percentage-mark {
            font-size: 11px;
        }
    }
</style>

<style>
    :root {
        --card-bg-color: #f0f0f0;
        --card-border-color: #ccc;
        --card-text-color: #333;
        --card-hover-color: #666;
        --badge-bg-color: #ddd;
    }

    @media (prefers-color-scheme: dark) {
        :root {
            --card-bg-color: #333;
            --card-border-color: #555;
            --card-text-color: white;
            --card-hover-color: white;
            --badge-bg-color: #666;
        }
    }

    .mdui-theme-light {
        --card-bg-color: #f0f0f0;
        --card-border-color: #ccc;
        --card-text-color: #333;
        --card-hover-color: #666;
        --badge-bg-color: #ddd;
    }

    /* Light theme overrides for rendering mode */
    .mdui-theme-light .constant-pill[difficulty="0"],
    .mdui-theme-light .pill-section.level[difficulty="0"] {
        background: #96d767 !important;
    }
    .mdui-theme-light .constant-pill[difficulty="1"],
    .mdui-theme-light .pill-section.level[difficulty="1"] {
        background: #eeba41 !important;
    }
    .mdui-theme-light .constant-pill[difficulty="2"],
    .mdui-theme-light .pill-section.level[difficulty="2"] {
        background: #ef888f !important;
    }
    .mdui-theme-light .constant-pill[difficulty="3"],
    .mdui-theme-light .pill-section.level[difficulty="3"] {
        background: #b54fdf !important;
    }
    .mdui-theme-light .constant-pill[difficulty="4"],
    .mdui-theme-light .pill-section.level[difficulty="4"] {
        background: #d3acf9 !important;
    }
    .mdui-theme-light .constant-pill[difficulty="5"],
    .mdui-theme-light .pill-section.level[difficulty="5"] {
        background: #ee78f6 !important;
    }
    .mdui-theme-light .constant-pill[difficulty="10"],
    .mdui-theme-light .pill-section.level[difficulty="10"] {
        background: #ff6b9b !important;
    }
</style>
