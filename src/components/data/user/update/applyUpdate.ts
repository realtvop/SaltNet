import type { SyncUpdate } from "@core/sync/type";
import type { User } from "@core/user/type";
import { applySyncUpdate } from "@core/sync/apply";
import { snackbar } from "mdui";
import { enqueueScoreHistoryBatch } from "@/components/data/user/scoreHistory";
import { useSyncStore } from "@/stores/sync";

/** Stores new scores of a user, then records what changed and asks for a device sync. */
export function applyUserUpdate(user: User, userUid: string, update: SyncUpdate, batchId: string) {
    const { candidates, source } = applySyncUpdate(user, update);

    void enqueueScoreHistoryBatch({ batchId, userUid, source, candidates }).then(saved => {
        if (!saved) {
            snackbar({
                message: "成绩已更新，历史记录保存失败，将在稍后重试",
                placement: "bottom",
                autoCloseDelay: 3000,
            });
            return;
        }
        useSyncStore().requestSync(0);
    });
}
