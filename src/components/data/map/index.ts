/**
 * Area (map) run progress: the area list from the repository's static data, loaded on first use
 * so it stays out of the main bundle, and the names the page shows for rewards.
 */

import type { MapArea, MapReward, MapRewardType } from "@core/map/type";
import type { SavedMusicList } from "@core/music/type";
import { computed, ref, shallowRef } from "vue";
import { frames, icons, plates, titles } from "@/components/data/collection";
import { getMusicInfoAsync } from "@/components/data/music";

export const mapAreas = shallowRef<MapArea[]>([]);
export const isMapDataLoading = ref(false);
let loading: Promise<void> | null = null;

export function loadMapAreas(): Promise<void> {
    loading ??= (async () => {
        isMapDataLoading.value = true;
        try {
            const catalog = await import("@core/map/maps.json");
            mapAreas.value = (catalog.default as { maps: MapArea[] }).maps;
        } catch (error) {
            loading = null;
            console.error("Failed to load area data:", error);
        } finally {
            isMapDataLoading.value = false;
        }
    })();
    return loading;
}

export const MAP_REWARD_ICONS: Record<MapRewardType, string> = {
    character: "face",
    music: "music_note",
    task_music: "queue_music",
    challenge: "local_fire_department",
    nameplate: "badge",
    frame: "image",
    title: "label",
    icon: "account_circle",
    present: "redeem",
    gate: "door_front",
    key: "key",
};

export const MAP_REWARD_LABELS: Record<MapRewardType, string> = {
    character: "旅行伙伴",
    music: "乐曲",
    task_music: "任务乐曲",
    challenge: "完美挑战",
    nameplate: "姓名框",
    frame: "背景",
    title: "称号",
    icon: "头像",
    present: "礼物",
    gate: "门",
    key: "钥匙",
};

const musicList = shallowRef<SavedMusicList["musicList"] | null>(null);
let musicRequested = false;

function byId(list: readonly { id: number; name: string }[]): Map<number, string> {
    return new Map(list.map(item => [item.id, item.name]));
}

/**
 * The name shown for a reward: the LXNS name of a title, plate, frame or icon and the song title
 * of a song or challenge when those are loaded, otherwise the name in the game's data table.
 */
export function useMapRewardName() {
    if (!musicRequested) {
        musicRequested = true;
        void getMusicInfoAsync().then(data => {
            musicList.value = data?.musicList ?? null;
            // Ask again next time when the song list could not be loaded.
            if (!data) musicRequested = false;
        });
    }
    const names = computed(() => ({
        title: byId(titles),
        nameplate: byId(plates),
        frame: byId(frames),
        icon: byId(icons),
    }));

    return computed(() => (reward: MapReward): string => {
        if (reward.id === undefined) return reward.name;
        switch (reward.type) {
            case "title":
            case "nameplate":
            case "frame":
            case "icon":
                return names.value[reward.type].get(reward.id) ?? reward.name;
            case "music":
            case "task_music":
            case "challenge":
                return musicList.value?.[reward.id]?.info.title ?? reward.name;
            default:
                return reward.name;
        }
    });
}
