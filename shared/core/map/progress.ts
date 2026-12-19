import type { UserMap } from "../user/inGame";
import type { MapArea, MapReward } from "./type";
import { createTextSearch } from "../collection/search";

/**
 * The CN version names, as the game's musicVersion table gives them. Areas sit on one island per
 * version; the PLUS halves shared their CN version up to PRiSM PLUS, which was released as its own
 * 舞萌DX 2026 on the PRiSM island, so it gets its own key.
 */
const VERSION_NAMES: Record<number, string> = {
    1: "舞萌DX",
    10: "舞萌DX 2021",
    20: "舞萌DX 2022",
    30: "舞萌DX 2023",
    40: "舞萌DX 2024",
    50: "舞萌DX 2025",
    55: "舞萌DX 2026",
    60: "舞萌DX 2027",
};

const PRISM_ISLAND = 50;
const PRISM_PLUS = 55;

/** The CN version an area belongs to: its island, with PRiSM PLUS areas (IDs 55xxxx) apart. */
export function getMapVersion(area: Pick<MapArea, "id" | "islandId">): number {
    return area.islandId === PRISM_ISLAND && Math.floor(area.id / 10000) === PRISM_PLUS
        ? PRISM_PLUS
        : area.islandId;
}

export function getMapVersionName(area: Pick<MapArea, "id" | "islandId">): string {
    return VERSION_NAMES[getMapVersion(area)] ?? "其他";
}

export interface MapProgress {
    area: MapArea;
    distance: number;
    /** The distance of the last reward. */
    endDistance: number;
    /** How many rewards the distance has reached. */
    obtained: number;
    next: MapReward | null;
    /** Meters left to the next reward, 0 when there is none. */
    remaining: number;
    isDone: boolean;
    /** The distance as a share of the whole area, from 0 to 100; 100 once done. */
    percent: number;
}

/** The distance of an area's last reward. */
export function getMapEndDistance(area: MapArea): number {
    return area.rewards.at(-1)?.distance ?? 0;
}

/** Where a distance sits along the whole area, in percent, for a bar drawn to scale. */
export function getMapDistancePercent(area: MapArea, distance: number): number {
    const end = getMapEndDistance(area);
    if (end <= 0) return 100;
    return Math.min(100, Math.max(0, (distance / end) * 100));
}

export function getMapProgress(area: MapArea, userMap: UserMap): MapProgress {
    const rewards = area.rewards;
    const distance = Math.max(0, userMap.distance);
    const endDistance = getMapEndDistance(area);
    const nextIndex = rewards.findIndex(reward => reward.distance > distance);
    const next = nextIndex < 0 ? null : rewards[nextIndex];
    const isDone = next === null || userMap.isComplete;

    const percent = isDone ? 100 : getMapDistancePercent(area, distance);

    return {
        area,
        distance,
        endDistance,
        obtained: nextIndex < 0 ? rewards.length : nextIndex,
        next: isDone ? null : next,
        remaining: next && !isDone ? next.distance - distance : 0,
        isDone,
        percent,
    };
}

/**
 * An area is shown once the player has run in it: with distance or a clear. `isLock` is left
 * alone: the client sets it again at each login, also on collab areas whose event is not open,
 * such as old ones the player finished long ago.
 */
export function isMapStarted(userMap: UserMap): boolean {
    return userMap.distance > 0 || userMap.isClear || userMap.isComplete;
}

export type MapProgressFilter = "all" | "running" | "done";

/** An area in the list, with the player's progress, or null when there is no user area data. */
export interface MapListItem {
    area: MapArea;
    progress: MapProgress | null;
}

export interface MapGroup {
    /** The CN version, as {@link getMapVersion} gives it. */
    version: number;
    name: string;
    items: MapListItem[];
}

export interface MapListQuery {
    /** Applies only when there is user area data. */
    filter?: MapProgressFilter;
    query?: string;
    /** The name a reward is searched by; defaults to its name in the data table. */
    rewardName?: (reward: MapReward) => string;
}

/** Whether the user has area data from the game to show progress from. */
export function hasMapData(userMaps: readonly UserMap[] | null | undefined): boolean {
    return (userMaps?.length ?? 0) > 0;
}

/**
 * The areas to list, grouped by version (newest first) and sorted newest first within a group.
 * With user area data, only the started areas the catalog knows, with their progress; without
 * it, every area in the catalog, without progress.
 */
export function groupMaps(
    areas: readonly MapArea[],
    userMaps: readonly UserMap[] | null | undefined,
    { filter = "all", query = "", rewardName = reward => reward.name }: MapListQuery = {}
): MapGroup[] {
    const search = query.trim() ? createTextSearch(query) : null;
    const matches = (area: MapArea) =>
        !search ||
        search.matchesName(area.name) ||
        area.rewards.some(reward => search.matchesName(rewardName(reward)));

    let items: MapListItem[];
    if (hasMapData(userMaps)) {
        const areasById = new Map(areas.map(area => [area.id, area]));
        items = [];
        for (const userMap of userMaps ?? []) {
            const area = areasById.get(userMap.mapId);
            if (!area || !isMapStarted(userMap)) continue;
            const progress = getMapProgress(area, userMap);
            if (filter === "running" && progress.isDone) continue;
            if (filter === "done" && !progress.isDone) continue;
            items.push({ area, progress });
        }
    } else {
        items = areas.map(area => ({ area, progress: null }));
    }

    const groups = new Map<number, MapListItem[]>();
    for (const item of items) {
        if (!matches(item.area)) continue;
        const version = getMapVersion(item.area);
        const group = groups.get(version) ?? [];
        group.push(item);
        groups.set(version, group);
    }

    return [...groups.entries()]
        .sort(([a], [b]) => b - a)
        .map(([version, groupItems]) => ({
            version,
            name: VERSION_NAMES[version] ?? "其他",
            items: groupItems.sort((a, b) => b.area.id - a.area.id),
        }));
}

/** Meters as kilometers, with fewer decimals the longer the distance: 0.05 km, 12.5 km, 630 km. */
export function formatMapDistance(meters: number): string {
    const m = Math.max(0, Math.floor(meters));
    if (m >= 100_000) return `${Math.floor(m / 1000).toLocaleString("en-US")} km`;
    // Count in whole steps of the last digit shown, so no floating-point product is floored.
    const step = m >= 10_000 ? 100 : m >= 1000 ? 10 : 1;
    return `${(Math.floor(m / step) / (1000 / step)).toString()} km`;
}
