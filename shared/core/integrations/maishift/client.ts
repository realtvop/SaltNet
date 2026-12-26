import type { FetchLike } from "../../http";
import type { NetRecord, NetScores, NetServer } from "../net/type";
import { ComboStatus, SyncStatus } from "../../mai/types";

export const MAISHIFT_ORIGIN = "https://maimai.shiftpsh.com";

const DIFFICULTIES = ["BASIC", "ADVANCED", "EXPERT", "MASTER", "RE_MASTER"];

const COMBOS: Record<string, ComboStatus> = {
    PLAYED: ComboStatus.None,
    FULL_COMBO: ComboStatus.FullCombo,
    FULL_COMBO_PLUS: ComboStatus.FullComboPlus,
    ALL_PERFECT: ComboStatus.AllPerfect,
    ALL_PERFECT_PLUS: ComboStatus.AllPerfectPlus,
};

const SYNCS: Record<string, SyncStatus> = {
    PLAYED: SyncStatus.None,
    SYNC_PLAY: SyncStatus.Sync,
    FULL_SYNC: SyncStatus.FullSync,
    FULL_SYNC_PLUS: SyncStatus.FullSyncPlus,
    FULL_SYNC_DX: SyncStatus.FullSyncDX,
    FULL_SYNC_DX_PLUS: SyncStatus.FullSyncDXPlus,
};

const ERRORS: Record<string, string> = {
    not_public: "这个 maishift 用户没有公开个人主页",
    not_found: "maishift 上没有这个用户或该区服的成绩",
    rate_limited: "maishift 请求过多，请稍后重试",
    missing_api_key: "SaltNet 的 maishift API key 无效",
    invalid_api_key: "SaltNet 的 maishift API key 无效",
    app_suspended: "SaltNet 的 maishift 应用已被停用",
};

/** `code` is what the API answered, or null when the answer was not one of its errors. */
export class MaishiftError extends Error {
    constructor(
        message: string,
        readonly code: string | null = null
    ) {
        super(message);
        this.name = "MaishiftError";
    }
}

export interface MaishiftClientOptions {
    handle: string;
    server: NetServer;
    apiKey: string;
    fetch: FetchLike;
}

function isObject(value: unknown): value is Record<string, unknown> {
    return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isCount(value: unknown): value is number {
    return Number.isInteger(value) && (value as number) >= 0;
}

/** Reads a handle typed as is, with a leading `@`, or as the address of a profile. */
export function normalizeMaishiftHandle(input: string): string | null {
    let handle = input.trim();
    const path = /\/profile\/([^/?#]+)/.exec(handle)?.[1];
    if (path) {
        try {
            handle = decodeURIComponent(path);
        } catch {
            return null;
        }
    }
    handle = handle.replace(/^@/, "");
    return /^[^\s/]{1,32}$/.test(handle) ? handle : null;
}

function toRecord(value: unknown): NetRecord {
    if (isObject(value)) {
        const difficulty = DIFFICULTIES.indexOf(String(value.difficulty));
        const fc = COMBOS[String(value.combo)];
        const fs = SYNCS[String(value.sync)];
        if (
            typeof value.title === "string" &&
            (value.type === "STANDARD" || value.type === "DX") &&
            difficulty >= 0 &&
            typeof value.level === "string" &&
            isCount(value.achievement) &&
            value.achievement <= 1010000 &&
            isCount(value.dxScore) &&
            isCount(value.dxScoreMax) &&
            fc !== undefined &&
            fs !== undefined
        ) {
            return {
                // The title of one song is a single full-width space, which may arrive trimmed.
                title: value.title || "　",
                genre: null,
                type: value.type === "DX" ? "DX" : "SD",
                difficulty,
                level: value.level,
                achievements: value.achievement / 10000,
                dxScore: value.dxScore,
                dxScoreMax: value.dxScoreMax,
                fc,
                fs,
            };
        }
    }
    // An import replaces the scores of the user, so a record left out would delete a score.
    throw new MaishiftError("无法识别 maishift 返回的成绩");
}

/** The latest scores of a public profile; `collectedAt` is when the player last synced them. */
export async function fetchMaishiftScores(options: MaishiftClientOptions): Promise<NetScores> {
    async function get(path: string): Promise<Record<string, unknown>> {
        const url = `${MAISHIFT_ORIGIN}/api/v1/profiles/${encodeURIComponent(options.handle)}${path}?region=${options.server}`;
        const response = await options.fetch(url, { headers: { "X-API-Key": options.apiKey } });
        const body = await response.json().catch(() => null);
        if (!response.ok) {
            const error = isObject(body) && isObject(body.error) ? body.error : {};
            const code = typeof error.code === "string" ? error.code : null;
            throw new MaishiftError(
                (code && ERRORS[code]) || `maishift 请求失败（HTTP ${response.status}）`,
                code
            );
        }
        if (!isObject(body)) throw new MaishiftError("无法识别 maishift 返回的数据");
        return body;
    }

    const [profile, latest] = await Promise.all([get(""), get("/records")]);
    const player = isObject(profile.profile) ? profile.profile : {};
    const collectedAt = Date.parse(String(latest.syncedAt));
    if (
        typeof player.name !== "string" ||
        !isCount(player.rating) ||
        !Number.isFinite(collectedAt) ||
        !Array.isArray(latest.records)
    ) {
        throw new MaishiftError("无法识别 maishift 返回的数据");
    }
    if (!latest.records.length) throw new MaishiftError("maishift 上还没有成绩");
    return {
        collectedAt,
        player: { name: player.name, rating: player.rating },
        records: latest.records.map(toRecord),
    };
}
