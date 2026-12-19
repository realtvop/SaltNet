import type { Chart } from "@core/music/type";
import type { ChartsSortCached, FavoriteList, User } from "@core/user/type";
import type { NearcadeData } from "../integrations/nearcade/type";

import type { AppSettings } from "./appSettings";
import { normalizeRatingHistory } from "@core/user/ratingHistory";
import localForage from "localforage";
import { defineStore } from "pinia";
import { ref, toRaw, watch } from "vue";
import { ensureUniqueFavoriteUids } from "@/components/data/user/favoriteIdentity";
import {
    ensureUniqueUserUids,
    recoverPendingUserDataImport,
} from "@/components/data/user/scoreHistory";
import { recoverPendingLocalSyncSnapshot } from "@/components/integrations/sync";
import { DEFAULT_APP_SETTINGS, normalizeAppSettings } from "./appSettings";

export type { SongsCardTopRightDisplay } from "./appSettings";

const darkModeMediaQuery = window.matchMedia("(prefers-color-scheme: dark)");

function toStorageValue<T>(value: T): T {
    return JSON.parse(JSON.stringify(toRaw(value))) as T;
}

// MARK: shared
export const useShared = defineStore("shared", () => {
    const users = ref<User[]>([]);
    const favorites = ref<FavoriteList[]>([]);
    const nearcadeData = ref<NearcadeData>({
        currentShopId: null,
        favoriteShopIds: [],
        APIKey: null,
    });
    const chartsSort = ref<ChartsSortCached>({
        identifier: {
            name: null as unknown as string,
            updateTime: null as unknown as number,
            verBuildTime: null as unknown as number,
        },
        charts: null as unknown as Chart[],
    });
    const isUpdated = ref<boolean>(false);
    const isDarkMode = ref<boolean>(darkModeMediaQuery.matches);
    const isSmallScreen = ref<boolean>(window.innerWidth < 560);
    const musicDataLoading = ref<boolean>(false);
    const appSettings = ref<AppSettings>({ ...DEFAULT_APP_SETTINGS });

    const handleScreenSizeChange = () => {
        isSmallScreen.value = window.innerWidth < 560;
    };

    window.addEventListener("resize", handleScreenSizeChange);
    handleScreenSizeChange();

    darkModeMediaQuery.addEventListener("change", event => (isDarkMode.value = !!event.matches));

    const dataLoaded = (async () => {
        try {
            await recoverPendingUserDataImport();
        } catch (err) {
            console.error("Failed to recover pending user data import:", err);
        }
        try {
            await recoverPendingLocalSyncSnapshot();
        } catch (err) {
            console.error("Failed to recover pending sync snapshot:", err);
        }

        try {
            const v = await localForage.getItem<User[]>("users");
            if (Array.isArray(v)) {
                const migratedUsers = ensureUniqueUserUids(v).map(user => {
                    const hasValidInGameId =
                        typeof user.inGame?.id === "number" &&
                        Number.isFinite(user.inGame.id) &&
                        user.inGame.id.toString().length === 8;

                    const migratedInGame = {
                        ...user.inGame,
                        enabled: Boolean(user.inGame?.enabled ?? hasValidInGameId),
                        useFastUpdate: Boolean(user.inGame?.useFastUpdate ?? false),
                    };
                    const migratedSettings = {
                        manuallyUpdate: user.settings?.manuallyUpdate ?? false,
                    };
                    return {
                        ...user,
                        inGame: migratedInGame,
                        settings: migratedSettings,
                        data: {
                            ...user.data,
                            ratingHistory: normalizeRatingHistory(user),
                        },
                    };
                });
                users.value = migratedUsers;
            }
        } catch (err) {
            console.error("Failed to load users:", err);
        }
        try {
            const v = await localForage.getItem<FavoriteList[]>("favorites");
            if (Array.isArray(v)) favorites.value = ensureUniqueFavoriteUids(v);
        } catch (err) {
            console.error("Failed to load favorites:", err);
        }
        try {
            const v = await localForage.getItem<NearcadeData>("nearcadeData");
            if (v) nearcadeData.value = v;
        } catch (err) {
            console.error("Failed to load nearcade data:", err);
        }
        try {
            const v = await localForage.getItem<Partial<AppSettings>>("appSettings");
            if (v) appSettings.value = normalizeAppSettings(v);
        } catch (err) {
            console.error("Failed to load app settings:", err);
        }
    })();
    const usersLoaded = dataLoaded;

    localForage.removeItem("chartsSortCachedV2").catch((err: unknown) => {
        console.error("Failed to remove stale charts sort cache:", err);
    });

    let usersWrite: Promise<void> = Promise.resolve();
    function persistUsers(): Promise<void> {
        const snapshot = toStorageValue(users.value);
        usersWrite = usersWrite
            .catch(() => undefined)
            .then(() => localForage.setItem("users", snapshot))
            .then(() => undefined);
        return usersWrite;
    }

    watch(
        users,
        () => {
            persistUsers().catch((err: unknown) => {
                console.error("Failed to save users:", err);
            });
        },
        { deep: true }
    );
    watch(
        favorites,
        (newFavorites: FavoriteList[]) => {
            if (!newFavorites) return;
            localForage.setItem("favorites", toStorageValue(newFavorites)).catch((err: unknown) => {
                console.error("Failed to save favorites:", err);
            });
        },
        { deep: true }
    );
    watch(
        nearcadeData,
        (newNearcadeData: NearcadeData) => {
            if (!newNearcadeData) return;
            localForage
                .setItem("nearcadeData", toStorageValue(newNearcadeData))
                .catch((err: unknown) => {
                    console.error("Failed to save nearcade data:", err);
                });
        },
        { deep: true }
    );
    watch(
        appSettings,
        (newAppSettings: AppSettings) => {
            if (!newAppSettings) return;
            localForage
                .setItem("appSettings", toStorageValue(newAppSettings))
                .catch((err: unknown) => {
                    console.error("Failed to save app settings:", err);
                });
        },
        { deep: true }
    );

    return {
        users,
        usersLoaded,
        dataLoaded,
        persistUsers,
        chartsSort,
        favorites,
        isUpdated,
        isDarkMode,
        isSmallScreen,
        nearcadeData,
        musicDataLoading,
        appSettings,
    };
});
