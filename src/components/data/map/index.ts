/**
 * Area (map) run progress: the area list from the repository's static data, loaded on first use
 * so it stays out of the main bundle, and the names the page shows for rewards.
 */

import type { Collection, Title } from "@core/collection/type";
import type { MapArea, MapReward, MapRewardType } from "@core/map/type";
import type { Chart, SavedMusicList } from "@core/music/type";
import type { User } from "@core/user/type";
import { toCharacterCollection } from "@core/collection/ownership";
import { computed, ref, shallowRef } from "vue";
import { characters, frames, icons, plates, titles } from "@/components/data/collection";
import { getMusicInfoAsync } from "@/components/data/music";
import { getCollectionImageURL, getCoverURL } from "@/components/integrations/assets";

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
    task_music: "课题曲",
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
        void getMusicInfoAsync("cn").then(data => {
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

const COLLECTION_IMAGE_KINDS: Partial<Record<MapRewardType, string>> = {
    character: "character",
    nameplate: "plate",
    frame: "frame",
    icon: "icon",
};

/** The picture of a reward: the collection image, or the song cover of a song or challenge. */
export function getMapRewardImage(reward: MapReward): string | undefined {
    if (reward.id === undefined) return undefined;
    const kind = COLLECTION_IMAGE_KINDS[reward.type];
    if (kind) return getCollectionImageURL(kind, reward.id);
    if (reward.type === "music" || reward.type === "task_music" || reward.type === "challenge") {
        return getCoverURL(reward.id);
    }
    return undefined;
}

/** Whether the reward's picture is square (an icon, a travel partner or a song cover). */
export function isMapRewardImageSquare(reward: MapReward): boolean {
    return reward.type !== "nameplate" && reward.type !== "frame";
}

/**
 * The collection a reward gives, so its card can open the collection's dialog. Titles, plates,
 * frames and icons come from the loaded LXNS data and are null until it is loaded.
 */
export function getMapRewardCollection(
    reward: MapReward,
    user: User | null | undefined
): Collection | null {
    const id = reward.id;
    if (id === undefined) return null;
    switch (reward.type) {
        case "title":
            return titles.find(item => item.id === id) ?? null;
        case "nameplate":
            return plates.find(item => item.id === id) ?? null;
        case "frame":
            return frames.find(item => item.id === id) ?? null;
        case "icon":
            return icons.find(item => item.id === id) ?? null;
        case "character": {
            const character = characters.find(item => item.id === id);
            return character ? toCharacterCollection(character, user) : null;
        }
        default:
            return null;
    }
}

/** The song's highest chart (Re:MASTER, else MASTER, …) for a song or challenge reward. */
export function getMapRewardChart(reward: MapReward): Chart | null {
    if (reward.id === undefined) return null;
    if (reward.type !== "music" && reward.type !== "task_music" && reward.type !== "challenge") {
        return null;
    }
    const charts = musicList.value?.[reward.id]?.charts ?? [];
    let highest: Chart | null = null;
    for (const chart of charts) {
        // Grade 10 is a UTAGE chart, which is not a difficulty step.
        if (chart.info.grade === 10) continue;
        if (!highest || chart.info.grade > highest.info.grade) highest = chart;
    }
    return highest;
}

export function isTitleCollection(collection: Collection | null): collection is Title {
    return !!collection && "color" in collection;
}
