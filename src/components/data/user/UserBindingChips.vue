<script setup lang="ts">
    import type { User } from "@core/user/type";

    defineProps<{
        user: User;
    }>();
</script>

<template>
    <div class="user-binding-chips">
        <mdui-chip
            v-if="user.divingFish && (user.divingFish.name || user.divingFish?.importToken)"
            icon="videogame_asset"
            :disabled="!user.divingFish?.name && !user.divingFish?.importToken"
        >
            {{
                user.divingFish?.name ??
                (user.inGame?.id && !(user.lxns && user.lxns.auth) ? "上传" : "水鱼")
            }}
        </mdui-chip>
        <mdui-chip v-if="user.lxns && user.lxns.auth" icon="videogame_asset">落雪</mdui-chip>
        <mdui-chip icon="local_laundry_service" :disabled="!user.inGame?.id && !user.inGame?.name">
            {{ user.inGame?.name ?? user.inGame?.id ?? "未绑定游戏" }}
        </mdui-chip>
    </div>
</template>

<style scoped>
    .user-binding-chips {
        display: flex;
        flex-direction: row;
        align-items: center;
        justify-content: flex-start;
        gap: 5px;
    }
    mdui-chip {
        height: 28px;
    }
</style>
