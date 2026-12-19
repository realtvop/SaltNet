<script setup lang="ts">
    import type { Title } from "@core/collection/type";
    import type { ProfileCardData } from "@core/user/profileCard";
    import { computed } from "vue";
    import CollectionTitle from "@/components/data/collection/CollectionTitle.vue";
    import RatingPlate from "@/components/data/user/RatingPlate.vue";
    import { getCollectionImageURL } from "@/components/integrations/assets";

    const props = defineProps<{
        data: ProfileCardData;
        title: Title;
    }>();

    const iconURL = computed(() => getCollectionImageURL("icon", props.data.iconId));
    const plateURL = computed(() => getCollectionImageURL("plate", props.data.plateId));
</script>

<template>
    <div class="profile-card">
        <img class="profile-plate-bg" :src="plateURL" alt="" draggable="false" />
        <div class="profile-scrim"></div>
        <div class="profile-content">
            <img class="profile-icon" :src="iconURL" alt="" draggable="false" />
            <rating-plate class="profile-rating" :ra="data.rating" />
            <h2 class="profile-name">{{ data.name }}</h2>
            <collection-title class="profile-title" :title="title" />
        </div>
    </div>
</template>

<style scoped>
    /*
     * The nameplate (720 × 116) fills the standalone top-left card behind the icon, rating, name
     * and title.
     */
    .profile-card {
        container: profile-card / inline-size;
        position: relative;
        overflow: hidden;
        width: 100%;
        height: 100%;
        border-radius: inherit;
        background: rgb(var(--mdui-color-surface-container));
    }

    .profile-plate-bg {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 100%;
        object-fit: cover;
        object-position: right center;
        user-select: none;
    }

    /* Keeps the text readable over any nameplate: strongest on the left, where the content sits. */
    .profile-scrim {
        position: absolute;
        inset: 0;
        background: linear-gradient(
            90deg,
            rgba(var(--mdui-color-surface), 0.76) 0%,
            rgba(var(--mdui-color-surface), 0.48) 45%,
            rgba(var(--mdui-color-surface), 0.06) 75%,
            rgba(var(--mdui-color-surface), 0) 100%
        );
    }

    .profile-content {
        position: relative;
        display: grid;
        grid-template-columns: auto minmax(0, 1fr);
        grid-template-areas:
            "icon rating"
            "icon name"
            "icon title";
        align-items: center;
        align-content: center;
        justify-items: start;
        box-sizing: border-box;
        height: 100%;
        column-gap: 10px;
        row-gap: 2px;
        padding: 6px 14px 6px 10px;
    }

    .profile-icon {
        grid-area: icon;
        width: 68px;
        height: 68px;
        border-radius: 12%;
        box-shadow: 0 2px 6px rgba(0, 0, 0, 0.28);
        user-select: none;
    }

    .profile-rating {
        grid-area: rating;
        display: block;
        margin-left: 0;
    }

    .profile-title {
        grid-area: title;
        min-width: 0;
        max-width: 100%;
    }
    .profile-title :deep(.title-color-wrapper) {
        min-width: 0;
        min-height: 20px;
    }
    .profile-title :deep(.title-name) {
        padding: 1px 12px;
        font-size: 12px;
        line-height: 1.3;
    }

    /* Single line so the card never grows taller than the other user cards. */
    .profile-name {
        grid-area: name;
        align-self: start;
        min-width: 0;
        max-width: 100%;
        margin: 0;
        overflow: hidden;
        color: rgb(var(--mdui-color-on-surface));
        font-size: 16px;
        font-weight: 600;
        line-height: 1.2;
        text-overflow: ellipsis;
        white-space: nowrap;
    }

    /* Narrow cards tighten the spacing while keeping the title visible. */
    @container profile-card (max-width: 479px) {
        .profile-content {
            column-gap: 10px;
            row-gap: 2px;
            padding: 6px 12px 6px 10px;
        }
        .profile-icon {
            width: 56px;
            height: 56px;
        }
        .profile-name {
            max-width: calc(100% - 92px);
        }
        .profile-title :deep(.title-name) {
            padding: 1px 10px;
        }
        .profile-scrim {
            background: linear-gradient(
                90deg,
                rgba(var(--mdui-color-surface), 0.8) 0%,
                rgba(var(--mdui-color-surface), 0.52) 65%,
                rgba(var(--mdui-color-surface), 0.2) 100%
            );
        }
    }
</style>
