<script setup lang="ts">
    import type { TextField } from "mdui";
    import type { SyncBindingInspection, SyncConflictPreference, SyncMergeConflictKind } from ".";
    import { confirm, snackbar } from "mdui";
    import { computed, nextTick, ref, shallowRef, watch } from "vue";
    import { markDialogClosed, markDialogOpen } from "@/components/app/router";
    import { useShared } from "@/components/app/shared";
    import { copyTextToClipboard } from "@/components/app/utils";
    import { exportScoreHistoryEvents } from "@/components/data/user/scoreHistory";
    import { useSyncStore } from "@/stores/sync";
    import { formatSyncAccountIdInput } from "./state";

    const shared = useShared();
    const syncStore = useSyncStore();
    const serviceUrl = ref("");
    const accessToken = ref("");
    const accountId = ref("");
    const accountIdField = ref<TextField | null>(null);
    const bindingDialogOpen = ref(false);
    const conflictDialogOpen = ref(false);
    const modes = [
        { id: "create", label: "创建新账户" },
        { id: "link", label: "绑定已有账户" },
    ] as const;
    const mode = ref<"create" | "link">("create");
    const direction = ref<"cloud" | "local" | null>(null);
    const localCounts = ref({ count: 0, events: 0 });
    const pendingInspection = shallowRef<SyncBindingInspection | null>(null);
    const directions = computed(
        () =>
            [
                {
                    id: "cloud",
                    label: "使用云端数据",
                    count: pendingInspection.value?.cloud.snapshot.users.length,
                    events: pendingInspection.value?.cloud.snapshot.scoreHistory.length,
                },
                { id: "local", label: "使用本机数据", ...localCounts.value },
            ] as const
    );

    const isBusy = computed(() => syncStore.status === "syncing");
    const statusLabel = computed(() => {
        const labels: Record<string, string> = {
            unbound: "未绑定",
            idle: "等待同步",
            syncing: "同步中…",
            synced: "已同步",
            conflict: `需要处理冲突（${syncStore.conflict?.conflicts.length ?? 0} 项）`,
            error: syncStore.lastError ? `同步失败（${syncStore.lastError}）` : "同步失败",
        };
        return labels[syncStore.status] ?? syncStore.status;
    });
    const formattedLastSyncedAt = computed(() => {
        if (!syncStore.lastSyncedAt) return "尚未完成";
        return new Date(syncStore.lastSyncedAt).toLocaleString();
    });

    watch(accountId, async value => {
        const formatted = formatSyncAccountIdInput(value);
        if (formatted === value) return;
        const field = accountIdField.value;
        const caret = field?.shadowRoot?.querySelector("input")?.selectionStart ?? value.length;
        accountId.value = formatted;
        // Replacing the value moves the caret to the end; put it back after the typed character.
        await nextTick();
        await field?.updateComplete;
        const position = formatSyncAccountIdInput(value.slice(0, caret)).length;
        field?.setSelectionRange(position, position);
    });

    async function confirmSecurityWarning(): Promise<boolean> {
        return confirm({
            headline: "启用自托管云端同步？",
            description:
                "将上传本浏览器保存的全部用户数据、完整成绩历史、设置及第三方访问凭据。访问 Token 不提供端到端加密，自托管服务的部署者可以读取这些数据。",
            confirmText: "我了解并继续",
            cancelText: "取消",
            closeOnEsc: true,
            closeOnOverlayClick: true,
            onOpen: markDialogOpen,
            onClose: markDialogClosed,
        })
            .then(() => true)
            .catch(() => false);
    }

    function showError(prefix: string, error: unknown): void {
        console.error(prefix, error);
        snackbar({
            message: `${prefix}：${error instanceof Error ? error.message : "未知错误"}`,
            autoCloseDelay: 3_000,
        });
    }

    async function createAccount(): Promise<void> {
        if (!(await confirmSecurityWarning())) return;
        try {
            await syncStore.createAccount({
                serviceUrl: serviceUrl.value,
                accessToken: accessToken.value,
            });
            accountId.value = syncStore.binding?.accountId ?? "";
            accessToken.value = "";
            snackbar({ message: `同步账户 ${accountId.value} 创建成功`, autoCloseDelay: 2_000 });
        } catch (error) {
            showError("创建同步账户失败", error);
        }
    }

    async function inspectBinding(): Promise<void> {
        if (!(await confirmSecurityWarning())) return;
        try {
            direction.value = null;
            localCounts.value = {
                count: shared.users.length,
                events: (await exportScoreHistoryEvents()).length,
            };
            pendingInspection.value = await syncStore.inspectBinding({
                serviceUrl: serviceUrl.value,
                accessToken: accessToken.value,
                accountId: accountId.value,
            });
            const isLocalEmpty =
                !localCounts.value.count && !localCounts.value.events && !shared.favorites.length;
            if (isLocalEmpty) await finishBinding("cloud");
            else bindingDialogOpen.value = true;
        } catch (error) {
            showError("读取云端数据失败", error);
        }
    }

    async function finishBinding(direction: "cloud" | "local"): Promise<void> {
        const inspection = pendingInspection.value;
        if (!inspection) return;
        bindingDialogOpen.value = false;
        try {
            await syncStore.finishBinding(inspection, direction);
            accessToken.value = "";
            snackbar({ message: "同步账户绑定成功", autoCloseDelay: 1_500 });
        } catch (error) {
            showError("绑定同步账户失败", error);
        }
    }

    async function syncNow(): Promise<void> {
        try {
            await syncStore.syncNow();
            if (syncStore.conflict) conflictDialogOpen.value = true;
            else snackbar({ message: "同步完成", autoCloseDelay: 1_000 });
        } catch (error) {
            showError("同步失败", error);
        }
    }

    async function disconnect(): Promise<void> {
        const accepted = await confirm({
            headline: "解除当前设备的同步绑定？",
            description: "本地用户数据不会删除；服务端账户和其他设备也不会受到影响。",
            confirmText: "解除绑定",
            cancelText: "取消",
            closeOnEsc: true,
            closeOnOverlayClick: true,
            onOpen: markDialogOpen,
            onClose: markDialogClosed,
        })
            .then(() => true)
            .catch(() => false);
        if (!accepted) return;
        try {
            await syncStore.disconnect();
            snackbar({ message: "已解除此设备的同步绑定", autoCloseDelay: 1_500 });
        } catch (error) {
            showError("解除绑定失败", error);
        }
    }

    function openConflictDialog(): void {
        conflictDialogOpen.value = true;
    }

    async function resolveConflict(preference: SyncConflictPreference): Promise<void> {
        conflictDialogOpen.value = false;
        try {
            await syncStore.resolveConflict(preference);
            snackbar({ message: "冲突已处理并完成同步", autoCloseDelay: 1_500 });
        } catch (error) {
            showError("处理同步冲突失败", error);
        }
    }

    function conflictLabel(path: string): string {
        if (path.startsWith("users.")) return "游戏用户数据";
        if (path.startsWith("favorites.")) return "收藏夹";
        if (path.startsWith("appSettings.")) return "显示设置";
        if (path.startsWith("nearcadeData.")) return "Nearcade 设置";
        if (path.startsWith("scoreHistory.")) return "成绩历史事件";
        if (path === "historyGeneration") return "成绩历史清除状态";
        return "同步数据";
    }

    function conflictKindLabel(kind: SyncMergeConflictKind): string {
        const labels: Record<SyncMergeConflictKind, string> = {
            value: "本地和云端修改了同一个字段",
            "add-add": "本地和云端新增了不同内容",
            "delete-edit": "一侧删除，另一侧继续修改",
            order: "本地和云端采用了互不兼容的排序",
            "history-event": "同一历史事件具有不同内容",
            "history-generation": "两侧分别清除了成绩历史",
        };
        return labels[kind];
    }

    function conflictValue(value: unknown, path: string): string {
        if (value === undefined) return "已删除";
        if (value === null) return "空值";
        if (/token|auth|api[_-]?key/i.test(path)) return "敏感内容已隐藏";
        if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
            return String(value);
        }
        if (Array.isArray(value)) {
            if (path.endsWith(".__order")) return value.join(" → ");
            return `${value.length} 项内容`;
        }
        return "已保留一组数据（详细内容已隐藏）";
    }

    function handleBindingDialogClose(event: Event): void {
        markDialogClosed(event);
        pendingInspection.value = null;
        bindingDialogOpen.value = false;
    }

    function handleConflictDialogClose(event: Event): void {
        markDialogClosed(event);
        conflictDialogOpen.value = false;
    }
