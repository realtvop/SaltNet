/**
 * Music Data Module
 * Provides music and chart data from SaltMeta with persistent caching.
 *
 * One SaltMeta document holds every server's data. It is kept as downloaded, and the list of the
 * server in use is converted from it on demand.
 */

import localForage from "localforage";
import { computed, reactive, ref, shallowReactive } from "vue";
import type {
    CachedMusicData,
    GameServer,
    MusicMetadataState,
    SavedMusicList,
    ServerVersions,
} from "@core/music/type";
import type { SaltMetaMusicMetadataNextCompacted } from "@core/music/saltmeta";
import { restoreCachedMusicData } from "@core/music/cache";
import { buildSaltMetaMusicList, getServerVersions } from "@core/music/fetch";
import { MUSIC_SEARCH_INDEX_VERSION } from "@core/music/search";
import { DEFAULT_GAME_SERVER } from "@core/music/type";
import MusicSort from "@core/music/sort.json";
import { fetchMusicSource } from "./musicApi";

interface MusicSource {
    compacted: SaltMetaMusicMetadataNextCompacted;
    updatedAt: number;
}

interface LoadedMusicData {
    music: SavedMusicList;
    metadata: MusicMetadataState | null;
    updatedAt: number | null;
}

// The converted list of the server last started with, so that starting up needs no conversion.
const MUSIC_CACHE_KEY = "saltnet_music_cache_saltmeta_next_cn_v4";
const MUSIC_SOURCE_KEY = "saltnet_music_source_saltmeta_next_v1";

let source: MusicSource | null = null;
let refreshPromise: Promise<void> | null = null;
const loaded = shallowReactive(new Map<GameServer, LoadedMusicData>());
const pending = new Map<GameServer, Promise<SavedMusicList | null>>();

/** The server whose data the whole app shows. Only `stores/gameServer` sets it. */
export const musicServer = ref<GameServer>(DEFAULT_GAME_SERVER);
export const serverVersions = reactive<ServerVersions>({});

const activeData = computed(() => loaded.get(musicServer.value) ?? null);
export const maimaiVersions = computed(
    () => activeData.value?.metadata?.cnVersions.map(version => version.name) ?? []
);
export const chartMetadataUpdatedAt = computed(() => activeData.value?.updatedAt ?? null);
export const isMusicDataLoading = ref<boolean>(true);

async function readStorage<T>(key: string): Promise<T | null> {
    try {
        return await localForage.getItem<T>(key);
    } catch (error) {
        console.error("Failed to load music cache:", error);
        return null;
    }
}

async function writeStorage(key: string, value: unknown): Promise<void> {
    try {
        await localForage.setItem(key, value);
    } catch (error) {
        console.error("Failed to save music cache:", error);
    }
}

function saveListCache(server: GameServer, data: LoadedMusicData): void {
    const updatedAt = data.updatedAt ?? Date.now();
    const cached: CachedMusicData = {
        musicList: data.music.musicList,
        chartList: data.music.chartList,
        metadata: data.metadata ?? undefined,
        searchIndexVersion: MUSIC_SEARCH_INDEX_VERSION,
        metadataUpdatedAt: updatedAt,
        region: server,
        serverVersions: { ...serverVersions },
        cachedAt: Date.now(),
    };
    void writeStorage(MUSIC_CACHE_KEY, cached);
}

async function restoreListCache(server: GameServer): Promise<LoadedMusicData | null> {
    const cached = await readStorage<CachedMusicData>(MUSIC_CACHE_KEY);
    if (!cached || cached.region !== server) return null;

    const data: LoadedMusicData = {
        music: restoreCachedMusicData(cached),
        metadata: cached.metadata ?? null,
        updatedAt: cached.metadataUpdatedAt ?? cached.cachedAt ?? null,
    };
    Object.assign(serverVersions, cached.serverVersions);
    if (cached.searchIndexVersion !== MUSIC_SEARCH_INDEX_VERSION) saveListCache(server, data);
    return data;
}

function buildList(server: GameServer, from: MusicSource): LoadedMusicData {
    const { music, metadata } = buildSaltMetaMusicList(from.compacted, {
        server,
        withServers: true,
    });
    return { music, metadata, updatedAt: from.updatedAt };
}

function useSource(next: MusicSource): void {
    source = next;
    Object.assign(serverVersions, getServerVersions(next.compacted));
}

/** Downloads the document and rebuilds the list in use; the other lists are rebuilt when needed. */
async function downloadSource(): Promise<void> {
    const compacted = await fetchMusicSource();
    if (!compacted) return;

    const next = { compacted, updatedAt: Date.now() };
    const server = musicServer.value;
    let data: LoadedMusicData;
    try {
        data = buildList(server, next);
        useSource(next);
    } catch (error) {
        console.error("Error converting SaltMeta music list:", error);
        return;
    }
    loaded.clear();
    loaded.set(server, data);
    saveListCache(server, data);
    void writeStorage(MUSIC_SOURCE_KEY, next);
}

async function ensureSource(): Promise<MusicSource | null> {
    if (source) return source;
    const stored = await readStorage<MusicSource>(MUSIC_SOURCE_KEY);
    if (source) return source;
    if (stored) {
        try {
            useSource(stored);
            return source;
        } catch (error) {
            console.error("Failed to read the stored SaltMeta document:", error);
        }
    }
    await refreshSource();
    return source;
}

function refreshSource(): Promise<void> {
    refreshPromise ??= downloadSource().finally(() => {
        refreshPromise = null;
    });
    return refreshPromise;
}

async function loadList(server: GameServer): Promise<SavedMusicList | null> {
    const cached = await restoreListCache(server);
    // A refresh may have finished in the meantime, and its list is newer.
    const refreshed = loaded.get(server);
    if (refreshed) return refreshed.music;
    if (cached) {
        loaded.set(server, cached);
        return cached.music;
    }

    const from = await ensureSource();
    const built = loaded.get(server);
    if (built) return built.music;
    if (!from) return null;

    const data = buildList(server, from);
    loaded.set(server, data);
    return data.music;
}

/**
 * Get music data asynchronously
 * This ensures data is loaded before returning
 */
export async function getMusicInfoAsync(
    server: GameServer = musicServer.value
): Promise<SavedMusicList | null> {
    const ready = loaded.get(server);
    if (ready) {
        isMusicDataLoading.value = false;
        return ready.music;
    }

    let promise = pending.get(server);
    if (!promise) {
        promise = loadList(server).finally(() => pending.delete(server));
        pending.set(server, promise);
    }
    if (server === musicServer.value) isMusicDataLoading.value = true;
    try {
        return await promise;
    } finally {
        if (server === musicServer.value) isMusicDataLoading.value = false;
    }
}

/**
 * Get music data synchronously (returns null if not yet loaded)
 */
export function getMusicInfoSync(server: GameServer = musicServer.value): SavedMusicList | null {
    return loaded.get(server)?.music ?? null;
}

/**
 * Initialize music data loading
 * Call this on app startup to begin loading data
 */
export async function initializeMusicData(): Promise<void> {
    await getMusicInfoAsync();
    refreshMusicData().catch(() => {
        // Refresh failures keep the current in-memory/cache data.
    });
}

/**
 * Force refresh music data from API
 */
export async function refreshMusicData(): Promise<SavedMusicList | null> {
    await refreshSource();
    return getMusicInfoAsync();
}

// Re-export utilities
export { MusicSort };
