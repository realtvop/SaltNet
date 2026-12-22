import type { GameServer } from "@core/music/type";
import { getUserServer } from "@core/user/type";
import { defineStore } from "pinia";
import { computed, ref, watch } from "vue";
import { useRoute } from "vue-router";
import { useShared } from "@/components/app/shared";
import { getMusicInfoAsync, musicServer } from "@/components/data/music";

/**
 * Which server's chart data the app shows: the main user's, or another one picked for this session.
 * Another user's data is always shown with that user's own server.
 */
export const useGameServerStore = defineStore("gameServer", () => {
    const route = useRoute();
    const shared = useShared();
    const picked = ref<GameServer | null>(null);

    const viewedUserIndex = computed(() => Number(route.params.id ?? 0) || 0);
    const locked = computed(() => viewedUserIndex.value !== 0);
    const server = computed<GameServer>(() => {
        if (locked.value) return getUserServer(shared.users[viewedUserIndex.value]);
        return picked.value ?? getUserServer(shared.users[0]);
    });

    function pick(next: GameServer): void {
        if (!locked.value) picked.value = next;
    }

    watch(
        server,
        next => {
            musicServer.value = next;
            void getMusicInfoAsync().catch(error => {
                console.error("Failed to load music data:", error);
            });
        },
        { immediate: true, flush: "sync" }
    );

    return { server, locked, pick };
});
