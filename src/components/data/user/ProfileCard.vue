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
            <rating-plate class="profile-rating" :ra="data.rating" />
            <h2 class="profile-name">{{ data.name }}</h2>
            <collection-title class="profile-title" :title="title" />
            <img class="profile-plate" :src="plateURL" alt="" draggable="false" />
        </div>
    </div>
</template>

<style scoped>
    /*
     * The frame (1080 × 452) fills the card behind the content and is cropped to it; the card is
     * only as tall as its content. The rating, the name and the title under it sit beside the
     * icon; wide cards put the plate at the right end, under the actions the users page overlays
     * in the top right corner, and narrower ones put it below everything else.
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
            "icon rating"
            "icon name"
            "icon title"
            "plate plate";
        align-items: center;
        justify-items: start;
        column-gap: 10px;
        row-gap: 4px;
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

    .profile-rating {
        grid-area: rating;
        margin-left: 0;
    }

    .profile-title {
        grid-area: title;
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
        max-width: calc(100% - 80px);
        margin: 0;
        color: rgb(var(--mdui-color-on-surface));
        font-size: 20px;
        font-weight: 600;
        line-height: 1.2;
        overflow-wrap: anywhere;
    }

    /* 720 × 116 */
    .profile-plate {
        grid-area: plate;
        display: block;
        width: min(100%, 460px);
        margin-top: 4px;
        aspect-ratio: 720 / 116;
        border-radius: 6px;
        user-select: none;
    }

    /* Narrow cards drop the title and cover the frame more, since the content spans the card. */
    @container profile-card (max-width: 479px) {
        .profile-content {
            grid-template-areas:
                "icon rating"
                "icon name"
                "plate plate";
        }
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

    /*
     * Medium cards: the icon stays in the top left beside the rating and the name only, and the
     * title below starts in the same column as they do.
     */
    @container profile-card (min-width: 480px) and (max-width: 679px) {
        .profile-content {
            grid-template-areas:
                "icon rating"
                "icon name"
                ". title"
                "plate plate";
        }
        .profile-icon {
            align-self: start;
        }
        .profile-rating {
            align-self: end;
        }
    }

    /* Wide cards: the plate goes to the right end, under the actions, on the same band. */
    @container profile-card (min-width: 680px) {
        .profile-content {
            grid-template-columns: auto minmax(0, 1fr) min(360px, 42cqw);
            grid-template-areas:
                "icon rating plate"
                "icon name plate"
                "icon title plate";
            column-gap: 16px;
            padding: 14px 10px 14px 16px;
        }
        .profile-icon {
            width: 96px;
            height: 96px;
        }
        .profile-name {
            max-width: 100%;
            font-size: 24px;
        }
        /* Its own column, at most 360px wide so it stays clear of the actions above it; a long
         * title is cut off in its column instead of squeezing the plate. */
        .profile-plate {
            align-self: end;
            justify-self: end;
            width: 100%;
            margin-top: 0;
        }
    }
</style>
