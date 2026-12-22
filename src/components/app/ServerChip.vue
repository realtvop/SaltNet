<script setup lang="ts">
    import { computed } from "vue";
    import { GAME_SERVERS, type GameServer } from "@core/music/type";
    import { getGameServerName } from "@core/music/server";
    import { serverVersions } from "@/components/data/music";
    import { useGameServerStore } from "@/stores/gameServer";

    const gameServer = useGameServerStore();

    function getLabel(server: GameServer): string {
        const version = serverVersions[server]?.replace(/^舞萌DX /, "");
        return [getGameServerName(server), version].filter(Boolean).join(" ");
    }

    const label = computed(() => getLabel(gameServer.server));
</script>

<template>
    <mdui-chip v-if="gameServer.locked" class="server-chip" disabled>{{ label }}</mdui-chip>
    <mdui-dropdown v-else placement="bottom-end">
        <mdui-chip slot="trigger" class="server-chip" end-icon="keyboard_arrow_down">
            {{ label }}
        </mdui-chip>
        <mdui-menu>
            <mdui-menu-item
                v-for="server in GAME_SERVERS"
                :key="server"
                :icon="gameServer.server === server ? 'check' : ''"
                :style="{
                    backgroundColor:
                        gameServer.server === server ? 'rgba(var(--mdui-color-primary),12%)' : '',
                }"
                @click="gameServer.pick(server)"
            >
                {{ getLabel(server) }}
            </mdui-menu-item>
        </mdui-menu>
    </mdui-dropdown>
</template>

<style scoped>
    .server-chip {
        flex-shrink: 0;
    }
</style>
