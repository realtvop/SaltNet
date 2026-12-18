<script setup lang="ts">
    import type { MapProgress } from "@core/map/progress";
    import type { MapArea } from "@core/map/type";
    import { getRewardMarkPercent } from "@core/map/progress";
    import { computed } from "vue";

    const props = defineProps<{ area: MapArea; progress: MapProgress | null }>();

    const marks = computed(() => {
        const rewards = props.area.rewards;
        const progress = props.progress;
        return rewards.map((reward, index) => ({
            left: getRewardMarkPercent(index, rewards.length),
            reached: !!progress && (progress.isDone || reward.distance <= progress.distance),
        }));
    });
</script>

<template>
    <div class="map-progress-bar">
        <div v-if="progress" class="map-progress-fill" :style="{ width: `${progress.percent}%` }" />
        <span
            v-for="(mark, index) in marks"
            :key="index"
            class="map-progress-mark"
            :class="{ reached: mark.reached }"
            :style="{ left: `${mark.left}%` }"
        />
    </div>
</template>

<style scoped>
    .map-progress-bar {
        position: relative;
        height: 8px;
        margin: 0 2px;
        border-radius: 4px;
        background: rgb(var(--mdui-color-surface-container-highest));
    }

    .map-progress-fill {
        position: absolute;
        inset: 0 auto 0 0;
        border-radius: 4px;
        background: rgb(var(--mdui-color-primary));
    }

    .map-progress-mark {
        position: absolute;
        top: -3px;
        width: 4px;
        height: 14px;
        margin-left: -2px;
        border-radius: 2px;
        background: rgb(var(--mdui-color-outline));
    }

    .map-progress-mark.reached {
        background: rgb(var(--mdui-color-primary));
    }
</style>
