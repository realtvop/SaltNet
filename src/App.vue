<script setup lang="ts">
    import { watch } from "vue";
    import { useRoute, useRouter } from "vue-router";
    import type { TextField } from "mdui";
    import TopAppBar from "@/components/app/TopAppBar.vue";
    import { useShared } from "@/components/app/shared";
    import NetImportDialog from "@/components/integrations/net/NetImportDialog.vue";
    import { keepSegaIdsOf } from "@/components/integrations/net/credentials";
    import { initializeMusicData } from "@/components/data/music";
    import { initializeCollectionData } from "@/components/data/collection";

    import { useGameServerStore } from "@/stores/gameServer";
    import { useSyncStore } from "@/stores/sync";

    // Picks the server before the music data below is loaded.
    useGameServerStore();
    void useSyncStore().initialize();
    const shared = useShared();
    // Users are also removed by a sync or an import. Not run at startup: users that failed to load
    // are not gone.
    void shared.dataLoaded.then(() => {
        watch(
            () => shared.users.map(user => user.uid).join(),
            () => {
                keepSegaIdsOf(shared.users).catch((error: unknown) => {
                    console.error("Failed to forget the SEGA IDs of removed users:", error);
                });
            }
        );
    });
    const route = useRoute();
    const router = useRouter();

    function handleSongsNavigation() {
        if (route.path === "/songs") {
            const searchInput = document.getElementById("search-input") as TextField | null;
            if (searchInput) {
                searchInput.focus();
                if (searchInput.value) {
                    searchInput.select();
                }
            }
        } else {
            router.push("/songs");
        }
    }

    // Initialize music data from database on app startup
    initializeMusicData().catch(() => {
        // Music data init error - silent fail, will retry on demand
    });
    initializeCollectionData().catch(() => {
        // Collection data init error - the collections page exposes retry UI
    });
</script>

<template>
    <net-import-dialog />
    <mdui-layout>
        <component :is="TopAppBar" />
        <mdui-navigation-bar
            :value="route.path"
            v-if="!route.path.startsWith('/b50/') && !route.path.startsWith('/songs/')"
            label-visibility="labeled"
        >
            <mdui-navigation-bar-item icon="home" value="/" @click="router.push('/')">
                首页
            </mdui-navigation-bar-item>
            <mdui-navigation-bar-item
                icon="data_thresholding"
                value="/b50"
                @click="router.push('/b50')"
            >
                B50
            </mdui-navigation-bar-item>
            <mdui-navigation-bar-item
                icon="library_music"
                value="/songs"
                @click="handleSongsNavigation"
            >
                谱面
            </mdui-navigation-bar-item>
            <mdui-navigation-bar-item
                icon="collections"
                value="/collections"
                @click="router.push('/collections')"
            >
                藏品
            </mdui-navigation-bar-item>
            <mdui-navigation-bar-item icon="people" value="/users" @click="router.push('/users')">
                用户
            </mdui-navigation-bar-item>
        </mdui-navigation-bar>
        <mdui-navigation-rail
            :value="route.path"
            v-if="!route.path.startsWith('/b50/') && !route.path.startsWith('/songs/')"
        >
            <mdui-navigation-rail-item icon="home" value="/" @click="router.push('/')">
                首页
            </mdui-navigation-rail-item>
            <mdui-navigation-rail-item
                icon="data_thresholding"
                value="/b50"
                @click="router.push('/b50')"
            >
                B50
            </mdui-navigation-rail-item>
            <mdui-navigation-rail-item
                icon="library_music"
                value="/songs"
                @click="handleSongsNavigation"
            >
                谱面
            </mdui-navigation-rail-item>
            <mdui-navigation-rail-item
                icon="collections"
                value="/collections"
                @click="router.push('/collections')"
            >
                藏品
            </mdui-navigation-rail-item>
            <mdui-navigation-rail-item icon="people" value="/users" @click="router.push('/users')">
                用户
            </mdui-navigation-rail-item>
        </mdui-navigation-rail>

        <mdui-layout-main class="app-container">
            <router-view v-slot="{ Component }">
                <component :is="Component" :key="route.path" />
            </router-view>
        </mdui-layout-main>
    </mdui-layout>
</template>

<style scoped>
    .app-container {
        padding: 16px;
        box-sizing: border-box;
        min-height: 100%;
        overflow-x: hidden;
        overflow-y: auto;
        overscroll-behavior-x: none;
    }

    mdui-navigation-bar,
    mdui-navigation-rail {
        position: fixed !important;
        -webkit-tap-highlight-color: transparent;
    }
    mdui-navigation-bar {
        height: var(--nav-bar-height);
        padding-bottom: var(--safe-bottom);
    }
    /* 应用栏下方的位置和正文的左边距由 mdui-layout 计算，这里只避开左侧安全区 */
    mdui-navigation-rail {
        left: var(--safe-left) !important;
    }

    mdui-navigation-rail-item {
        overflow: hidden;
    }
    mdui-navigation-bar-item {
        overflow: hidden;
    }

    mdui-navigation-rail {
        display: none;
    }
    @media (min-aspect-ratio: 1.001/1) {
        mdui-navigation-bar {
            display: none;
        }
        mdui-navigation-rail {
            display: block !important;
        }
    }

    .player-info-bar {
        display: flex;
        align-items: center;
        gap: 8px;
    }

    .player-rating-chip {
        margin-left: 4px;
        transform: scale(0.9);
    }

    .favorite-icon-button {
        margin-left: 4px;
    }

    .search-actions {
        display: flex;
        align-items: center;
        gap: 8px;
    }

    .search-field {
        min-width: 150px;
    }

    @media (max-width: 600px) {
        .search-field {
            min-width: 120px;
        }
        .player-info-bar {
            gap: 4px;
        }
    }
</style>

<style>
    body {
        margin: 0;
    }

    #app {
        width: 100%;
        min-height: 100vh;
        display: block;
        overflow: hidden;
        box-sizing: border-box;
        padding: 0 var(--safe-right) var(--safe-bottom) var(--safe-left);
    }
    /* 有底部导航时，底部安全区由导航栏填满 */
    @media not all and (min-aspect-ratio: 1.001/1) {
        #app:has(mdui-navigation-bar) {
            padding-bottom: 0;
        }
    }

    button {
        padding: initial;
        border: initial;
        background: initial;
        font-family: initial;
        font-size: initial;
        font-weight: initial;
        border-radius: initial;
        cursor: initial;
        transition: initial;
        color: initial;
    }
    button:hover {
        border-color: initial;
    }
    button:focus,
    button:focus-visible {
        outline: initial;
    }
</style>
