<script setup lang="ts">
    import { getUserDisplayName } from "@core/user/type";
    import RatingPlate from "@/components/data/user/RatingPlate.vue";
    import { onBeforeUnmount, onMounted, ref } from "vue";
    import { useRouter } from "vue-router";
    import { useShared } from "@/components/app/shared";
    import { updateUser } from "@/components/data/user/update";
    import { snackbar } from "mdui";

    interface PwaInstallPromptEvent extends Event {
        prompt(): Promise<void>;
        userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
    }

    const router = useRouter();
    const shared = useShared();
    const installPrompt = ref<PwaInstallPromptEvent | null>(null);

    function handleBeforeInstallPrompt(event: Event) {
        event.preventDefault();
        installPrompt.value = event as PwaInstallPromptEvent;
    }

    function handleAppInstalled() {
        installPrompt.value = null;
    }

    async function installPwa() {
        const event = installPrompt.value;
        if (!event) return;

        installPrompt.value = null;
        await event.prompt();
        await event.userChoice;
    }

    onMounted(() => {
        window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
        window.addEventListener("appinstalled", handleAppInstalled);
    });

    onBeforeUnmount(() => {
        window.removeEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
        window.removeEventListener("appinstalled", handleAppInstalled);
    });

    function reloadPage() {
        window.location.reload();
    }

    let lastSaltClick = -114514;
    function meow() {
        const now = performance.now();
        if (now - lastSaltClick < 500) {
            snackbar({
                message: "喵喵，咕噜咕噜～",
                closeOnOutsideClick: true,
            });
        }
        lastSaltClick = now;
    }
</script>

<template>
    <mdui-list class="announcement-list">
        <mdui-list-item nonclickable rounded active icon="update" v-if="shared.isUpdated">
            更新完成！刷新生效
            <mdui-button
                slot="end-icon"
                variant="text"
                style="margin-right: -1rem"
                @click="reloadPage"
            >
                立即刷新
            </mdui-button>
        </mdui-list-item>
        <mdui-list-item
            v-if="installPrompt"
            class="pwa-install-prompt"
            rounded
            icon="install_mobile"
            @click="installPwa"
        >
            想将 SaltNet 安装为应用吗？点击安装
        </mdui-list-item>
        <mdui-list-item
            v-else
            class="pwa-install-prompt"
            rounded
            icon="install_mobile"
            href="https://docs.salt.realtvop.top/basis/pwa/"
            target="_blank"
        >
            想将 SaltNet 安装为应用吗？点击查看教程
        </mdui-list-item>
    </mdui-list>
    <div class="page-content">
        <div class="header-content">
            <div @click="meow">
                <img src="/favicon.png" alt="Favicon" class="favicon-image favicon" />
            </div>
            <h1 variant="display-large" class="project-title">SaltNet</h1>
        </div>
        <mdui-tooltip content="点击更新成绩" placement="bottom">
            <mdui-card
                variant="filled"
                style="width: 100%; max-width: 600px; margin-bottom: 24px"
                :clickable="shared.users[0]"
                @click="shared.users[0] && updateUser(shared.users[0])"
            >
                <div style="padding: 20px; text-align: center">
                    <mdui-typography variant="headline-medium" class="welcome-text">
                        欢迎，{{ getUserDisplayName(shared.users[0]) }}！
                    </mdui-typography>

                    <div
                        v-if="shared.users[0] && shared.users[0].data.rating"
                        class="rating-container"
                    >
                        <RatingPlate
                            :ra="shared.users[0].data.rating"
                            :small="false"
                            class="large-rating"
                        />
                    </div>
                    <div v-else class="loading-text">
                        <mdui-chip variant="assist" @click="router.push('/users')">
                            请在
                            <a href="javascript:void(0)">用户</a>
                            中绑定并更新用户
                        </mdui-chip>
                    </div>
                </div>
            </mdui-card>
        </mdui-tooltip>

        <!-- 友链导航 -->
        <div class="links-section">
            <a href="javascript:void(0)" class="link-wrapper" @click="router.push('/about')">
                <mdui-card variant="outlined" clickable class="link-card">
                    <div class="link-content">
                        <mdui-icon name="info"></mdui-icon>
                        <div class="link-text">
                            <mdui-typography variant="title-medium">关于 SaltNet</mdui-typography>
                            <mdui-typography
                                variant="body-small"
                                style="color: var(--mdui-color-on-surface-variant)"
                            >
                                加入社群及获取帮助
                            </mdui-typography>
                        </div>
                    </div>
                </mdui-card>
            </a>

            <a href="javascript:void(0)" class="link-wrapper" @click="router.push('/nearcade')">
                <mdui-card variant="outlined" clickable class="link-card">
                    <div class="link-content">
                        <mdui-icon name="map"></mdui-icon>
                        <div class="link-text">
                            <mdui-typography variant="title-medium">nearcade</mdui-typography>
                            <mdui-typography
                                variant="body-small"
                                style="color: var(--mdui-color-on-surface-variant)"
                            >
                                找找附近的机厅
                            </mdui-typography>
                        </div>
                    </div>
                </mdui-card>
            </a>
        </div>
    </div>
