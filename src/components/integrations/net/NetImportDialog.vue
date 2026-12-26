<script setup lang="ts">
    import { computed, ref, shallowRef, watch } from "vue";
    import { snackbar } from "mdui";
    import type { SyncUpdate } from "@core/sync/type";
    import type { User } from "@core/user/type";
    import { createNetSyncUpdate, matchNetScores } from "@core/integrations/net/match";
    import type { NetMatchResult } from "@core/integrations/net/match";
    import { NET_ORIGINS } from "@core/integrations/net/type";
    import { getGameServerName } from "@core/music/server";
    import { existingScoresForSync } from "@core/sync/sync";
    import { getUserDisplayName, getUserServer } from "@core/user/type";
    import { toHalfWidth } from "@core/util/toHalfWidth";
    import { markDialogClosed, markDialogOpen } from "@/components/app/router";
    import { useShared } from "@/components/app/shared";
    import { getMusicInfoAsync, serverVersions } from "@/components/data/music";
    import { createUserUid } from "@/components/data/user/scoreHistory";
    import { applyUserUpdate } from "@/components/data/user/update/applyUpdate";
    import {
        netImportOpen,
        netImportPayload,
        netImportUserUid,
        receiveNetScores,
        showNetScores,
    } from "./session";
    import { isSegaIdEnabled } from "./credentials";
    import { signInToNet, toNetUpdate } from "./signIn";

    const NEW_USER = "new";
    const DIFFICULTY_NAMES = ["BASIC", "ADVANCED", "EXPERT", "MASTER", "Re:MASTER"];

    const shared = useShared();
    const pasted = ref("");
    const errorMessage = ref("");
    const sid = ref("");
    const password = ref("");
    const progress = ref<number | null>(null);
    let signingIn: AbortController | null = null;
    const target = ref(NEW_USER);
    const matched = shallowRef<NetMatchResult | null>(null);

    const targets = computed(() => {
        const server = netImportPayload.value?.server;
        return shared.users.filter(user => user.uid && getUserServer(user) === server);
    });
    const currentVersion = computed(
        () => netImportPayload.value && serverVersions[netImportPayload.value.server]
    );

    function defaultTarget(name: string): string {
        const asked = targets.value.find(user => user.uid === netImportUserUid.value);
        const same = targets.value.filter(user => toHalfWidth(user.data.name ?? "") === name);
        // A user without scores is waiting for its first import.
        const empty = targets.value.filter(user => !user.data.detailed && !user.data.b50);
        const user =
            asked ??
            (same.length === 1 ? same[0] : undefined) ??
            (empty.length === 1 ? empty[0] : undefined);
        return user?.uid ?? NEW_USER;
    }

    watch(netImportPayload, async payload => {
        matched.value = null;
        errorMessage.value = "";
        if (!payload) return;
        target.value = defaultTarget(toHalfWidth(payload.player.name));
        const music = await getMusicInfoAsync(payload.server).catch(() => null);
        if (netImportPayload.value !== payload) return;
        if (music) matched.value = matchNetScores(payload, music);
        else errorMessage.value = "曲目数据加载失败，请稍后重试";
    });
    watch(netImportOpen, open => {
        if (open) return;
        signingIn?.abort();
        password.value = "";
        pasted.value = "";
        errorMessage.value = "";
        netImportPayload.value = null;
        netImportUserUid.value = null;
    });

    function readPasted(text: string) {
        pasted.value = text;
        errorMessage.value = "";
        if (!text.trim()) return;
        try {
            showNetScores(text);
        } catch (error) {
            errorMessage.value = error instanceof Error ? error.message : "成绩数据无效";
        }
    }

    async function signIn() {
        const controller = new AbortController();
        signingIn = controller;
        errorMessage.value = "";
        progress.value = 0;
        try {
            const payload = await signInToNet(
                { sid: sid.value.trim(), password: password.value },
                {
                    signal: controller.signal,
                    onProgress: (done, total) => (progress.value = done / total),
                }
            );
            if (controller.signal.aborted) return;
            const findUser = () => shared.users.find(user => user.uid === netImportUserUid.value);
            const asked = findUser();
            if (!asked) {
                showNetScores(payload);
                return;
            }
            // Opened to update this user, so there is nothing to choose.
            const { update, unmatched } = await toNetUpdate(asked, payload);
            const user = findUser();
            if (controller.signal.aborted || !user) return;
            finishImport(user, update, unmatched);
        } catch (error) {
            if (controller.signal.aborted) return;
            console.error("Failed to read scores from NET:", error);
            errorMessage.value = error instanceof Error ? error.message : "读取失败，请稍后再试";
        } finally {
            if (signingIn === controller) {
                signingIn = null;
                progress.value = null;
            }
        }
    }

    async function paste() {
        try {
            readPasted(await navigator.clipboard.readText());
        } catch {
            errorMessage.value = "无法读取剪贴板，请在输入框里粘贴";
        }
    }

    async function copyBookmark() {
        const script = `${window.location.origin}/net-sync.js`;
        const code = `javascript:(()=>{const s=document.createElement("script");s.src="${script}?t="+Date.now();s.onerror=()=>alert("SaltNet 脚本加载失败");document.body.append(s)})()`;
        try {
            await navigator.clipboard.writeText(code);
            snackbar({ message: "已复制，请存为书签的网址", autoCloseDelay: 3000 });
        } catch {
            snackbar({ message: "复制失败，请允许访问剪贴板", autoCloseDelay: 3000 });
        }
    }

    function getTargetUser(): User {
        const existing = targets.value.find(user => user.uid === target.value);
        if (existing) return existing;
        shared.users.push({
            uid: createUserUid(),
            server: netImportPayload.value!.server,
            remark: null,
            divingFish: { name: null, importToken: null },
            lxns: { auth: null, name: null, id: null },
            inGame: { id: null, enabled: false, useFastUpdate: false },
            settings: { manuallyUpdate: false },
            data: { updateTime: null, name: null, rating: null },
        });
        return shared.users.at(-1)!;
    }

    function save() {
        const payload = netImportPayload.value;
        if (!payload || !matched.value) return;
        const user = getTargetUser();
        finishImport(
            user,
            createNetSyncUpdate(payload, matched.value, existingScoresForSync(user))
        );
    }

    function finishImport(user: User, update: SyncUpdate, unmatched = 0) {
        applyUserUpdate(user, user.uid!, update, createUserUid());
        netImportOpen.value = false;
        const message = `已导入 ${getUserDisplayName(user)} 的成绩`;
        snackbar({
            message: unmatched ? `${message}，${unmatched} 个成绩找不到对应曲目` : message,
            autoCloseDelay: unmatched ? 3000 : 2000,
        });
    }

    function close(event: Event) {
        markDialogClosed(event);
        netImportOpen.value = false;
    }

    void shared.dataLoaded.then(receiveNetScores);
