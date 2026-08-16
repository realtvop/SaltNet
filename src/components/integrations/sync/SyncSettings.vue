<template>
    <mdui-card variant="filled" class="sync-settings">
        <div class="sync-heading">
            <h2>云端同步</h2>
            <mdui-chip v-if="syncStore.isBound" :icon="statusIcon">
                {{ statusLabel }}
            </mdui-chip>
        </div>
        <p class="sync-subtitle">同步本浏览器内的全部用户数据、设置、收藏夹与成绩历史</p>
        <br />

        <template v-if="syncStore.isBound">
            <div class="setting-row">
                <span class="setting-label">同步账户</span>
                <code class="setting-value code">{{ syncStore.binding?.accountId }}</code>
            </div>
            <div class="setting-row">
                <span class="setting-label">服务地址</span>
                <code class="setting-value code">{{ syncStore.binding?.serviceUrl }}</code>
            </div>
            <div class="setting-row">
                <span class="setting-label">上次同步</span>
                <span class="setting-value">{{ formattedLastSyncedAt }}</span>
            </div>

            <div v-if="syncStore.lastError" class="error-banner">
                <mdui-icon name="error_outline"></mdui-icon>
                <span>{{ syncStore.lastError }}</span>
            </div>

            <div v-if="syncStore.conflict" class="warning-banner">
                <mdui-icon name="warning"></mdui-icon>
                <span>
                    检测到
                    {{ syncStore.conflict.conflicts.length }} 项无法自动合并的修改，需要集中处理。
                </span>
            </div>

            <div class="btns-container">
                <mdui-button v-if="syncStore.conflict" variant="filled" @click="openConflictDialog">
                    处理冲突
                </mdui-button>
                <mdui-button variant="tonal" :disabled="isBusy" @click="syncNow">
                    {{ isBusy ? "同步中…" : "立即同步" }}
                </mdui-button>
                <mdui-button variant="text" :disabled="isBusy" @click="disconnect">
                    解除绑定
                </mdui-button>
            </div>
        </template>

        <template v-else>
            <div class="security-note">
                <mdui-icon name="info--outlined"></mdui-icon>
                <span>
                    同步数据包含水鱼、LXNS、Nearcade 等第三方凭据。访问 Token
                    只负责请求鉴权；自托管服务的部署者仍可读取云端数据。
                </span>
            </div>
            <div class="fields">
                <mdui-text-field
                    v-model="serviceUrl"
                    label="同步服务地址"
                    placeholder="https://your-worker.example.workers.dev"
                    autocomplete="url"
                    clearable
                ></mdui-text-field>
                <mdui-text-field
                    v-model="accessToken"
                    label="访问 Token"
                    type="password"
                    autocomplete="current-password"
                    toggle-password
                    clearable
                ></mdui-text-field>
                <mdui-text-field
                    v-model="accountId"
                    label="已有同步账户 ID（绑定其他设备时填写）"
                    placeholder="XXXX-XXXX"
                    maxlength="9"
                    clearable
                ></mdui-text-field>
            </div>
            <div v-if="syncStore.lastError" class="error-banner">
                <mdui-icon name="error_outline"></mdui-icon>
                <span>{{ syncStore.lastError }}</span>
            </div>
            <div class="btns-container">
                <mdui-button variant="filled" :disabled="isBusy" @click="createAccount">
                    创建新同步账户
                </mdui-button>
                <mdui-button variant="tonal" :disabled="isBusy" @click="inspectBinding">
                    绑定已有账户
                </mdui-button>
            </div>
        </template>
    </mdui-card>

    <mdui-dialog
        ref="bindingDialogRef"
        :open="bindingDialogOpen"
        headline="选择首次绑定方式"
        close-on-esc
        close-on-overlay-click
        @open.self="markDialogOpen"
        @close.self="handleBindingDialogClose"
    >
        <p class="dialog-desc">
            云端账户当前版本为
            {{ pendingInspection?.cloud.revision }}。请选择哪一份数据作为新的完整副本：
        </p>
        <div class="choice-card" @click="finishBinding('cloud')">
            <strong>使用云端数据</strong>
            <span>完整替换本设备中的用户数据、收藏夹、设置和成绩历史。</span>
        </div>
        <div class="choice-card" @click="finishBinding('local')">
            <strong>使用本地数据</strong>
            <span>条件覆盖云端完整数据；如果选择期间云端版本变化，本次操作会被拒绝。</span>
        </div>
        <mdui-button slot="action" variant="text" @click="bindingDialogRef.open = false">
            取消
        </mdui-button>
        <mdui-button slot="action" variant="tonal" @click="finishBinding('local')">
            使用本地数据
        </mdui-button>
        <mdui-button slot="action" variant="filled" @click="finishBinding('cloud')">
            使用云端数据
        </mdui-button>
    </mdui-dialog>

    <mdui-dialog
        ref="conflictDialogRef"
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
        <mdui-button slot="action" variant="text" @click="conflictDialogRef.open = false">
            稍后处理
        </mdui-button>
        <mdui-button slot="action" variant="tonal" @click="resolveConflict('local')">
            冲突项使用本地
        </mdui-button>
        <mdui-button slot="action" variant="filled" @click="resolveConflict('cloud')">
            冲突项使用云端
        </mdui-button>
    </mdui-dialog>
</template>

