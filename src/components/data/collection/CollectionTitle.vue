<script setup lang="ts">
    import type { Title } from "@core/collection/type";
    import { TitleColor } from "@core/collection/type";

    defineProps<{
        title: Title;
    }>();

    function colorClass(color: TitleColor): string {
        switch (color) {
            case TitleColor.Bronze:
                return "title-color-bronze";
            case TitleColor.Silver:
                return "title-color-silver";
            case TitleColor.Gold:
                return "title-color-gold";
            case TitleColor.Rainbow:
                return "title-color-rainbow";
            default:
                return "title-color-normal";
        }
    }
</script>

<template>
    <div class="title-color-wrapper">
        <div class="title-color-indicator" :class="colorClass(title.color)"></div>
        <h3 class="title-name">{{ title.name }}</h3>
    </div>
</template>

<style scoped>
    /*
     * Redraws the in-game title plates (268 × 25) in CSS. One `--u` is one pixel of the game's
     * artwork; parents resize the whole plate with `--title-unit`. Longer names widen the plate
     * without distorting its caps or stripes.
     */
    .title-color-wrapper {
        --u: var(--title-unit, 1px);
        position: relative;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        box-sizing: border-box;
        width: fit-content;
        min-width: min(100%, calc(var(--u) * 268));
        max-width: 100%;
        height: calc(var(--u) * 25);
        padding-bottom: calc(var(--u) * 3);
    }

    /* Three stacked pills: the drop edge (this element), the outline and the two-tone face. */
    .title-color-indicator {
        position: absolute;
        inset: calc(var(--u) * 3) 0 0;
        border-radius: calc(var(--u) * 11);
        background: var(--edge);
    }

    .title-color-indicator::before,
    .title-color-indicator::after {
        position: absolute;
        content: "";
    }

    .title-color-indicator::before {
        inset: calc(var(--u) * -3) 0 calc(var(--u) * 3);
        border-radius: inherit;
        background: var(--outline);
    }

    .title-color-indicator::after {
        inset: calc(var(--u) * -1) calc(var(--u) * 2) calc(var(--u) * 5);
        border-radius: calc(var(--u) * 9);
        background:
            linear-gradient(var(--face-top), var(--face-top)) top / 100% calc(var(--u) * 11)
                no-repeat,
            var(--face-bottom);
    }

    .title-name {
        position: relative;
        max-width: 100%;
        box-sizing: border-box;
        margin: 0;
        padding: 0 calc(var(--u) * 12);
        overflow: hidden;
        color: rgba(0, 0, 0, 0.87);
        font-size: calc(var(--u) * 15);
        font-weight: 500;
        line-height: calc(var(--u) * 22);
        text-align: center;
        text-overflow: ellipsis;
        white-space: nowrap;
    }

    .title-color-normal {
        --outline: #b8b8b8;
        --face-top: #f9f9f9;
        --face-bottom: #dadada;
        --edge: #5c5d66;
    }

    .title-color-bronze {
        --outline: #de681e;
        --face-top: #fb8b46;
        --face-bottom: #de691e;
        --edge: #813303;
    }

    .title-color-silver {
        --outline: #b7d2f7;
        --face-top: #e0e3f8;
        --face-bottom: #94b5e2;
        --edge: #2336ad;
    }

    .title-color-gold {
        --outline: #ffe568;
        --face-top: #ffdf4b;
        --face-bottom: #fabf05;
        --edge: #bb3e07;
    }

    /* The outline and the drop edge share one 45° stripe pattern in light and dark shades. */
    .title-color-rainbow,
    .title-color-rainbow::before {
        background: repeating-linear-gradient(
            135deg,
            var(--red) calc(var(--u) * 0) calc(var(--u) * 17.22),
            var(--orange) calc(var(--u) * 17.93) calc(var(--u) * 37.09),
            var(--yellow) calc(var(--u) * 37.79) calc(var(--u) * 56.36),
            var(--green) calc(var(--u) * 57.06) calc(var(--u) * 76.16),
            var(--blue) calc(var(--u) * 76.86) calc(var(--u) * 88.14),
            var(--red) calc(var(--u) * 88.85) calc(var(--u) * 115.01),
            var(--orange) calc(var(--u) * 115.72) calc(var(--u) * 134.1),
            var(--yellow) calc(var(--u) * 134.81) calc(var(--u) * 153.87),
            var(--green) calc(var(--u) * 154.57) calc(var(--u) * 173.03),
            var(--blue) calc(var(--u) * 173.74) calc(var(--u) * 184.98),
            var(--red) calc(var(--u) * 185.69) calc(var(--u) * 193.99)
        );
    }

    .title-color-rainbow {
        --red: #d43e34;
        --orange: #d58e3c;
        --yellow: #d5bb45;
        --green: #69c529;
        --blue: #429de7;
        border-radius: calc(var(--u) * 10.7);
        background-position: 0 calc(var(--u) * -3);
        background-size: 100% calc(var(--u) * 25);
    }

    .title-color-rainbow::before {
        --red: #ff786b;
        --orange: #ffbd70;
        --yellow: #ffe676;
        --green: #9eef65;
        --blue: #7dcef7;
    }

    .title-color-rainbow::after {
        background:
            linear-gradient(
                    90deg,
                    #fdc9aa 5.5%,
                    #fdcea9 7.4%,
                    #fddfa3 11.2%,
                    #fdfd9c 16.1%,
                    #fdfd92 28.2%,
                    #fdfd92 40.3%,
                    #fdfd95 41.1%,
                    #ecfd98 43%,
                    #ddfda7 45.6%,
                    #ddfdc6 48.3%,
                    #ddfdf5 51.3%,
                    #ddfdfd 52.5%,
                    #ddfdfd 65.3%,
                    #e7fdfd 67.6%,
                    #fdfdfd 70.6%,
                    #fdfdfd 74.4%,
                    #fdebfd 77.5%,
                    #fde4fd 79.7%,
                    #fde4fd 86.2%,
                    #fdedfd 90.7%,
                    #e1f5fd 96%,
                    #dff6fd 98.7%
                )
                top / 100% calc(var(--u) * 11) no-repeat,
            linear-gradient(
                90deg,
                #faaa8b 5.1%,
                #faaf8a 7.4%,
                #fac084 11.2%,
                #fae97b 18%,
                #fafa77 22.2%,
                #fafa73 38.4%,
                #cdf979 43%,
                #befa86 45.3%,
                #befa93 46.8%,
                #befad6 51.3%,
                #befafa 57%,
                #c0fafa 66.1%,
                #e0f9fa 70.6%,
                #fae4fa 73.7%,
                #faccfa 77.5%,
                #fac5fa 79.7%,
                #fac6fa 86.6%,
                #c8d4fa 94.5%,
                #bfd7fb 98.3%
            );
    }
</style>
