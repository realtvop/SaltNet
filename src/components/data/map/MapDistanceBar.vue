<script setup lang="ts">
    import type { MapProgress } from "@core/map/progress";
    import type { MapArea } from "@core/map/type";
    import { getMapDistancePercent } from "@core/map/progress";
    import { computed } from "vue";

    /** The area drawn to scale: a mark at each reward's distance, filled up to the player's. */
    const props = defineProps<{ area: MapArea; progress: MapProgress | null }>();

    const fill = computed(() => props.progress?.percent ?? null);
    const marks = computed(() => {
        const progress = props.progress;
        return props.area.rewards.map(reward => ({
            left: getMapDistancePercent(props.area, reward.distance),
            reached: !!progress && (progress.isDone || reward.distance <= progress.distance),
        }));
    });
</script>

<template>
    <div class="map-distance-bar">
        <div v-if="fill !== null" class="map-distance-fill" :style="{ width: `${fill}%` }" />
        <span
            v-for="(mark, index) in marks"
            :key="index"
            class="map-distance-mark"
            :class="{ reached: mark.reached }"
            :style="{ left: `${mark.left}%` }"
        />
    </div>
</template>

<style scoped>
    .map-distance-bar {
        position: relative;
        height: 4px;
        margin: 6px 1px;
        border-radius: 2px;
        background: rgb(var(--mdui-color-surface-container-highest));
    }

    .map-distance-fill {
        position: absolute;
        inset: 0 auto 0 0;
        border-radius: 2px;
        background: rgb(var(--mdui-color-primary));
    }

    .map-distance-mark {
        position: absolute;
        top: -4px;
        width: 2px;
        height: 12px;
        margin-left: -1px;
        border-radius: 1px;
        background: rgb(var(--mdui-color-outline));
    }

    .map-distance-mark.reached {
        background: rgb(var(--mdui-color-primary));
    }
</style>
