<script setup lang="ts">
    import type { DivingFishAuth } from "@core/integrations/diving-fish/type";
    import type { DivingFishDeviceAuthorization } from "./oauth";
    import { snackbar } from "mdui";
    import { onBeforeUnmount, ref, watch } from "vue";
    import { markDialogClosed, markDialogOpen } from "@/components/app/router";
    import { pollDivingFishPairing, startDivingFishPairing } from "./oauth";

    const props = withDefaults(
        defineProps<{
            modelValue?: boolean;
            /** Shown on the Diving Fish consent page, so the user can tell which binding it is. */
            bindingLabel?: string | null;
        }>(),
        { modelValue: false, bindingLabel: null }
    );
    const emit = defineEmits<{
        "update:modelValue": [value: boolean];
        authorized: [auth: DivingFishAuth];
    }>();

    const SLOW_DOWN_EXTRA_SECONDS = 5;

    const pairing = ref<DivingFishDeviceAuthorization | null>(null);
    const loading = ref(false);
    const errorMessage = ref("");
    let session = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let polling = false;
    let interval = 5;

    function clearTimer() {
        if (timer) clearTimeout(timer);
        timer = null;
    }

    function stop() {
        session++;
        clearTimer();
        polling = false;
        document.removeEventListener("visibilitychange", pollWhenVisible);
    }

    function schedule(current: number) {
        clearTimer();
        timer = setTimeout(() => void poll(current), interval * 1000);
    }

    async function poll(current: number) {
        if (current !== session || polling || !pairing.value) return;
        if (Date.now() >= pairing.value.expiresAt) {
            stop();
            errorMessage.value = "配对码已过期，请重新获取";
            return;
        }
        polling = true;
        clearTimer();
        try {
            const result = await pollDivingFishPairing(pairing.value.deviceCode);
            if (current !== session) return;
            if (result.status === "authorized") {
                stop();
                emit("authorized", result.auth);
                emit("update:modelValue", false);
                return;
            }
            if (result.status === "slowDown") interval += SLOW_DOWN_EXTRA_SECONDS;
            schedule(current);
        } catch (error) {
            if (current !== session) return;
            stop();
            console.error("Failed to authorize with Diving Fish:", error);
            errorMessage.value = error instanceof Error ? error.message : "水鱼授权失败，请重试";
        } finally {
            polling = false;
        }
    }

    // Timers stall while an installed app sits in the background; check as soon as it is back.
    function pollWhenVisible() {
        if (document.visibilityState === "visible") void poll(session);
    }

    async function start() {
        stop();
        const current = session;
        pairing.value = null;
        errorMessage.value = "";
        loading.value = true;
        try {
            const result = await startDivingFishPairing(props.bindingLabel);
            if (current !== session) return;
            pairing.value = result;
            interval = result.interval;
            document.addEventListener("visibilitychange", pollWhenVisible);
            schedule(current);
        } catch (error) {
            if (current !== session) return;
            console.error("Failed to start Diving Fish pairing:", error);
            errorMessage.value =
                error instanceof Error ? error.message : "无法获取水鱼配对码，请重试";
        } finally {
            if (current === session) loading.value = false;
        }
    }

    function openVerificationPage() {
        if (!pairing.value) return;
        window.open(pairing.value.verificationUriComplete, "_blank", "noopener");
    }

    async function copyUserCode() {
        if (!pairing.value) return;
        try {
            await navigator.clipboard.writeText(pairing.value.userCode);
            snackbar({ message: "已复制配对码", autoCloseDelay: 1500 });
        } catch (error) {
            console.error("Failed to copy the pairing code:", error);
            snackbar({ message: "复制失败，请手动输入配对码", autoCloseDelay: 2000 });
        }
    }

    function close(event: Event) {
        markDialogClosed(event);
        stop();
        loading.value = false;
        emit("update:modelValue", false);
    }

    watch(
        () => props.modelValue,
        open => {
            if (open) void start();
            else stop();
        },
        { immediate: true }
    );

    onBeforeUnmount(stop);
</script>

<template>
    <mdui-dialog
        headline="授权水鱼账号"
        :open="modelValue"
        close-on-esc
        @open.self="markDialogOpen"
        @close.self="close"
    >
        <p v-if="loading">正在获取配对码……</p>
        <template v-else-if="errorMessage">
            <p>{{ errorMessage }}</p>
        </template>
        <template v-else-if="pairing">
            <p>点击下方按钮打开水鱼授权页，登录后确认配对码一致，再点同意。</p>
            <div class="user-code" @click="copyUserCode">
                {{ pairing.userCode }}
            </div>
            <p class="hint">
                也可以在任意设备上打开 {{ pairing.verificationUri }} 并输入配对码。授权完成后回到
                SaltNet，绑定会自动完成。不要把配对码发给别人。
            </p>
        </template>
        <mdui-button slot="action" variant="text" @click="emit('update:modelValue', false)">
            取消
        </mdui-button>
        <mdui-button v-if="errorMessage" slot="action" @click="start">重新获取</mdui-button>
        <mdui-button v-else-if="pairing" slot="action" @click="openVerificationPage">
            打开水鱼授权页
        </mdui-button>
    </mdui-dialog>
</template>

<style scoped>
    .user-code {
        margin: 16px 0;
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
        font-size: 2rem;
        letter-spacing: 0.15em;
        text-align: center;
        cursor: pointer;
        user-select: all;
    }

    .hint {
        font-size: 0.875rem;
        opacity: 0.8;
    }
</style>