</script>

<template>
    <mdui-card variant="filled" class="settings-item">
        <h2>云端同步</h2>
        <br />

        <p v-if="!syncStore.initialized" role="status">
            {{ syncStore.lastError || "正在读取同步设置…" }}
        </p>
        <template v-else-if="syncStore.isBound">
            <div class="setting-row">
                <span class="setting-label">同步状态</span>
                <span
                    class="setting-value"
                    :class="{
                        'status-error': syncStore.status === 'error',
                        'status-warning': syncStore.status === 'conflict',
                    }"
                >
                    {{ statusLabel }}
                </span>
            </div>
            <div class="setting-row">
                <span class="setting-label">同步账户</span>
                <span class="account-id">
                    <span class="setting-value font-mono">{{ syncStore.binding?.accountId }}</span>
                    <mdui-button-icon
                        icon="content_copy"
                        aria-label="复制同步账户 ID"
                        @click="copyTextToClipboard(syncStore.binding?.accountId ?? '')"
                    />
                </span>
            </div>
            <div class="setting-row">
                <span class="setting-label">服务地址</span>
                <span class="setting-value font-mono">{{ syncStore.binding?.serviceUrl }}</span>
            </div>
            <div class="setting-row">
                <span class="setting-label">上次同步</span>
                <span class="setting-value">{{ formattedLastSyncedAt }}</span>
            </div>

            <div class="btns-container">
                <mdui-button v-if="syncStore.conflict" variant="tonal" @click="openConflictDialog">
                    处理冲突
                </mdui-button>
                <mdui-button variant="tonal" :disabled="isBusy" @click="syncNow">
                    {{ isBusy ? "同步中…" : "立即同步" }}
                </mdui-button>
                <mdui-button variant="tonal" :disabled="isBusy" @click="disconnect">
                    解除绑定
                </mdui-button>
            </div>
        </template>

        <template v-else>
            <p class="dialog-desc">
                使用自己的 SaltNet Sync 服务，在设备间同步用户、成绩历史、收藏夹和设置。
            </p>
            <div class="modes">
                <button
                    v-for="option in modes"
                    :key="option.id"
                    type="button"
                    :aria-pressed="mode === option.id"
                    :disabled="isBusy"
                    @click="mode = option.id"
                >
                    {{ option.label }}
                </button>
            </div>
            <div class="fields-container">
                <mdui-text-field
                    v-model="serviceUrl"
                    label="同步服务地址"
                    placeholder="https://your-worker.example.workers.dev"
                    autocomplete="url"
                    clearable
                />
                <mdui-text-field
                    v-model="accessToken"
                    label="访问 Token"
                    type="password"
                    autocomplete="current-password"
                    toggle-password
                    clearable
                />
                <mdui-text-field
                    v-if="mode === 'link'"
                    ref="accountIdField"
                    v-model="accountId"
                    label="同步账户 ID"
                    placeholder="例如 AB12-CD34"
                    autocapitalize="characters"
                    autocomplete="off"
                    clearable
                />
            </div>
            <p class="hint">
                {{
                    mode === "link"
                        ? "在已绑定设备的「云端同步」中查看账户 ID。下一步可选择使用哪份数据。"
                        : "首次使用时创建账户，上传本机数据。其他设备请绑定同一个账户。"
                }}
            </p>
            <div class="btns-container">
                <mdui-button
                    :disabled="
                        isBusy ||
                        !serviceUrl.trim() ||
                        !accessToken.trim() ||
                        (mode === 'link' && !accountId.trim())
                    "
                    @click="mode === 'link' ? inspectBinding() : createAccount()"
                >
                    {{ isBusy ? "连接中…" : mode === "link" ? "读取云端数据" : "创建同步账户" }}
                </mdui-button>
            </div>
        </template>
    </mdui-card>

    <mdui-dialog
        :open="bindingDialogOpen"
        headline="选择首次绑定方式"
        close-on-esc
        close-on-overlay-click
        @open.self="markDialogOpen"
        @close.self="handleBindingDialogClose"
    >
        <p class="dialog-desc">
            首次绑定会完整覆盖另一侧的用户、成绩历史、收藏夹和设置。建议先导出备份。
        </p>
        <button
            v-for="option in directions"
            :key="option.id"
            type="button"
            class="choice-card"
            :aria-pressed="direction === option.id"
            @click="direction = option.id"
        >
            <strong>{{ option.label }}</strong>
            <span>{{ option.count }} 位用户 · {{ option.events }} 条成绩历史</span>
        </button>
        <mdui-button slot="action" variant="text" @click="bindingDialogOpen = false">
            取消
        </mdui-button>
        <mdui-button
            slot="action"
            :disabled="!direction || isBusy"
            @click="direction && finishBinding(direction)"
        >
            {{
                direction === "local"
                    ? "覆盖云端并绑定"
                    : direction === "cloud"
                      ? "覆盖本机并绑定"
                      : "请选择数据来源"
            }}
        </mdui-button>
    </mdui-dialog>

    <mdui-dialog
        :open="conflictDialogOpen"
        headline="处理同步冲突"
        close-on-esc
        close-on-overlay-click
        @open.self="markDialogOpen"
        @close.self="handleConflictDialogClose"
    >
        <p class="dialog-desc">
            能够安全合并的修改已经保留。以下 {{ syncStore.conflict?.conflicts.length ?? 0 }}
            项无法判断意图，请一次选择所有冲突项优先采用本地或云端版本。
        </p>
        <div class="conflict-list">
            <div
                v-for="item in syncStore.conflict?.conflicts ?? []"
                :key="item.id"
                class="conflict-item"
            >
                <strong>{{ conflictLabel(item.path) }}</strong>
                <code>{{ item.path }}</code>
                <span>{{ conflictKindLabel(item.kind) }}</span>
                <div class="conflict-values">
                    <span>本地：{{ conflictValue(item.local, item.path) }}</span>
                    <span>云端：{{ conflictValue(item.cloud, item.path) }}</span>
                </div>
            </div>
        </div>
        <mdui-button slot="action" variant="text" @click="conflictDialogOpen = false">
            稍后处理
        </mdui-button>
        <mdui-button slot="action" variant="tonal" @click="resolveConflict('local')">
            冲突项使用本地
        </mdui-button>
        <mdui-button slot="action" variant="tonal" @click="resolveConflict('cloud')">
            冲突项使用云端
        </mdui-button>
    </mdui-dialog>
