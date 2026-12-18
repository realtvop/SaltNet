import type { UserMap } from "../user/inGame";
import type { MapArea, MapReward } from "./type";

const ISLAND_NAMES: Record<number, string> = {
    1: "舞萌DX",
    10: "舞萌DX 2021",
    20: "舞萌DX 2022",
    30: "舞萌DX 2023",
    40: "舞萌DX 2024",
    50: "舞萌DX 2025",
    60: "舞萌DX 2026",
};

export function getMapIslandName(islandId: number): string {
    return ISLAND_NAMES[islandId] ?? "其他";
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
    /**
     * Progress along a bar whose reward marks are evenly spaced, from 0 to 100: mark `i` of `n`
     * sits at `i / (n - 1)`, and between two marks the distance is interpolated.
     */
    percent: number;
}

export function getRewardMarkPercent(index: number, count: number): number {
    return count <= 1 ? 100 : (index / (count - 1)) * 100;
}

/** The distance of an area's last reward. */
export function getMapEndDistance(area: MapArea): number {
    return area.rewards.at(-1)?.distance ?? 0;
}

export function getMapProgress(area: MapArea, userMap: UserMap): MapProgress {
    const rewards = area.rewards;
    const distance = Math.max(0, userMap.distance);
    const endDistance = getMapEndDistance(area);
    const nextIndex = rewards.findIndex(reward => reward.distance > distance);
    const next = nextIndex < 0 ? null : rewards[nextIndex];
    const isDone = next === null || userMap.isComplete;

    let percent = 100;
    if (next && !isDone) {
        if (rewards.length === 1) {
            percent = (distance / next.distance) * 100;
        } else if (nextIndex === 0) {
            percent = 0;
        } else {
            const previous = rewards[nextIndex - 1].distance;
            const between = (distance - previous) / (next.distance - previous);
            percent = ((nextIndex - 1 + between) / (rewards.length - 1)) * 100;
        }
    }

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

/** An area is shown once the player has run in it: unlocked, and with distance or a clear. */
export function isMapStarted(userMap: UserMap): boolean {
    return !userMap.isLock && (userMap.distance > 0 || userMap.isClear || userMap.isComplete);
}

export type MapProgressFilter = "all" | "running" | "done";

/** An area in the list, with the player's progress, or null when there is no user area data. */
export interface MapListItem {
    area: MapArea;
    progress: MapProgress | null;
}

export interface MapGroup {
    islandId: number;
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
    const needle = query.trim().toLowerCase();
    const matches = (area: MapArea) =>
        !needle ||
        area.name.toLowerCase().includes(needle) ||
        area.rewards.some(reward => rewardName(reward).toLowerCase().includes(needle));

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
        const group = groups.get(item.area.islandId) ?? [];
        group.push(item);
        groups.set(item.area.islandId, group);
    }

    return [...groups.entries()]
        .sort(([a], [b]) => b - a)
        .map(([islandId, groupItems]) => ({
            islandId,
            name: getMapIslandName(islandId),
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
