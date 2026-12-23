import type {
    SaltNetSyncSnapshotV1,
    SyncBindingInput,
    SyncBindingInspection,
    SyncConflictPreference,
    SyncConflictResult,
    SyncResult,
} from "@/components/integrations/sync";
import { defineStore } from "pinia";
import { computed, ref, shallowRef, watch } from "vue";
import { useShared } from "@/components/app/shared";
import { hasPendingScoreHistoryWrites } from "@/components/data/user/scoreHistory";
import { hasPendingUserUpdates } from "@/components/data/user/update";
import {
    bindUsingCloud,
    bindUsingLocal,
    clearSyncClientState,
    createNewSyncAccount,
    inspectSyncBinding,
    loadSyncClientState,
    resolveSyncConflictWithPreference,
    synchronizeSaltNet,
} from "@/components/integrations/sync";

export type SyncUiStatus = "unbound" | "idle" | "syncing" | "synced" | "conflict" | "error";

function errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : "同步失败";
}

export const useSyncStore = defineStore("sync", () => {
    const shared = useShared();
    const status = ref<SyncUiStatus>("unbound");
    const binding = ref<Awaited<ReturnType<typeof loadSyncClientState>>["binding"]>(null);
    const lastSyncedAt = ref<number | null>(null);
    const lastError = ref<string | null>(null);
    const conflict = shallowRef<SyncConflictResult | null>(null);
    const initialized = ref(false);
    const isBound = computed(() => binding.value !== null);

    let applyingSnapshot = false;
    let scheduledSync: ReturnType<typeof setTimeout> | null = null;
    let activeOperation: Promise<unknown> | null = null;

    function localData() {
        return {
            users: shared.users,
            favorites: shared.favorites,
            appSettings: shared.appSettings,
            nearcadeData: shared.nearcadeData,
        };
    }

    function applySnapshot(snapshot: SaltNetSyncSnapshotV1): void {
        applyingSnapshot = true;
        try {
            shared.users = structuredClone(snapshot.users);
            shared.favorites = structuredClone(snapshot.favorites);
            shared.appSettings = structuredClone(snapshot.appSettings);
            shared.nearcadeData = structuredClone(snapshot.nearcadeData);
        } finally {
            applyingSnapshot = false;
        }
    }

    function ensureDataStable(): void {
        if (hasPendingUserUpdates() || hasPendingScoreHistoryWrites()) {
            throw new Error("仍有用户更新或成绩历史等待保存，请稍后重试");
        }
    }

    async function exclusive<T>(operation: () => Promise<T>): Promise<T> {
        if (activeOperation) throw new Error("另一项同步操作仍在进行");
        const promise = operation();
        activeOperation = promise;
        try {
            return await promise;
        } finally {
            activeOperation = null;
        }
    }

    function updateFromResult(result: SyncResult): void {
        binding.value = result.state.binding;
        if (result.status === "conflict") {
            conflict.value = result;
            status.value = "conflict";
            return;
        }
        conflict.value = null;
        lastError.value = null;
        lastSyncedAt.value = result.state.lastSyncedAt;
        applySnapshot(result.snapshot);
        status.value = "synced";
    }

    function requestSync(delay = 1_500): void {
        if (!initialized.value || !binding.value || applyingSnapshot || conflict.value) return;
        if (status.value === "synced") status.value = "idle";
        if (scheduledSync) clearTimeout(scheduledSync);
        scheduledSync = setTimeout(() => {
            scheduledSync = null;
            if (activeOperation) {
                requestSync(1_000);
                return;
            }
            if (hasPendingUserUpdates() || hasPendingScoreHistoryWrites()) {
                requestSync(2_000);
                return;
            }
            void syncNow().catch(error => console.error("Failed to sync:", error));
        }, delay);
    }

    async function syncNow(): Promise<SyncResult> {
        if (!binding.value) throw new Error("设备尚未绑定同步账户");
        return exclusive(async () => {
            ensureDataStable();
            status.value = "syncing";
            lastError.value = null;
            try {
                const result = await synchronizeSaltNet(localData());
                updateFromResult(result);
                return result;
            } catch (error) {
                lastError.value = errorMessage(error);
                status.value = "error";
                throw error;
            }
        });
    }

    async function createAccount(input: {
        serviceUrl: string;
        accessToken: string;
    }): Promise<void> {
        await exclusive(async () => {
            ensureDataStable();
            status.value = "syncing";
            lastError.value = null;
            try {
                const result = await createNewSyncAccount(localData(), input);
                binding.value = result.state.binding;
                lastSyncedAt.value = result.state.lastSyncedAt;
                conflict.value = null;
                status.value = "synced";
                requestSync(0);
            } catch (error) {
                lastError.value = errorMessage(error);
                status.value = binding.value ? "error" : "unbound";
                throw error;
            }
        });
    }

    async function inspectBinding(input: SyncBindingInput): Promise<SyncBindingInspection> {
        return exclusive(async () => {
            ensureDataStable();
            status.value = "syncing";
            lastError.value = null;
            try {
                const inspection = await inspectSyncBinding(input);
                status.value = binding.value ? "idle" : "unbound";
                return inspection;
            } catch (error) {
                lastError.value = errorMessage(error);
                status.value = binding.value ? "error" : "unbound";
                throw error;
            }
        });
    }

    async function finishBinding(
        inspection: SyncBindingInspection,
        direction: "cloud" | "local"
    ): Promise<void> {
        await exclusive(async () => {
            ensureDataStable();
            status.value = "syncing";
            lastError.value = null;
            try {
                const result =
                    direction === "cloud"
                        ? await bindUsingCloud(inspection)
                        : await bindUsingLocal(localData(), inspection);
                binding.value = result.state.binding;
                lastSyncedAt.value = result.state.lastSyncedAt;
                conflict.value = null;
                if (direction === "cloud") applySnapshot(result.snapshot);
                status.value = "synced";
                if (direction === "local") requestSync(0);
            } catch (error) {
                lastError.value = errorMessage(error);
                status.value = binding.value ? "error" : "unbound";
                throw error;
            }
        });
    }

    async function resolveConflict(preference: SyncConflictPreference): Promise<void> {
        const current = conflict.value;
        if (!current) throw new Error("没有待处理的同步冲突");
        await exclusive(async () => {
            status.value = "syncing";
            lastError.value = null;
            try {
                updateFromResult(await resolveSyncConflictWithPreference(current, preference));
            } catch (error) {
                lastError.value = errorMessage(error);
                status.value = "error";
                throw error;
            }
        });
    }

    async function disconnect(): Promise<void> {
        await exclusive(async () => {
            await clearSyncClientState();
            if (scheduledSync) clearTimeout(scheduledSync);
            scheduledSync = null;
            binding.value = null;
            lastSyncedAt.value = null;
            lastError.value = null;
            conflict.value = null;
            status.value = "unbound";
        });
    }

    async function initialize(): Promise<void> {
        if (initialized.value) return;
        await shared.dataLoaded;
        const state = await loadSyncClientState().catch((error: unknown) => {
            console.error("Failed to load the sync state:", error);
            lastError.value = errorMessage(error);
            return null;
        });
        if (!state) return;
        binding.value = state.binding;
        lastSyncedAt.value = state.lastSyncedAt;
        status.value = state.binding ? "idle" : "unbound";
        initialized.value = true;

        watch(
            [
                () => shared.users,
                () => shared.favorites,
                () => shared.appSettings,
                () => shared.nearcadeData,
            ],
            () => requestSync(),
            { deep: true, flush: "sync" }
        );
        window.addEventListener("online", () => requestSync(0));
        if (state.binding) requestSync(0);
    }

    return {
        status,
        binding,
        lastSyncedAt,
        lastError,
        conflict,
        initialized,
        isBound,
        initialize,
        requestSync,
        syncNow,
        createAccount,
        inspectBinding,
        finishBinding,
        resolveConflict,
        disconnect,
    };
});
