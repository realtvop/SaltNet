<script setup lang="ts">
    import type { MapListItem, MapProgressFilter } from "@core/map/progress";
    import { formatMapDistance, getMapEndDistance, groupMaps } from "@core/map/progress";
    import { computed, onMounted, ref } from "vue";
    import { useShared } from "@/components/app/shared";
    import {
        isMapDataLoading,
        loadMapAreas,
        MAP_REWARD_ICONS,
        mapAreas,
        useMapRewardName,
    } from ".";
    import MapBanner from "./MapBanner.vue";
    import MapInfo from "./MapInfo.vue";

    const props = defineProps<{
        filter: MapProgressFilter;
        query: string;
    }>();

    const shared = useShared();
    const rewardName = useMapRewardName();
    const groups = computed(() =>
        groupMaps(mapAreas.value, shared.users[0]?.data?.maps, {
            filter: props.filter,
            query: props.query,
            rewardName: rewardName.value,
        })
    );
    const mapInfoDialog = ref<{ open: boolean; item: MapListItem | null }>({
        open: false,
        item: null,
    });

    function openMapInfo(item: MapListItem): void {
        mapInfoDialog.value = { open: true, item };
    }

    onMounted(() => {
        void loadMapAreas();
    });
</script>

<template>
    <div v-if="isMapDataLoading && !mapAreas.length" class="map-state">
        <mdui-circular-progress />
    </div>
    <div v-else class="map-groups">
        <section v-for="group in groups" :key="group.islandId">
            <h3 class="map-group-title">
                {{ group.name }}
            </h3>
            <div class="map-grid">
                <mdui-card
                    v-for="item in group.items"
                    :key="item.area.id"
                    :variant="item.progress?.isDone ? 'filled' : 'outlined'"
                    class="map-card"
                    clickable
                    @click="openMapInfo(item)"
                >
                    <map-banner :area-id="item.area.id" :alt="item.area.name" />
                    <div class="map-card-header">
                        <span class="map-name">{{ item.area.name }}</span>
                        <mdui-icon v-if="item.area.isCollabo" name="handshake" class="map-flag" />
                        <mdui-icon
                            v-if="item.area.isInfinity"
                            name="all_inclusive"
                            class="map-flag"
                        />
                        <mdui-icon
                            v-if="item.progress?.isDone"
                            name="check_circle"
                            class="map-flag done"
                        />
                        <span class="map-distance">
                            <template v-if="item.progress">
                                {{ formatMapDistance(item.progress.distance) }} /
                            </template>
                            {{ formatMapDistance(getMapEndDistance(item.area)) }}
                        </span>
                    </div>
                    <mdui-linear-progress
                        v-if="item.progress"
                        :value="item.progress.percent"
                        max="100"
                    />
                    <div v-if="item.progress?.next" class="map-next">
                        <mdui-icon :name="MAP_REWARD_ICONS[item.progress.next.type]" />
                        <span class="map-next-name">{{ rewardName(item.progress.next) }}</span>
                        <span class="map-next-remaining">
                            还差 {{ formatMapDistance(item.progress.remaining) }}
                        </span>
                    </div>
                </mdui-card>
            </div>
        </section>
    </div>

    <map-info v-model:open="mapInfoDialog.open" :item="mapInfoDialog.item" />
</template>

<style scoped>
    .map-state {
        min-height: 40vh;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 16px;
        color: rgb(var(--mdui-color-on-surface-variant));
    }

    .map-group-title {
        margin: 20px 0 10px;
        font-size: 0.95rem;
        font-weight: 500;
        color: rgb(var(--mdui-color-on-surface-variant));
    }

    .map-grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
        gap: 16px;
    }

    .map-card {
        display: flex;
        flex-direction: column;
        gap: 10px;
        padding: 12px;
        min-width: 0;
    }

    .map-card-header {
        display: flex;
        align-items: center;
        gap: 6px;
        min-width: 0;
    }

    .map-name {
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        font-size: 1rem;
        font-weight: 600;
    }

    .map-flag {
        flex-shrink: 0;
        font-size: 1.1rem;
        color: rgb(var(--mdui-color-on-surface-variant));
    }

    .map-flag.done {
        color: rgb(var(--mdui-color-primary));
    }

    .map-distance {
        margin-left: auto;
        padding-left: 8px;
        flex-shrink: 0;
        color: rgb(var(--mdui-color-on-surface-variant));
        font-size: 0.85rem;
        font-variant-numeric: tabular-nums;
    }

    .map-next {
        display: flex;
        align-items: center;
        gap: 6px;
        min-width: 0;
        color: rgb(var(--mdui-color-on-surface-variant));
        font-size: 0.85rem;
    }

    .map-next mdui-icon {
        flex-shrink: 0;
        font-size: 1.1rem;
    }

    .map-next-name {
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }

    .map-next-remaining {
        margin-left: auto;
        padding-left: 8px;
        flex-shrink: 0;
        font-variant-numeric: tabular-nums;
    }
</style>