<script setup lang="ts">
    import { computed, ref, shallowRef } from "vue";
    import { confirm, snackbar } from "mdui";
    import { markDialogClosed, markDialogOpen } from "@/components/app/router";
    import type { SyncBindingInspection, SyncConflictPreference, SyncMergeConflictKind } from ".";
    import { useSyncStore } from "@/stores/sync";

    const syncStore = useSyncStore();
    const serviceUrl = ref("");
    const accessToken = ref("");
    const accountId = ref("");
    const bindingDialogOpen = ref(false);
    const conflictDialogOpen = ref(false);
    const bindingDialogRef = ref<any>(null);
    const conflictDialogRef = ref<any>(null);
    const pendingInspection = shallowRef<SyncBindingInspection | null>(null);

    const isBusy = computed(() => syncStore.status === "syncing");
    const statusIcon = computed(() => {
        switch (syncStore.status) {
            case "syncing":
                return "sync";
            case "error":
                return "error_outline";
            case "conflict":
                return "warning";
            case "synced":
            case "idle":
            default:
                return "cloud_done";
        }
    });
    const statusLabel = computed(() => {
        const labels = {
            unbound: "未绑定",
            idle: "等待同步",
            syncing: "同步中",
            synced: "已同步",
            conflict: "需要处理冲突",
            error: "同步失败",
        } as const;
        return labels[syncStore.status];
    });
    const formattedLastSyncedAt = computed(() => {
        if (!syncStore.lastSyncedAt) return "尚未完成";
        return new Date(syncStore.lastSyncedAt).toLocaleString();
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
            pendingInspection.value = await syncStore.inspectBinding({
                serviceUrl: serviceUrl.value,
                accessToken: accessToken.value,
                accountId: accountId.value,
            });
            bindingDialogOpen.value = true;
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
        bindingDialogOpen.value = false;
    }

    function handleConflictDialogClose(event: Event): void {
        markDialogClosed(event);
        conflictDialogOpen.value = false;
    }
</script>

<style scoped>
    .sync-settings {
        width: 100%;
        box-sizing: border-box;
    }

    h2 {
        margin: 0;
    }

    .sync-heading {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 16px;
    }

    .sync-subtitle {
        margin: 4px 0 0 0;
        font-size: 0.875rem;
        color: rgb(var(--mdui-color-on-surface-variant));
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

    .setting-value.code {
        font-family: monospace;
        font-size: 0.9em;
        background: rgb(var(--mdui-color-surface-container-high));
        padding: 2px 6px;
        border-radius: 4px;
        user-select: all;
    }

    .security-note {
        display: flex;
        align-items: flex-start;
        gap: 10px;
        padding: 12px 14px;
        margin: 8px 0 16px 0;
        border-radius: 8px;
        background: rgb(var(--mdui-color-surface-container-high));
        color: rgb(var(--mdui-color-on-surface-variant));
        font-size: 0.875rem;
        line-height: 1.5;
    }

    .security-note mdui-icon {
        flex-shrink: 0;
        font-size: 1.25rem;
        color: rgb(var(--mdui-color-primary));
        margin-top: 2px;
    }

    .fields {
        display: flex;
        flex-direction: column;
        gap: 12px;
        margin: 12px 0;
    }

    mdui-text-field {
        width: 100%;
    }

    .btns-container {
        display: flex;
        flex-direction: row-reverse;
        align-items: center;
        gap: 16px;
        margin-top: 16px;
        flex-wrap: wrap;
    }

    .error-banner {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 10px 14px;
        margin: 10px 0;
        border-radius: 8px;
        color: rgb(var(--mdui-color-error));
        background: rgb(var(--mdui-color-error-container));
        font-size: 0.875rem;
    }

    .warning-banner {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 10px 14px;
        margin: 10px 0;
        border-radius: 8px;
        color: rgb(var(--mdui-color-on-tertiary-container));
        background: rgb(var(--mdui-color-tertiary-container));
        font-size: 0.875rem;
    }

    .dialog-desc {
        margin-top: 0;
        color: rgb(var(--mdui-color-on-surface-variant));
        font-size: 0.875rem;
    }

    .choice-card {
        display: flex;
        flex-direction: column;
        gap: 4px;
        padding: 12px 16px;
        margin: 8px 0;
        border-radius: 8px;
        background: rgb(var(--mdui-color-surface-container-high));
        cursor: pointer;
        transition: background-color 0.2s ease;
    }

    .choice-card:hover {
        background: rgb(var(--mdui-color-surface-container-highest));
    }

    .choice-card span {
        color: rgb(var(--mdui-color-on-surface-variant));
        font-size: 0.875rem;
    }

    .conflict-list {
        display: flex;
        flex-direction: column;
        gap: 10px;
        max-height: 50vh;
        overflow-y: auto;
        margin: 12px 0;
    }

    .conflict-item {
        display: flex;
        flex-direction: column;
        gap: 6px;
        padding: 12px 14px;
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
        display: flex;
        flex-direction: column;
        gap: 4px;
        padding-top: 8px;
        border-top: 1px solid rgb(var(--mdui-color-outline-variant));
        font-size: 0.875rem;
    }

    mdui-dialog {
        max-width: 600px;
    }

    @media (max-width: 560px) {
        .setting-row {
            flex-direction: column;
            align-items: flex-start;
            gap: 4px;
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
