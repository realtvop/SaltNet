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

    const frameURL = computed(() => getCollectionImageURL("frame", props.data.frameId));
    const iconURL = computed(() => getCollectionImageURL("icon", props.data.iconId));
    const plateURL = computed(() => getCollectionImageURL("plate", props.data.plateId));
</script>

<template>
    <div class="profile-card">
        <img class="profile-frame" :src="frameURL" alt="" draggable="false" />
        <div class="profile-scrim"></div>
        <div class="profile-content">
            <img class="profile-icon" :src="iconURL" alt="" draggable="false" />
            <div class="profile-meta">
                <rating-plate class="profile-rating" :ra="data.rating" />
                <collection-title class="profile-title" :title="title" />
            </div>
            <h2 class="profile-name">{{ data.name }}</h2>
            <div class="profile-bindings">
                <slot name="bindings"></slot>
            </div>
            <img class="profile-plate" :src="plateURL" alt="" draggable="false" />
        </div>
    </div>
</template>

<style scoped>
    /*
     * The frame (1080 × 452) fills the card behind the content and is cropped to it; the card is
     * only as tall as its content. Wide cards put everything on one band, narrower ones stack the
     * bindings and the plate under the icon and name. The users page overlays its actions in the
     * top right corner, so the content leaves room for them.
     */
    .profile-card {
        container: profile-card / inline-size;
        position: relative;
        overflow: hidden;
        width: 100%;
        border-radius: inherit;
        background: rgb(var(--mdui-color-surface-container));
    }

    .profile-frame {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 100%;
        object-fit: cover;
        object-position: right center;
        user-select: none;
    }

    /* Keeps the text readable over any frame: strongest on the left, where the content sits. */
    .profile-scrim {
        position: absolute;
        inset: 0;
        background: linear-gradient(
            90deg,
            rgba(var(--mdui-color-surface), 0.75) 0%,
            rgba(var(--mdui-color-surface), 0.5) 45%,
            rgba(var(--mdui-color-surface), 0) 72%
        );
    }

    .profile-content {
        position: relative;
        display: grid;
        grid-template-columns: auto minmax(0, 1fr);
        grid-template-areas:
            "icon meta"
            "icon name"
            "bindings bindings"
            "plate plate";
        align-items: center;
        column-gap: 10px;
        row-gap: 6px;
        padding: 10px 12px 12px;
    }

    .profile-icon {
        grid-area: icon;
        width: 60px;
        height: 60px;
        border-radius: 12%;
        box-shadow: 0 2px 6px rgba(0, 0, 0, 0.25);
        user-select: none;
    }

    .profile-meta {
        grid-area: meta;
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 4px 8px;
        min-width: 0;
        margin-right: 80px;
    }

    .profile-rating {
        flex: none;
        margin-left: 0;
    }

    .profile-title {
        min-width: 0;
        max-width: 100%;
    }
    .profile-title :deep(.title-name) {
        font-size: 14px;
    }

    /* Never cut off: a name too long for its line wraps instead. */
    .profile-name {
        grid-area: name;
        align-self: start;
        min-width: 0;
        margin: 0 80px 0 0;
        color: rgb(var(--mdui-color-on-surface));
        font-size: 20px;
        font-weight: 600;
        line-height: 1.2;
        overflow-wrap: anywhere;
    }

    .profile-bindings {
        grid-area: bindings;
        min-width: 0;
    }
    .profile-bindings :deep(.user-binding-chips) {
        flex-wrap: wrap;
    }

    /* 720 × 116 */
    .profile-plate {
        grid-area: plate;
        display: block;
        width: min(100%, 460px);
        aspect-ratio: 720 / 116;
        border-radius: 6px;
        user-select: none;
    }

    /* Narrow cards drop the title and cover the frame more, since the content spans the card. */
    @container profile-card (max-width: 479px) {
        .profile-title {
            display: none;
        }
        .profile-scrim {
            background: linear-gradient(
                90deg,
                rgba(var(--mdui-color-surface), 0.78) 0%,
                rgba(var(--mdui-color-surface), 0.55) 100%
            );
        }
    }

    /* Wide cards: the icon, then rating and title, name and bindings, then the plate, on one band. */
    @container profile-card (min-width: 680px) {
        .profile-content {
            grid-template-columns: auto minmax(0, max-content) minmax(0, 400px) minmax(80px, 1fr);
            grid-template-areas:
                "icon meta plate ."
                "icon name plate ."
                "icon bindings plate .";
            column-gap: 16px;
            row-gap: 4px;
            padding: 14px 16px;
        }
        .profile-icon {
            width: 96px;
            height: 96px;
        }
        .profile-meta,
        .profile-name {
            margin-right: 0;
        }
        .profile-name {
            font-size: 24px;
        }
        .profile-plate {
            align-self: end;
            width: 100%;
        }
    }
</style>