</script>

<template>
    <mdui-dialog
        :open="netImportOpen"
        close-on-esc
        class="net-import"
        @open.self="markDialogOpen"
        @close.self="close"
    >
        <span slot="headline">从 NET 导入成绩</span>

        <p v-if="errorMessage" class="error" role="alert">{{ errorMessage }}</p>

        <template v-if="!netImportPayload">
            <form v-if="isSegaIdEnabled" class="sign-in" @submit.prevent="signIn">
                <mdui-text-field
                    label="SEGA ID"
                    :value="sid"
                    :disabled="progress !== null"
                    autocomplete="username"
                    autocapitalize="none"
                    spellcheck="false"
                    @input="sid = $event.target.value"
                ></mdui-text-field>
                <mdui-text-field
                    label="密码"
                    type="password"
                    toggle-password
                    :value="password"
                    :disabled="progress !== null"
                    autocomplete="current-password"
                    @input="password = $event.target.value"
                ></mdui-text-field>
                <p class="notice">密码会发到 SaltNet 服务器，仅用于这次登录，不保存</p>
                <mdui-linear-progress
                    v-if="progress !== null"
                    :value="progress || undefined"
                ></mdui-linear-progress>
                <mdui-button
                    type="submit"
                    full-width
                    :disabled="!sid.trim() || !password || progress !== null"
                >
                    登录并读取
                </mdui-button>
            </form>
            <div class="links">
                <mdui-button
                    variant="tonal"
                    :href="`${NET_ORIGINS.intl}/maimai-mobile/`"
                    target="_blank"
                    rel="noopener"
                >
                    打开国际服 NET
                </mdui-button>
                <mdui-button variant="text" @click="copyBookmark">复制书签脚本</mdui-button>
            </div>
            <mdui-text-field
                label="粘贴复制的数据"
                :value="pasted"
                rows="3"
                autocomplete="off"
                spellcheck="false"
                @input="readPasted($event.target.value)"
            >
                <mdui-button-icon
                    slot="end-icon"
                    icon="content_paste"
                    aria-label="粘贴"
                    @click="paste"
                ></mdui-button-icon>
            </mdui-text-field>
        </template>

        <template v-else>
            <dl class="summary">
                <dt>玩家</dt>
                <dd>
                    {{ toHalfWidth(netImportPayload.player.name) }}（{{
                        getGameServerName(netImportPayload.server)
                    }}）
                </dd>
                <dt>官方 Rating</dt>
                <dd>{{ netImportPayload.player.rating }}</dd>
                <template v-if="matched">
                    <template v-if="matched.rating !== netImportPayload.player.rating">
                        <dt>按成绩计算</dt>
                        <dd>{{ matched.rating }}</dd>
                    </template>
                    <dt>成绩</dt>
                    <dd>{{ matched.records.length }} 个</dd>
                </template>
            </dl>
            <p v-if="currentVersion && currentVersion !== netImportPayload.gameVersion">
                NET 已是 {{ netImportPayload.gameVersion }}，曲目数据还是 {{ currentVersion }}
            </p>
            <details v-if="matched?.unmatched.length">
                <summary>{{ matched.unmatched.length }} 个成绩找不到对应曲目，不会导入</summary>
                <ul>
                    <li
                        v-for="record in matched.unmatched"
                        :key="`${record.type}-${record.difficulty}-${record.genre}-${record.title}`"
                    >
                        {{ record.title }}（{{ record.type }}
                        {{ DIFFICULTY_NAMES[record.difficulty] }}）
                    </li>
                </ul>
            </details>
            <p v-if="targets.length" class="targets-label">导入到</p>
            <mdui-radio-group
                v-if="targets.length"
                :value="target"
                class="targets"
                @change="target = $event.target.value"
            >
                <mdui-radio v-for="user in targets" :key="user.uid" :value="user.uid">
                    {{ getUserDisplayName(user, "未知") }}
                </mdui-radio>
                <mdui-radio :value="NEW_USER">新建用户</mdui-radio>
            </mdui-radio-group>
        </template>

        <mdui-button slot="action" variant="text" @click="netImportOpen = false">取消</mdui-button>
        <mdui-button
            v-if="netImportPayload"
            slot="action"
            :disabled="!matched?.records.length"
            @click="save"
        >
            导入
        </mdui-button>
    </mdui-dialog>
</template>

<style scoped>
    .sign-in {
        display: grid;
        gap: 0.75rem;
        margin-bottom: 1.5rem;
    }
    .links {
        display: flex;
        flex-wrap: wrap;
        gap: 0.5rem;
        margin-bottom: 1rem;
    }
    .summary {
        display: grid;
        grid-template-columns: auto 1fr;
        gap: 0.5rem 1rem;
        margin: 0;
    }
    .summary dt {
        color: rgb(var(--mdui-color-on-surface-variant));
    }
    .summary dd {
        margin: 0;
        text-align: right;
        overflow-wrap: anywhere;
    }
    .targets-label {
        margin: 1rem 0 0;
    }
    .notice {
        margin: 0;
        color: rgb(var(--mdui-color-on-surface-variant));
        font-size: 0.875rem;
    }
    .error {
        margin: 0 0 1rem;
        color: rgb(var(--mdui-color-error));
    }
</style>
