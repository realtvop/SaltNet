<script setup lang="ts">
    import type { Title } from "@core/collection/type";
    import { ref, watch } from "vue";
    import CollectionTitle from "./CollectionTitle.vue";

    /**
     * A small collection card for a dialog: a preview (the title chip, an image, or an icon when
     * there is neither or the image fails), the name and a meta row from the `meta` slot.
     */
    const props = defineProps<{
        name?: string;
        title?: Title;
        image?: string;
        square?: boolean;
        icon?: string;
        filled?: boolean;
        clickable?: boolean;
    }>();

    const imageFailed = ref(false);
    watch(
        () => props.image,
        () => {
            imageFailed.value = false;
        }
    );
</script>

<template>
    <mdui-card
        :variant="filled ? 'filled' : 'outlined'"
        :clickable="clickable"
        class="compact-card"
    >
        <div class="compact-preview">
            <collection-title v-if="title" :title="title" />
            <img
                v-else-if="image && !imageFailed"
                :src="image"
                :alt="name"
                class="compact-image"
                :class="{ square }"
                crossorigin="anonymous"
                loading="lazy"
                @error="imageFailed = true"
            />
            <mdui-icon v-else :name="icon ?? 'image'" class="compact-icon" />
        </div>
        <div v-if="name" class="compact-name">{{ name }}</div>
        <div class="compact-meta">
            <slot name="meta" />
        </div>
    </mdui-card>
</template>

<style scoped>
    .compact-card {
        min-width: 0;
        padding: 10px;
    }

    .compact-preview {
        display: flex;
        align-items: center;
        justify-content: center;
        height: 54px;
        min-width: 0;
    }

    .compact-image {
        display: block;
        width: 100%;
        height: 54px;
        object-fit: contain;
    }

    .compact-image.square {
        width: 54px;
        border-radius: var(--mdui-shape-corner-small);
    }

    .compact-icon {
        font-size: 36px;
        color: rgb(var(--mdui-color-on-surface-variant));
    }

    .compact-name {
        margin-top: 6px;
        overflow: hidden;
        font-size: 0.85rem;
        font-weight: 500;
        text-align: center;
        text-overflow: ellipsis;
        white-space: nowrap;
    }

    .compact-meta {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 8px;
        margin-top: 4px;
        color: rgb(var(--mdui-color-on-surface-variant));
        font-size: 0.8rem;
    }
</style>
