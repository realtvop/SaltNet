<template>
    <div v-if="achievement === null" class="distribution-info">请输入 0 至 101 之间的达成率</div>
    <template v-else>
        <div class="distribution-info">
            <template v-if="achievement === target">
                以下组成的达成率均为
                <b>{{ formatAchievement(achievement) }}</b>
            </template>
            <template v-else>
                此谱面打不出
                <b>{{ formatAchievement(target) }}</b>
                ，以下为最接近的达成率
                <b>{{ formatAchievement(achievement) }}</b>
            </template>
            <div class="distribution-note">除 Break 外不区分大小 P，均计入 Perfect</div>
            <div v-if="totals.tap && totals.touch" class="distribution-note">
                Tap 与 Touch 分值相同，Great / Good / Miss 合并显示，Perfect 按物量比例估算
            </div>
        </div>

        <template v-if="selected && normal">
            <JudgementDistributionTable
                :totals="totals"
                :normal="normal"
                :breaks="selected.counts"
            />
            <div class="normal-pager">
                <mdui-button-icon
                    icon="chevron_left"
                    aria-label="上一种普通音符组成"
                    :disabled="normalIndex === 0"
                    @click="normalIndex--"
                ></mdui-button-icon>
                <span>
                    普通音符组成 {{ normalIndex + 1 }} /
                    {{ formatTotal(normalTotal) }}
                </span>
                <mdui-button-icon
                    icon="chevron_right"
                    aria-label="下一种普通音符组成"
                    :disabled="normalIndex + 1 >= normalTotal"
                    @click="nextNormal"
                ></mdui-button-icon>
            </div>
        </template>

        <div v-if="totals.break" class="break-list">
            <div class="break-list-title">
                Break 组成（{{ finished ? "共" : "已列出" }} {{ combinations.length }} 种）
            </div>
            <table>
                <thead>
                    <tr>
                        <th class="judge-cp">CP</th>
                        <th class="judge-perfect">P 75%</th>
                        <th class="judge-perfect">P 50%</th>
                        <th class="judge-great">Gr 80%</th>
                        <th class="judge-great">Gr 60%</th>
                        <th class="judge-great">Gr 50%</th>
                        <th class="judge-good">Good</th>
                        <th class="judge-miss">Miss</th>
                    </tr>
                </thead>
                <tbody>
                    <tr
                        v-for="(combination, index) in combinations"
                        :key="index"
                        tabindex="0"
                        :class="{ selected: index === selectedIndex }"
                        :aria-selected="index === selectedIndex"
                        @click="select(index)"
                        @keydown.enter="select(index)"
                    >
                        <td v-for="name in breakColumns" :key="name">
                            {{ combination.counts[name] }}
                        </td>
                    </tr>
                </tbody>
            </table>
            <mdui-button v-if="!finished" variant="tonal" full-width @click="loadMore">
                加载更多
            </mdui-button>
        </div>
    </template>
</template>

<script setup lang="ts">
    import { computed, ref, shallowRef, watch } from "vue";
    import type { BreakCombination, NormalJudgements, NoteTotals } from "@core/chart/judgement";
    import {
        enumerateBreakJudgements,
        enumerateNormalJudgements,
        findNearestAchievement,
    } from "@core/chart/judgement";
    import JudgementDistributionTable from "./JudgementDistributionTable.vue";

    const props = defineProps<{
        totals: NoteTotals;
        /** 目标达成率，单位 0.0001% */
        target: number;
    }>();

    const BATCH_SIZE = 20;
    const breakColumns = [
        "criticalPerfect",
        "perfect75",
        "perfect50",
        "great80",
        "great60",
        "great50",
        "good",
        "miss",
    ] as const;

    const achievement = ref<number | null>(null);
    const combinations = shallowRef<BreakCombination[]>([]);
    const finished = ref(true);
    const selectedIndex = ref(0);
    const selected = computed(() => combinations.value[selectedIndex.value]);

    const normals = shallowRef<NormalJudgements[]>([]);
    const normalTotal = ref(0);
    const normalIndex = ref(0);
    const normal = computed(() => normals.value[normalIndex.value]);

    // 组成的数量可能极大，用生成器按需计算。breakItems 总是提前取好一项，才知道是否还有更多
    let breakItems: Generator<BreakCombination> | null = null;
    let upcoming: BreakCombination | null = null;
    let normalItems: Generator<NormalJudgements> | null = null;

    function takeBreak(): BreakCombination | null {
        const next = breakItems?.next();
        return next && !next.done ? next.value : null;
    }

    function loadMore() {
        const batch: BreakCombination[] = [];
        while (upcoming && batch.length < BATCH_SIZE) {
            batch.push(upcoming);
            upcoming = takeBreak();
        }
        combinations.value = [...combinations.value, ...batch];
        finished.value = !upcoming;
    }

    function takeNormal() {
        const next = normalItems?.next();
        if (next && !next.done) normals.value = [...normals.value, next.value];
    }

    function select(index: number) {
        selectedIndex.value = index;
        normals.value = [];
        normalIndex.value = 0;
        normalTotal.value = 0;
        normalItems = null;
        const combination = combinations.value[index];
        if (!combination) return;
        const { total, items } = enumerateNormalJudgements(props.totals, combination.normalLoss);
        normalTotal.value = total;
        normalItems = items;
        takeNormal();
    }

    function nextNormal() {
        if (normalIndex.value + 1 >= normals.value.length) takeNormal();
        if (normalIndex.value + 1 < normals.value.length) normalIndex.value++;
    }

    watch(
        () => [props.totals, props.target] as const,
        ([totals, target]) => {
            achievement.value = findNearestAchievement(totals, target);
            combinations.value = [];
            breakItems =
                achievement.value === null
                    ? null
                    : enumerateBreakJudgements(totals, achievement.value);
            upcoming = takeBreak();
            loadMore();
            select(0);
        },
        { immediate: true }
    );

    const formatAchievement = (value: number) => (value / 10000).toFixed(4) + "%";

    function formatTotal(total: number): string {
        if (total < 1e8) return total.toLocaleString("en-US");
        const exponent = Math.floor(Math.log10(total));
        return `约 ${(total / 10 ** exponent).toFixed(1)}×10^${exponent}`;
    }
</script>

<style scoped>
    .distribution-info {
        background: rgba(var(--mdui-color-primary), 0.08);
        border-radius: 8px;
        padding: 1rem;
        margin-bottom: 1rem;
        font-size: 0.9rem;
    }

    .distribution-info b {
        color: rgb(var(--mdui-color-primary));
    }

    .distribution-note {
        margin-top: 0.25rem;
        font-size: 0.8rem;
        opacity: 0.7;
    }

    .normal-pager {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 0.5rem;
        margin-bottom: 1rem;
        font-size: 0.9rem;
    }

    .break-list-title {
        margin-bottom: 0.5rem;
        font-weight: 600;
    }

    .break-list table {
        width: 100%;
        margin-bottom: 1rem;
        border-collapse: collapse;
        table-layout: fixed;
        font-size: 0.8rem;
    }

    .break-list th,
    .break-list td {
        padding: 0.4rem 0.1rem;
        text-align: center;
        border: 1px solid rgba(var(--mdui-color-outline), 0.3);
    }

    @media (max-width: 599px) {
        .break-list th {
            font-size: 0.65rem;
        }
    }

    .break-list tbody tr {
        cursor: pointer;
    }

    .break-list tbody tr.selected {
        background: rgba(var(--mdui-color-primary), 0.2);
        font-weight: 600;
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
