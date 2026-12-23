<script setup lang="ts">
    import { ref, watch } from "vue";
    import type { TextField } from "mdui";
    import { markDialogClosed, markDialogOpen } from "@/components/app/router";
    import { completeLXNSOAuth } from "./oauth";
    import { getLatestLXNSOAuthState } from "./oauthSession";

    const props = defineProps<{
        modelValue: boolean;
        /** The authorization just started; without one, the newest unfinished one is completed. */
        authorization: { url: string; state: string } | null;
    }>();
    const emit = defineEmits<{
        "update:modelValue": [value: boolean];
        complete: [];
    }>();
    const processing = ref(false);
    const code = ref("");
    const errorMessage = ref("");

    watch(
        () => props.modelValue,
        open => {
            if (!open) return;
            code.value = "";
            errorMessage.value = "";
        }
    );

    function openAuthorizePage() {
        if (props.authorization) window.open(props.authorization.url, "_blank", "noopener");
    }

    function requestClose() {
        emit("update:modelValue", false);
    }

    function handleClose(event: Event) {
        markDialogClosed(event);
        requestClose();
    }

    async function complete() {
        if (processing.value) return;
        processing.value = true;
        errorMessage.value = "";
        try {
            const state = props.authorization?.state ?? getLatestLXNSOAuthState();
            if (!state) throw new Error("没有进行中的授权，请重新授权");
            await completeLXNSOAuth(state, code.value);
            requestClose();
            emit("complete");
        } catch (error) {
            console.error("Failed to bind LXNS:", error);
            errorMessage.value = error instanceof Error ? error.message : "落雪绑定失败，请重试";
        } finally {
            processing.value = false;
        }
    }
</script>

<template>
    <mdui-dialog
        headline="落雪授权"
        :open="modelValue"
        :close-on-esc="!processing"
        @open.self="markDialogOpen"
        @close.self="handleClose"
    >
        <p>{{ errorMessage || "在落雪页面同意授权后，粘贴页面上显示的授权码。" }}</p>
        <mdui-text-field
            label="授权码"
            :value="code"
            :disabled="processing"
            @input="code = ($event.target as TextField).value"
            autocapitalize="off"
            autocomplete="off"
            autocorrect="off"
            spellcheck="false"
        ></mdui-text-field>
        <mdui-button slot="action" variant="text" :disabled="processing" @click="requestClose">
            关闭
        </mdui-button>
        <mdui-button
            slot="action"
            variant="text"
            v-if="authorization"
            :disabled="processing"
            @click="openAuthorizePage"
        >
            打开授权页
        </mdui-button>
        <mdui-button slot="action" :loading="processing" @click="complete">完成绑定</mdui-button>
    </mdui-dialog>
</template>
