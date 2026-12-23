<script setup lang="ts">
    import { computed } from "vue";
    import ScoreCard from "./ScoreCard.vue";
    import type { Chart } from "@core/music/type";
    import { isUtageGrade } from "@core/chart/difficulty";

    // Define props for the component
    const props = defineProps<{
        title: string;
        scores: Chart[];
        chartInfoDialog?: {
            open: boolean;
            chart: Chart | null;
        };
        rendering?: boolean;
        showDxScoreNum?: boolean;
        hideStats?: boolean;
        hideTitle?: boolean;
        getRating?: (chart: Chart) => string | number | undefined;
    }>();

    // Calculate statistics for the scores based on deluxeRating values
    const stats = computed(() => {
        if (!props.scores || props.scores.length === 0) return null;

        const ratings = props.scores.map((chart: Chart) => chart.score?.deluxeRating ?? 0);
        ratings.sort((a: number, b: number) => a - b);

        const total = ratings.reduce((sum: number, score: number) => sum + score, 0);
        const median =
            ratings.length % 2 === 0
                ? (ratings[ratings.length / 2 - 1] + ratings[ratings.length / 2]) / 2
                : ratings[Math.floor(ratings.length / 2)];
        const range = ratings[ratings.length - 1] - ratings[0];

        // Calculate difficulty constant range
        const constants = props.scores
            .filter((chart: Chart) => !isUtageGrade(chart.info.grade))
            .map((chart: Chart) => chart.info.constant);
        constants.sort((a: number, b: number) => a - b);
        const minConstant = constants[0];
        const maxConstant = constants[constants.length - 1];

        return {
            total: total,
            avg: (total / props.scores.length).toFixed(2),
            median: median,
            range: range,
            levelRange: constants.length
                ? `${minConstant.toFixed(1)}~${maxConstant.toFixed(1)}`
                : null,
        };
    });

    function openDialog(chart: Chart) {
        if (!props.chartInfoDialog) return;
        props.chartInfoDialog.open = !props.chartInfoDialog.open;
        props.chartInfoDialog.chart = chart;
    }
</script>

<template>
    <div :class="{ 'score-section': true, rendering: props.rendering }">
        <h2 :class="{ 'section-title': true, rendering: props.rendering }" v-if="!hideTitle">
            <slot name="title">{{ title }}</slot>
            <span
                :class="{ 'stats-info': true, rendering: props.rendering }"
                v-if="!hideStats && stats"
            >
                <span class="stat-item">{{ stats.total }}</span>
                <span class="stat-item" v-if="stats.levelRange">{{ stats.levelRange }}</span>
                <span class="stat-item">平均: {{ stats.avg }}</span>
                <span class="stat-item">中位数: {{ stats.median }}</span>
                <span class="stat-item">极差: {{ stats.range }}</span>
            </span>
        </h2>
        <div :class="{ 'score-grid-wrapper': true, rendering: props.rendering }">
            <div :class="{ 'score-grid': true, rendering: props.rendering }">
                <slot name="prepend" />
                <div
                    v-for="(score, index) in scores"
                    :key="`score-cell-${index}`"
                    class="score-cell"
                >
                    <ScoreCard
                        @click="openDialog(score)"
                        :data="score"
                        :rating="
                            props.getRating ? props.getRating(score) : score.score?.deluxeRating
                        "
                        :rendering="props.rendering"
                        :showDxScoreNum="props.showDxScoreNum"
                    />
                </div>
            </div>
        </div>
    </div>
</template>

<style scoped>
    .score-section {
        width: 100%;
        max-width: 1300px;
        margin: 0 auto;
        padding: 0 20px;
        box-sizing: border-box;
        border-left: 1px solid transparent;
        border-right: 1px solid transparent;
    }

    .section-title {
        width: 100%;
        margin-top: 30px;
        margin-bottom: 10px;
        text-align: left;
        font-size: 1.5rem;
        font-weight: bold;
        display: flex;
        align-items: baseline;
        flex-wrap: wrap;
        gap: 15px;
        color: var(--text-primary-color, inherit);
    }

    .stats-info {
        font-size: 0.9rem;
        font-weight: normal;
        color: var(--text-secondary-color, #888);
        display: inline-flex;
        flex-wrap: wrap;
        gap: 10px;
    }
    .stats-info.rendering {
        color: unset !important;
        font-size: 0.9rem;
        margin-left: unset;
    }

    .stat-item {
        white-space: nowrap;
    }

    .score-grid-wrapper {
        width: 100%;
        overflow: visible;
    }

    .score-grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, 210px);
        gap: 15px;
        margin-top: 20px;
        width: 100%;
        justify-content: center;
        box-sizing: border-box;
    }

    .score-cell {
        display: flex;
        justify-content: center;
        width: 210px;
        box-sizing: border-box;
        padding: 0;
        height: auto;
    }

    .score-grid.rendering {
        grid-template-columns: repeat(5, 210px) !important;
        justify-content: center !important;
        gap: 12px !important;
        margin-top: 20px !important;
    }
    .section-title.rendering {
        flex-direction: unset !important;
        align-items: baseline !important;
        gap: 15px !important;
    }
    .score-grid-wrapper.rendering {
        display: unset !important;
        justify-content: unset !important;
        align-items: unset !important;
        height: unset !important;
        overflow: visible;
    }
    .score-cell.rendering {
        width: 210px !important;
        min-width: 210px !important;
        box-sizing: border-box;
        padding: 0;
    }
    .score-section.rendering {
        padding: 0 30px !important;
    }

    @media (min-width: 1254px) {
        .score-grid {
            grid-template-columns: repeat(5, 210px);
            justify-content: center;
        }
    }

    @media (max-width: 1253px) and (min-width: 1000px) {
        .score-grid {
            grid-template-columns: repeat(4, 210px);
            justify-content: center;
        }
    }

    @media (max-width: 999px) and (min-width: 768px) {
        .score-grid {
            grid-template-columns: repeat(3, 210px);
            justify-content: center;
        }
    }

    @media (max-width: 767px) and (min-width: 500px) {
        .score-grid {
            grid-template-columns: repeat(2, 210px);
            justify-content: center;
        }
    }

    @media (max-width: 499px) {
        .score-grid-wrapper {
            display: flex;
            justify-content: center;
            align-items: flex-start;
            height: auto;
            overflow: visible;
        }
        .score-grid {
            grid-template-columns: repeat(2, 1fr);
            gap: 10px;
            transform: none;
            width: 100%;
            margin: 0;
            justify-content: center;
        }
        .score-cell {
            width: 100%;
            min-width: 0;
            box-sizing: border-box;
            padding: 0;
        }
        .score-section {
            padding: 0 20px;
            overflow: visible;
        }
    }

    @media (max-width: 768px) {
        .section-title {
            flex-direction: column;
            align-items: flex-start;
            gap: 5px;
        }

        .stats-info {
            margin-left: 5px;
            font-size: 0.8rem;
        }
    }

    @media (max-width: 349px) {
        .score-grid {
            grid-template-columns: 210px;
            justify-content: center;
        }
        .score-cell {
            width: 210px;
        }
        .score-section {
            padding: 0 20px;
        }
    }
</style>
