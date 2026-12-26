import type { NetSyncPayload } from "@core/integrations/net/type";
import type { SyncUpdate } from "@core/sync/type";
import type { User } from "@core/user/type";
import { createNetSyncUpdate, matchNetScores } from "@core/integrations/net/match";
import { fetchNetScores } from "@core/integrations/net/relay";
import { existingScoresForSync } from "@core/sync/sync";
import { getMusicInfoAsync } from "@/components/data/music";
import { getSegaId, type SegaIdCredentials } from "./credentials";

export interface NetUpdate {
    update: SyncUpdate;
    /** How many scores have no chart in the catalog and are left out. */
    unmatched: number;
}

interface SignInOptions {
    signal?: AbortSignal;
    onProgress?: (done: number, total: number) => void;
}

/** Signs in to the international website through `net-relay` and reads the player's scores. */
export function signInToNet(
    credentials: SegaIdCredentials,
    options: SignInOptions = {}
): Promise<NetSyncPayload> {
    return fetchNetScores({
        url: import.meta.env.VITE_NET_RELAY_URL,
        server: "intl",
        credentials,
        fetch: (input, init) => fetch(input, init),
        ...options,
    });
}

export async function toNetUpdate(user: User, payload: NetSyncPayload): Promise<NetUpdate> {
    const music = await getMusicInfoAsync(payload.server);
    if (!music) throw new Error("曲目数据加载失败，请稍后重试");
    const matched = matchNetScores(payload, music);
    if (!matched.records.length) throw new Error("NET 的成绩都找不到对应曲目");
    return {
        update: createNetSyncUpdate(payload, matched, existingScoresForSync(user)),
        unmatched: matched.unmatched.length,
    };
}

/** Reads the scores of a user whose SEGA ID is saved on this device. */
export async function fetchNetUpdate(user: User): Promise<NetUpdate> {
    const credentials = getSegaId(user);
    if (!credentials) throw new Error("没有保存 SEGA ID");
    return toNetUpdate(user, await signInToNet({ ...credentials }));
}
