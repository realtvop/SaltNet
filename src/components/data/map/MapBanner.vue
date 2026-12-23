<script setup lang="ts">
    import { computed, ref, watch } from "vue";
    import { getCollectionImageURL } from "@/components/integrations/assets";

    /** The area's banner from the game; nothing is shown for an area that has none. */
    const props = defineProps<{ areaId: number; alt?: string }>();

    const failed = ref(false);
    const src = computed(() => getCollectionImageURL("map", props.areaId));
    watch(src, () => {
        failed.value = false;
    });
</script>

<template>
    <img
        v-if="!failed"
        :src="src"
        :alt="alt"
        class="map-banner"
        crossorigin="anonymous"
        loading="lazy"
        @error="failed = true"
    />
</template>

<style scoped>
    .map-banner {
        display: block;
        width: 100%;
        aspect-ratio: 452 / 136;
        object-fit: cover;
        border-radius: var(--mdui-shape-corner-small);
    }
</style>
