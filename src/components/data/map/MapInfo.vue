<script setup lang="ts">
    import type { Collection, Title } from "@core/collection/type";
    import type { MapListItem } from "@core/map/progress";
    import type { MapReward } from "@core/map/type";
    import type { Chart } from "@core/music/type";
    import { formatMapDistance, getMapEndDistance, getMapVersionName } from "@core/map/progress";
    import { computed, ref } from "vue";
    import { markDialogClosed, markDialogOpen } from "@/components/app/router";
    import { useShared } from "@/components/app/shared";
    import { copyTextToClipboard } from "@/components/app/utils";
    import ChartInfo from "@/components/data/chart/ChartInfo.vue";
    import CollectionCompactCard from "@/components/data/collection/CollectionCompactCard.vue";
    import CollectionInfo from "@/components/data/collection/CollectionInfo.vue";
    import {
        getMapRewardChart,
        getMapRewardCollection,
        getMapRewardImage,
        isMapRewardImageSquare,
        isTitleCollection,
        MAP_REWARD_ICONS,
        MAP_REWARD_LABELS,
        useMapRewardName,
    } from ".";
    import MapBanner from "./MapBanner.vue";
    import MapDistanceBar from "./MapDistanceBar.vue";

    const props = defineProps<{
        open: boolean;
        item: MapListItem | null;
    }>();
    const emit = defineEmits<{ (event: "update:open", value: boolean): void }>();

    const shared = useShared();
    const dialogRef = ref<any>(null);
    const rewardName = useMapRewardName();
    const collectionDialog = ref<{ open: boolean; collection: Collection | null }>({
        open: false,
        collection: null,
    });

    function isReached(reward: MapReward): boolean {
        const progress = props.item?.progress;
        return !!progress && (progress.isDone || reward.distance <= progress.distance);
    }

    interface RewardCard {
        reward: MapReward;
        collection: Collection | null;
        chart: Chart | null;
        title?: Title;
        reached: boolean;
    }

    const rewardCards = computed<RewardCard[]>(() =>
        (props.item?.area.rewards ?? []).map(reward => {
            const collection = getMapRewardCollection(reward, shared.users[0]);
            return {
                reward,
                collection,
                chart: getMapRewardChart(reward),
                title: isTitleCollection(collection) ? collection : undefined,
                reached: isReached(reward),
            };
        })
    );

    const chartDialog = ref<{ open: boolean; chart: Chart | null }>({ open: false, chart: null });

    function openReward(card: RewardCard): void {
        if (card.collection) collectionDialog.value = { open: true, collection: card.collection };
        else if (card.chart) chartDialog.value = { open: true, chart: card.chart };
    }

    function handleClose(event: Event): void {
        markDialogClosed(event);
        emit("update:open", false);
        // The dialog scrolls inside its shadow root, so the next area starts at the top.
        dialogRef.value?.shadowRoot?.querySelector(".body")?.scrollTo(0, 0);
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
            <map-banner :area-id="item.area.id" :alt="item.area.name" class="map-detail-banner" />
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
                    <span>{{ getMapVersionName(item.area) }}</span>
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

            <div class="map-progress">
                <div class="map-distance">
                    <template v-if="item.progress">
                        {{ formatMapDistance(item.progress.distance) }} /
                    </template>
                    {{ formatMapDistance(getMapEndDistance(item.area)) }}
                </div>
                <map-distance-bar :area="item.area" :progress="item.progress" />
            </div>

            <div class="reward-grid">
                <collection-compact-card
                    v-for="(card, index) in rewardCards"
                    :key="index"
                    :name="card.title ? undefined : rewardName(card.reward)"
                    :title="card.title"
                    :image="getMapRewardImage(card.reward)"
                    :square="isMapRewardImageSquare(card.reward)"
                    :icon="MAP_REWARD_ICONS[card.reward.type]"
                    :filled="card.reached"
                    :clickable="!!(card.collection || card.chart)"
                    @click.stop="openReward(card)"
                >
                    <template #meta>
                        <span class="reward-distance">
                            {{ formatMapDistance(card.reward.distance) }}
                        </span>
                        <span class="reward-type">
                            {{ MAP_REWARD_LABELS[card.reward.type] }}
                            <mdui-icon v-if="card.reached" name="check" class="reward-check" />
                        </span>
                    </template>
                </collection-compact-card>
            </div>
        </div>
    </mdui-dialog>

    <collection-info
        v-model:open="collectionDialog.open"
        :collection="collectionDialog.collection"
    />
    <chart-info server="cn" v-model:open="chartDialog.open" :chart="chartDialog.chart" />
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

    .map-detail-banner {
        margin-bottom: 16px;
    }

    .map-progress {
        display: flex;
        flex-direction: column;
        gap: 8px;
        margin-top: 20px;
    }

    .map-distance {
        text-align: right;
        color: rgb(var(--mdui-color-on-surface-variant));
        font-size: 0.9rem;
        font-variant-numeric: tabular-nums;
    }

    .reward-grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(170px, 1fr));
        gap: 8px;
        margin-top: 20px;
    }

    .reward-distance {
        font-variant-numeric: tabular-nums;
    }

    .reward-type {
        display: inline-flex;
        align-items: center;
        gap: 2px;
    }

    .reward-check {
        font-size: 1rem;
        color: rgb(var(--mdui-color-primary));
    }

    @media (max-width: 560px) {
        .map-detail {
            padding-inline: 0;
        }

        .reward-grid {
            grid-template-columns: repeat(2, minmax(0, 1fr));
        }
    }
</style>