</template>

<style scoped>
    .settings-item {
        width: 1000px;
        max-width: 90%;
        padding: 15px 20px;
        box-sizing: border-box;
    }

    h2 {
        margin: 0;
    }

    .btns-container {
        display: flex;
        flex-direction: row-reverse;
        gap: 20px;
        margin-top: 14px;
    }

    .setting-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 16px;
        padding: 10px 0;
    }

    .setting-label {
        color: rgb(var(--mdui-color-on-surface));
        flex-shrink: 0;
    }

    .setting-value {
        color: rgb(var(--mdui-color-on-surface-variant));
        text-align: right;
        overflow-wrap: anywhere;
    }

    .setting-value.font-mono {
        font-family: monospace;
        font-size: 0.9em;
    }

    .account-id {
        display: flex;
        align-items: center;
        gap: 4px;
        /* Keep the row as tall as the others. */
        margin-block: -10px;
    }

    .fields-container {
        display: flex;
        flex-direction: column;
        gap: 12px;
        margin: 6px 0;
    }

    .fields-container mdui-text-field {
        width: 100%;
        --mdui-comp-text-field-container-shape: 8px;
    }

    .status-error {
        color: rgb(var(--mdui-color-error));
    }

    .status-warning {
        color: rgb(var(--mdui-color-tertiary));
    }

    .dialog-desc {
        margin-top: 0;
        color: rgb(var(--mdui-color-on-surface-variant));
    }

    .modes {
        display: flex;
        padding: 4px;
        border-radius: 24px;
        background: rgb(var(--mdui-color-surface-container-high));
        margin-bottom: 18px;
    }
    button {
        font: inherit;
        color: inherit;
        background: transparent;
        border: 0;
        cursor: pointer;
    }
    .modes button {
        flex: 1;
        border-radius: 20px;
        min-height: 40px;
        font-size: 14px;
    }
    button[aria-pressed="true"] {
        color: rgb(var(--mdui-color-on-secondary-container));
        background: rgb(var(--mdui-color-secondary-container));
    }
    .hint {
        font-size: 14px;
        color: rgb(var(--mdui-color-on-surface-variant));
    }
    .choice-card {
        width: 100%;
        text-align: left;
        display: flex;
        flex-direction: column;
        gap: 4px;
        padding: 12px 16px;
        margin: 10px 0;
        border-radius: 8px;
        background: rgb(var(--mdui-color-surface-container-high));
        cursor: pointer;
        transition: background-color 0.2s ease;
    }

    .choice-card[aria-pressed="false"]:hover {
        background: rgb(var(--mdui-color-surface-container-highest));
    }

    .choice-card span {
        color: rgb(var(--mdui-color-on-surface-variant));
        font-size: 0.875rem;
    }

    .conflict-list {
        display: grid;
        gap: 12px;
        max-height: 50vh;
        overflow-y: auto;
        margin: 16px 0;
    }

    .conflict-item {
        display: flex;
        flex-direction: column;
        gap: 6px;
        padding: 12px;
        border-radius: 8px;
        background: rgb(var(--mdui-color-surface-container-high));
    }

    .conflict-item code {
        font-size: 0.85rem;
        color: rgb(var(--mdui-color-primary));
        overflow-wrap: anywhere;
    }

    .conflict-item span {
        color: rgb(var(--mdui-color-on-surface-variant));
        font-size: 0.875rem;
    }

    .conflict-values {
        display: grid;
        gap: 4px;
        padding-top: 8px;
        border-top: 1px solid rgb(var(--mdui-color-outline-variant));
        font-size: 0.875rem;
    }

    mdui-dialog::part(panel) {
        max-width: 600px;
    }

    @media (max-width: 560px) {
        .setting-row {
            flex-direction: column;
            align-items: flex-start;
            gap: 8px;
        }

        .setting-value {
            text-align: left;
        }

        .btns-container {
            flex-direction: column-reverse;
            align-items: stretch;
            gap: 10px;
        }

        .btns-container mdui-button {
            width: 100%;
        }
    }
</style>
