<script setup lang="ts">
    import type { MapListItem } from "@core/map/progress";
    import type { MapReward } from "@core/map/type";
    import { formatMapDistance, getMapEndDistance, getMapIslandName } from "@core/map/progress";
    import { ref } from "vue";
    import { markDialogClosed, markDialogOpen } from "@/components/app/router";
    import { useShared } from "@/components/app/shared";
    import { copyTextToClipboard } from "@/components/app/utils";
    import { MAP_REWARD_ICONS, MAP_REWARD_LABELS, useMapRewardName } from ".";
    import MapProgressBar from "./MapProgressBar.vue";

    const props = defineProps<{
        open: boolean;
        item: MapListItem | null;
    }>();
    const emit = defineEmits<{ (event: "update:open", value: boolean): void }>();

    const shared = useShared();
    const dialogRef = ref<any>(null);
    const rewardName = useMapRewardName();

    function isReached(reward: MapReward): boolean {
        const progress = props.item?.progress;
        return !!progress && (progress.isDone || reward.distance <= progress.distance);
    }

    function handleClose(event: Event): void {
        markDialogClosed(event);
        emit("update:open", false);
        if (dialogRef.value) dialogRef.value.scrollTop = 0;
    }
</script>

<template>
    <mdui-dialog
        ref="dialogRef"
        close-on-esc
        close-on-overlay-click
        :open="open"
        :fullscreen="shared.isSmallScreen"
        @open.self="markDialogOpen"
        @close.self="handleClose"
    >
        <mdui-top-app-bar slot="header">
            <mdui-button-icon
                :icon="shared.isSmallScreen ? 'arrow_back' : 'close'"
                @click="dialogRef.open = false"
            />
            <mdui-top-app-bar-title
                class="dialog-title"
                @click="copyTextToClipboard(item?.area.name ?? '')"
            >
                {{ item?.area.name ?? "区域详情" }}
            </mdui-top-app-bar-title>
        </mdui-top-app-bar>

        <div v-if="item" class="map-detail">
            <div class="map-summary">
                <div
                    class="map-info-item clickable"
                    @click="copyTextToClipboard(item.area.id.toString())"
                >
                    <mdui-icon name="numbers" class="info-icon" />
                    <span>{{ item.area.id }}</span>
                </div>
                <div class="map-info-item">
                    <mdui-icon name="category" class="info-icon" />
                    <span>{{ getMapIslandName(item.area.islandId) }}</span>
                </div>
                <div v-if="item.area.isCollabo" class="map-info-item">
                    <mdui-icon name="handshake" class="info-icon" />
                    <span>联动</span>
                </div>
                <div v-if="item.area.isInfinity" class="map-info-item">
                    <mdui-icon name="all_inclusive" class="info-icon" />
                    <span>无限</span>
                </div>
            </div>

            <div class="map-distance">
                <template v-if="item.progress">
                    {{ formatMapDistance(item.progress.distance) }} /
                </template>
                {{ formatMapDistance(getMapEndDistance(item.area)) }}
            </div>
            <map-progress-bar :area="item.area" :progress="item.progress" />

            <div class="reward-list">
                <div
                    v-for="(reward, index) in item.area.rewards"
                    :key="index"
                    class="reward-row"
                    :class="{ pending: item.progress && !isReached(reward) }"
                >
                    <span class="reward-distance">{{ formatMapDistance(reward.distance) }}</span>
                    <mdui-icon :name="MAP_REWARD_ICONS[reward.type]" class="reward-icon" />
                    <span class="reward-type">{{ MAP_REWARD_LABELS[reward.type] }}</span>
                    <span class="reward-name">{{ rewardName(reward) }}</span>
                    <mdui-icon v-if="isReached(reward)" name="check" class="reward-check" />
                </div>
            </div>
        </div>
    </mdui-dialog>
</template>

<style scoped>
    .dialog-title {
        cursor: pointer;
    }

    .map-detail {
        width: min(640px, 100%);
        margin: 0 auto;
        padding: 4px 2px 16px;
        box-sizing: border-box;
    }

    .map-summary {
        display: flex;
        flex-wrap: wrap;
        gap: 8px 20px;
    }

    .map-info-item {
        display: flex;
        align-items: center;
        gap: 8px;
        color: rgb(var(--mdui-color-on-surface-variant));
        font-size: 0.95rem;
    }

    .map-info-item.clickable {
        cursor: pointer;
    }

    .map-info-item.clickable:hover {
        color: rgb(var(--mdui-color-primary));
    }

    .info-icon {
        color: rgb(var(--mdui-color-primary));
        font-size: 1.25rem;
    }

    .map-distance {
        margin: 20px 0 10px;
        text-align: right;
        color: rgb(var(--mdui-color-on-surface-variant));
        font-size: 0.9rem;
    }

    .reward-list {
        margin-top: 16px;
    }

    .reward-row {
        display: grid;
        grid-template-columns: 5.5rem 1.25rem 4.5rem minmax(0, 1fr) 1.25rem;
        align-items: center;
        gap: 8px;
        padding: 8px 0;
        border-top: 1px solid rgb(var(--mdui-color-outline-variant));
        color: rgb(var(--mdui-color-on-surface));
        font-size: 0.9rem;
    }

    .reward-row.pending {
        color: rgb(var(--mdui-color-on-surface-variant));
    }

    .reward-distance {
        text-align: right;
        font-variant-numeric: tabular-nums;
    }

    .reward-icon,
    .reward-check {
        font-size: 1.15rem;
    }

    .reward-check {
        color: rgb(var(--mdui-color-primary));
    }

    .reward-type {
        color: rgb(var(--mdui-color-on-surface-variant));
        font-size: 0.75rem;
    }

    .reward-name {
        overflow-wrap: anywhere;
    }

    @media (max-width: 560px) {
        .map-detail {
            padding-inline: 0;
        }

        .reward-row {
            grid-template-columns: 4.5rem 1.25rem 3.75rem minmax(0, 1fr) 1.25rem;
            gap: 6px;
            font-size: 0.85rem;
        }
    }
</style>
