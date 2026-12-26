import type { SyncUpdate } from "@core/sync/type";
import type { User } from "@core/user/type";
import { fetchMaishiftScores } from "@core/integrations/maishift/client";
import { createNetSyncUpdate, matchNetScores } from "@core/integrations/net/match";
import { existingScoresForSync } from "@core/sync/sync";
import { getUserServer } from "@core/user/type";
import { getMusicInfoAsync } from "@/components/data/music";

const apiKey = import.meta.env.VITE_MAISHIFT_API_KEY;

/** Whether this build can read maishift. Its API key is visible to everyone who opens the app. */
export const isMaishiftEnabled = Boolean(apiKey);

export function usesMaishift(user: User): boolean {
    return isMaishiftEnabled && getUserServer(user) !== "cn" && Boolean(user.maishift?.handle);
}

export interface MaishiftUpdate {
    update: SyncUpdate;
    /** How many scores have no chart in the catalog and are left out. */
    unmatched: number;
}

export async function fetchMaishiftUpdate(user: User): Promise<MaishiftUpdate> {
    const server = getUserServer(user);
    const handle = user.maishift?.handle;
    if (server === "cn" || !handle) throw new Error("没有绑定 maishift");
    const [scores, music] = await Promise.all([
        fetchMaishiftScores({
            handle,
            server,
            apiKey,
            fetch: (input, init) => fetch(input, init),
        }),
        getMusicInfoAsync(server),
    ]);
    if (!music) throw new Error("曲目数据加载失败，请稍后重试");
    // Scores imported from NET can be newer than the last sync to maishift.
    if (user.data.updateTime && scores.collectedAt < user.data.updateTime) {
        const time = new Date(scores.collectedAt).toLocaleString();
        throw new Error(`maishift 上的成绩较旧（${time}），请先在 maishift 更新`);
    }
    const matched = matchNetScores(scores, music);
    if (!matched.records.length) throw new Error("maishift 的成绩都找不到对应曲目");
    return {
        update: createNetSyncUpdate(scores, matched, existingScoresForSync(user), "maishift"),
        unmatched: matched.unmatched.length,
    };
}
