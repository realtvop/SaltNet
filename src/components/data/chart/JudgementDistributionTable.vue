<template>
    <div class="distribution-table">
        <table>
            <thead>
                <tr>
                    <th>Note</th>
                    <th class="judge-cp">Critical</th>
                    <th class="judge-perfect">Perfect</th>
                    <th class="judge-great">Great</th>
                    <th class="judge-good">Good</th>
                    <th class="judge-miss">Miss</th>
                </tr>
            </thead>
            <tbody>
                <tr v-for="row in normalRows" :key="row.name">
                    <td>{{ row.name }}</td>
                    <!-- 普通音符不区分大小 P，数量都写在 Perfect -->
                    <td class="judge-cp"></td>
                    <td class="judge-perfect">{{ row.perfect }}</td>
                    <template v-if="row.counts">
                        <td class="judge-great" :rowspan="row.span">{{ row.counts.great }}</td>
                        <td class="judge-good" :rowspan="row.span">{{ row.counts.good }}</td>
                        <td class="judge-miss" :rowspan="row.span">{{ row.counts.miss }}</td>
                    </template>
                </tr>
            </tbody>
            <!-- Break 占 6 行：Perfect 分 2 档，Great 分 3 档 -->
            <tbody v-if="totals.break" class="break-rows">
                <tr>
                    <td rowspan="6">Break</td>
                    <td rowspan="6" class="judge-cp">{{ breaks.criticalPerfect }}</td>
                    <td rowspan="3" class="judge-perfect">
                        <small>75%</small>
                        {{ breaks.perfect75 }}
                    </td>
                    <td rowspan="2" class="judge-great">
                        <small>80%</small>
                        {{ breaks.great80 }}
                    </td>
                    <td rowspan="6" class="judge-good">{{ breaks.good }}</td>
                    <td rowspan="6" class="judge-miss">{{ breaks.miss }}</td>
                </tr>
                <tr></tr>
                <tr>
                    <td rowspan="2" class="judge-great">
                        <small>60%</small>
                        {{ breaks.great60 }}
                    </td>
                </tr>
                <tr>
                    <td rowspan="3" class="judge-perfect">
                        <small>50%</small>
                        {{ breaks.perfect50 }}
                    </td>
                </tr>
                <tr>
                    <td rowspan="2" class="judge-great">
                        <small>50%</small>
                        {{ breaks.great50 }}
                    </td>
                </tr>
                <tr></tr>
            </tbody>
        </table>
    </div>
</template>

<script setup lang="ts">
    import { computed } from "vue";
    import type {
        BreakJudgements,
        JudgementCounts,
        NormalJudgements,
        NoteTotals,
    } from "@core/chart/judgement";

    const props = defineProps<{
        totals: NoteTotals;
        normal: NormalJudgements;
        breaks: BreakJudgements;
    }>();

    interface NormalRow {
        name: string;
        perfect: number;
        /** 为空时，这一行的 Great / Good / Miss 并入上一行 */
        counts?: JudgementCounts;
        span?: number;
    }

    const normalRows = computed(() => {
        const { tap, touch, hold, slide } = props.totals;
        const { tap: merged, hold: holds, slide: slides } = props.normal;
        const rows: NormalRow[] = [];
        // Tap 与 Touch 分值相同，失误合并显示；Perfect 按物量比例分摊失误后得出
        const lost = merged.great + merged.good + merged.miss;
        const touchLost = Math.round((lost * touch) / (tap + touch || 1));
        const tapPerfect = tap - (lost - touchLost);
        const touchPerfect = touch - touchLost;
        if (tap) {
            rows.push({
                name: "Tap",
                perfect: tapPerfect,
                counts: merged,
                span: touch ? 2 : 1,
            });
        }
        if (touch) {
            rows.push({
                name: "Touch",
                perfect: touchPerfect,
                counts: tap ? undefined : merged,
            });
        }
        if (hold) rows.push({ name: "Hold", perfect: holds.perfect, counts: holds });
        if (slide) rows.push({ name: "Slide", perfect: slides.perfect, counts: slides });
        return rows;
    });
</script>

<style scoped>
    .distribution-table {
        overflow-x: auto;
        margin-bottom: 1rem;
    }

    table {
        width: 100%;
        border-collapse: collapse;
        font-size: 0.85rem;
        table-layout: fixed;
    }

    th,
    td {
        padding: 0.5rem 0.25rem;
        text-align: center;
        vertical-align: middle;
        border: 1px solid rgba(var(--mdui-color-outline), 0.3);
    }

    th {
        background: rgba(var(--mdui-color-surface-variant), 0.3);
        font-weight: 600;
    }

    @media (max-width: 599px) {
        table {
            font-size: 0.8rem;
        }

        th,
        td {
            padding: 0.5rem 0;
        }

        th {
            font-size: 0.7rem;
        }
    }

    .break-rows tr {
        height: 1.2rem;
    }

    small {
        opacity: 0.6;
    }

    .judge-cp {
        background: rgba(255, 193, 7, 0.3);
    }

    .judge-perfect {
        background: rgba(255, 152, 0, 0.3);
    }

    .judge-great {
        background: rgba(233, 30, 99, 0.2);
    }

    .judge-good {
        background: rgba(76, 175, 80, 0.2);
    }

    .judge-miss {
        background: rgba(158, 158, 158, 0.3);
    }
</style>