</template>

<style scoped>
    .header-content {
        display: flex;
        flex-direction: column;
        align-items: center;
        margin-bottom: 20px;
    }

    .favicon-image {
        width: 120px;
        height: 120px;
    }

    .project-title {
        margin-top: 5px;
        margin-bottom: -5px;
    }

    .page-content {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        min-height: calc(100vh - 64px - 6rem - var(--safe-top) - var(--safe-bottom));
        width: 100%;
        padding: 20px;
        padding-top: calc(20px + var(--announcement-height, 0px));
        box-sizing: border-box;
    }

    .announcement-list {
        position: fixed;
        left: calc(0.5rem + var(--content-left-padding));
        right: calc(0.5rem + var(--safe-right));
        z-index: 10;
        background-color: var(--mdui-color-surface);
        border-bottom: 1px solid var(--mdui-color-outline-variant);
        --announcement-height: auto;
    }

    .pwa-install-prompt {
        display: block;

        @media (display-mode: standalone) {
            display: none;
        }
    }

    .welcome-text {
        margin-bottom: 16px;
    }

    .rating-container {
        display: flex;
        justify-content: center;
        margin-top: 20px;
        margin-bottom: 5px;
    }

    .large-rating {
        transform: scale(1.2);
    }

    .loading-text {
        font-size: 1.1rem;
        margin-top: 10px;
        /* margin-bottom: 5px; */
    }

    .loading-text a {
        color: var(--mdui-color-primary);
        text-decoration: underline;
    }
    .loading-text a:hover {
        color: var(--mdui-color-primary-hover);
    }

    mdui-button {
        margin: 0;
    }
    mdui-card {
        text-align: center;
    }

    .links-section {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 16px;
        width: 100%;
        max-width: 600px;
    }

    @media (max-width: 460px) {
        .links-section {
            grid-template-columns: 1fr;
            gap: unset;
        }
    }

    .link-wrapper {
        text-decoration: none;
        color: inherit;
    }

    .link-card {
        width: 100%;
    }

    .link-content {
        display: flex;
        flex-direction: row;
        align-items: center;
        height: 100%;
        padding: 16px;
        gap: 16px;
    }

    .link-content mdui-icon {
        font-size: 24px;
        flex-shrink: 0;
    }

    .link-text {
        display: flex;
        flex-direction: column;
        gap: 2px;
        text-align: left;
    }

    .link-text mdui-typography[variant="title-medium"] {
        font-size: 14px;
        font-weight: 500;
        line-height: 1.2;
    }

    .link-text mdui-typography[variant="body-small"] {
        font-size: 12px;
        line-height: 1.2;
    }
</style>
