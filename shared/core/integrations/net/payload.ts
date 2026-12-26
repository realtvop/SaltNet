import type { NetRecord, NetSyncPayload } from "./type";
import { ComboStatus, SyncStatus } from "../../mai/types";
import { NET_ORIGINS } from "./type";

const COMBOS = new Set<unknown>(Object.values(ComboStatus));
const SYNCS = new Set<unknown>(Object.values(SyncStatus));

function isObject(value: unknown): value is Record<string, unknown> {
    return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isCount(value: unknown): value is number {
    return Number.isInteger(value) && (value as number) >= 0;
}

function isRecord(value: unknown): value is NetRecord {
    return (
        isObject(value) &&
        typeof value.title === "string" &&
        typeof value.genre === "string" &&
        (value.type === "SD" || value.type === "DX") &&
        isCount(value.difficulty) &&
        value.difficulty <= 4 &&
        typeof value.level === "string" &&
        typeof value.achievements === "number" &&
        value.achievements >= 0 &&
        value.achievements <= 101 &&
        isCount(value.dxScore) &&
        isCount(value.dxScoreMax) &&
        COMBOS.has(value.fc) &&
        SYNCS.has(value.fs)
    );
}

/** Checks data that came from another page or from the clipboard. */
export function parseNetSyncPayload(input: unknown): NetSyncPayload {
    let value = input;
    if (typeof input === "string") {
        try {
            value = JSON.parse(input);
        } catch {
            throw new Error("这不是从 NET 复制的成绩数据");
        }
    }
    if (!isObject(value) || !isObject(value.player) || !Array.isArray(value.records)) {
        throw new Error("这不是从 NET 复制的成绩数据");
    }
    if (value.schema !== 1) throw new Error("成绩数据的版本不受支持，请刷新 SaltNet 后重试");
    if (
        typeof value.server !== "string" ||
        !Object.keys(NET_ORIGINS).includes(value.server) ||
        typeof value.collectedAt !== "number" ||
        !(value.collectedAt > 0) ||
        typeof value.gameVersion !== "string" ||
        typeof value.player.name !== "string" ||
        !isCount(value.player.rating) ||
        !value.records.every(isRecord)
    ) {
        throw new Error("成绩数据不完整，请重新读取");
    }
    return value as unknown as NetSyncPayload;
}
