import type { DivingFishFullRecord, DivingFishResponse } from "../integrations/diving-fish/type";
import type { UserInfo, UserItem } from "../user/inGame";
import type { DetailedData, User } from "../user/type";
import type {
    SyncClients,
    SyncOptions,
    SyncSourceKind,
    SyncUpdate,
    UpdateUserResponse,
} from "./type";
import { SaltAPIEndpoints } from "../integrations/saltnet/client";
import {
    migrateB50,
    migrateRecordList,
    supplementB50,
    supplementRecordList,
} from "../user/migrateData";
import { convertDetailed, getUserDisplayName, getUserServer } from "../user/type";
import { toHalfWidth } from "../util/toHalfWidth";
import { normalizeQrCodeFromInput } from "./qrCode";

export function chooseSyncSource(user: User): SyncSourceKind | null {
    // Every source here holds CN scores.
    if (getUserServer(user) !== "cn") {
        return null;
    } else if (user.inGame.enabled) {
        return "inGame";
    } else if (user.lxns?.auth?.accessToken) {
        return "lxns";
    } else if (user.divingFish.auth?.accessToken) {
        return "divingFishOAuth";
    } else if (user.divingFish.importToken) {
        return "divingFishImportToken";
    } else if (user.divingFish.name) {
        return "divingFishName";
    } else {
        return null;
    }
}

export function existingScoresForSync(user: User): DetailedData | undefined {
    if (user.data.detailed) return user.data.detailed;
    if (!user.data.b50) return undefined;
    return convertDetailed([...user.data.b50.sd, ...user.data.b50.dx]);
}

function fetchInGameData(
    clients: SyncClients,
    userId: number,
    importToken?: string,
    qrCode?: string
): Promise<UpdateUserResponse | null> {
    return clients.postGameAPIJSON<UpdateUserResponse | null>(SaltAPIEndpoints.UpdateUser, {
        userId,
        importToken,
        ...(qrCode ? { qrCode } : {}),
    });
}

export async function syncFromInGame(
    user: User,
    qrCodeInput: string | undefined,
    options: SyncOptions
): Promise<SyncUpdate | null> {
    options.report?.(`正在从 InGame 获取用户信息：${getUserDisplayName(user)}`);
    const qrCode = qrCodeInput ? normalizeQrCodeFromInput(qrCodeInput) : null;
    if ((qrCodeInput || !user.inGame?.id) && !qrCode) {
        options.report?.(`从 InGame 获取 ${getUserDisplayName(user)} 信息失败，二维码无效`);
        return null;
    }
    const isFastUpdate = !qrCode;
    const data: UpdateUserResponse | null = await fetchInGameData(
        options.clients,
        user.inGame.id as number,
        "",
        qrCode ?? undefined
    );
    if (!data) {
        options.report?.(`从 InGame 获取 ${getUserDisplayName(user)} 信息失败`);
        return null;
    }
    options.report?.(`从 InGame 获取用户信息成功：${getUserDisplayName(user)}`);

    let supplementRecords: DivingFishFullRecord[] | null = null;
    if (isFastUpdate) {
        if (user.lxns?.auth?.accessToken) {
            options.report?.(`正在从落雪补充 ${getUserDisplayName(user)} 的数据`);
            try {
                const lxnsResult = await options.clients.fetchLXNSScore(user);
                supplementRecords = lxnsResult.scores ? Object.values(lxnsResult.scores) : null;
                if (supplementRecords) options.report?.("从落雪补充数据成功");
            } catch (e) {
                options.onError?.(e);
                const errorMsg = e?.toString?.() || "Unknown error";
                options.report?.(`从落雪补充数据失败：${errorMsg}`, errorMsg);
            }
        }
        const dfAccessToken =
            options.clients.fetchDivingFishRecordsWithAccessToken &&
            user.divingFish?.auth?.accessToken;
        if (!supplementRecords && (dfAccessToken || user.divingFish?.importToken)) {
            options.report?.(`正在从水鱼补充 ${getUserDisplayName(user)} 的数据`);
            try {
                const dfResult = dfAccessToken
                    ? await options.clients.fetchDivingFishRecordsWithAccessToken!(dfAccessToken)
                    : await options.clients.fetchDivingFishRecords(
                          user.divingFish.importToken as string
                      );
                supplementRecords = dfResult.records;
                options.report?.("从水鱼补充数据成功");
            } catch (e) {
                options.onError?.(e);
                const errorMsg = e?.toString?.() || "Unknown error";
                options.report?.(`从水鱼补充数据失败：${errorMsg}`, errorMsg);
            }
        }
    }

    const mergedData = supplementRecords
        ? supplementRecordList(data.divingFishData, supplementRecords)
        : data.divingFishData;
    const now = options.now ?? Date.now;
    const updateTime = now();
    const existingScores = existingScoresForSync(user);
    const divingFishData = migrateRecordList(existingScores, mergedData, updateTime);

    if (user.divingFish.importToken && options.uploadToDivingFish) {
        options.report?.(`正在上传 ${getUserDisplayName(user)} 的数据到水鱼`);
        options.uploadToDivingFish(data.divingFishData, user.divingFish.importToken);
    }
    if (user.lxns?.auth?.accessToken && options.uploadToLXNS) {
        options.report?.(`正在同步 ${getUserDisplayName(user)} 的数据到落雪`);
        options.uploadToLXNS(data.divingFishData, user);
    }

    const mergedB50 = supplementRecords ? supplementB50(data.b50, supplementRecords) : data.b50;

    return {
        userId: data.userId || user.inGame.id,
        rating: data.rating,
        name: toHalfWidth(data.userName),
        b50: migrateB50(existingScores, mergedB50, updateTime),
        detailed: convertDetailed(divingFishData),
        updateTime,
        items: mergeItemKinds(user.data.items, data.items || []),
        characters: data.characters || [],
        // Keep the stored areas when this response carries none.
        ...(Array.isArray(data.maps) ? { maps: data.maps } : {}),
        // Likewise for the favorites lists.
        ...(isPlainRecord(data.favorites) ? { favorites: data.favorites } : {}),
        ...(Array.isArray(data.favoriteMusics) ? { favoriteMusics: data.favoriteMusics } : {}),
        info: withKeptEquipment(user.data.info, withHalfWidthRivals(data.info)),
        scoreHistorySource: "inGame",
    };
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * The incoming item lists, plus any kind the stored data has and the response left out (a sync
 * that cannot read every kind), so a partial response does not erase what was read before.
 */
function mergeItemKinds(stored: UserItem[][] | undefined, incoming: UserItem[][]): UserItem[][] {
    if (!stored) return incoming;
    const storedLists = stored as unknown as Record<string, unknown>;
    const merged = { ...incoming } as unknown as Record<string, unknown>;
    let added = false;
    for (const kind of Object.keys(storedLists)) {
        if (kind in merged || !Array.isArray(storedLists[kind])) continue;
        merged[kind] = storedLists[kind];
        added = true;
    }
    return added ? (merged as unknown as UserItem[][]) : incoming;
}

// A fast update answers with an empty info, so the icon is kept like the other equipped ids.
const EQUIPMENT_FIELDS = ["iconId", "nameplateId", "trophyId", "frameId", "partnerId"] as const;

/** The incoming info, keeping the stored equipped ids for any the response did not carry. */
function withKeptEquipment(stored: UserInfo | undefined, incoming: UserInfo): UserInfo {
    if (!stored) return incoming;
    const kept: Partial<UserInfo> = {};
    for (const field of EQUIPMENT_FIELDS) {
        if (incoming?.[field] == null && stored[field] != null) kept[field] = stored[field];
    }
    return Object.keys(kept).length ? { ...incoming, ...kept } : incoming;
}

function withHalfWidthRivals(info: UserInfo): UserInfo {
    if (!info?.rivals) return info;
    return {
        ...info,
        rivals: info.rivals.map(name => (typeof name === "string" ? toHalfWidth(name) : name)),
    };
}

export async function syncFromLXNS(user: User, options: SyncOptions): Promise<SyncUpdate | null> {
    options.report?.(`正在从落雪获取用户信息：${getUserDisplayName(user)}`);
    try {
        const data = await options.clients.fetchLXNSScore(user);
        const existingScores = existingScoresForSync(user);
        const detailedRecords = migrateRecordList(
            existingScores,
            Object.values(data.scores),
            data.updateTime
        );
        options.report?.(`从落雪获取用户信息成功：${getUserDisplayName(user)}`);
        return {
            rating: data.rating,
            name: data.name,
            b50: migrateB50(existingScores, data.b50, data.updateTime),
            detailed: convertDetailed(detailedRecords),
            updateTime: data.updateTime,
            lxns: user.lxns,
            scoreHistorySource: "lxns",
        };
    } catch (e) {
        options.onError?.(e);
        const errorMsg = e?.toString?.() || "Unknown error";
        options.report?.(`从落雪获取 ${getUserDisplayName(user)} 信息失败：${errorMsg}`, errorMsg);
        return null;
    }
}

export async function syncFromDivingFishPublic(
    user: User,
    options: SyncOptions
): Promise<SyncUpdate | undefined> {
    options.report?.(`正在从水鱼获取用户信息：${user.divingFish.name}`);
    return options.clients
        .fetchDivingFishPlayer(user.divingFish.name as string)
        .then((data: DivingFishResponse): SyncUpdate => {
            const now = options.now ?? Date.now;
            const updateTime = now();
            options.report?.(`从水鱼获取用户信息成功：${user.divingFish.name}`);
            return {
                rating: data.rating,
                b50: migrateB50(existingScoresForSync(user), data.charts, updateTime),
                updateTime,
                name: data.nickname,
                scoreHistorySource: "divingFishPublic",
            };
        })
        .catch(e => {
            options.onError?.(e);
            options.report?.(
                `从水鱼获取 ${user.divingFish.name} 信息失败：${e.toString()}`,
                e.toString()
            );
            return undefined;
        });
}

function fetchDFDataLikeInGame(
    options: SyncOptions,
    userName: string
): Promise<UpdateUserResponse | null> {
    return options.clients
        .postGameAPIJSON<UpdateUserResponse>(SaltAPIEndpoints.UpdateUserFromDivingFish, {
            userName,
        })
        .catch(e => {
            options.onError?.(e);
            options.report?.(`获取 InGame 数据失败：${e.toString()}`, e.toString());
            return null;
        });
}

export async function syncFromDivingFishName(
    user: User,
    options: SyncOptions
): Promise<SyncUpdate | undefined> {
    options.report?.(`正在从水鱼获取用户详细信息：${getUserDisplayName(user)}`);
    const data: UpdateUserResponse | null = await fetchDFDataLikeInGame(
        options,
        user.divingFish.name as string
    );
    // The backend answers without records once Diving Fish retires its Developer-Token.
    if (data && Array.isArray(data.divingFishData)) {
        const now = options.now ?? Date.now;
        const updateTime = now();
        const existingScores = existingScoresForSync(user);
        const divingFishData = migrateRecordList(existingScores, data.divingFishData, updateTime);
        options.report?.(`从水鱼获取用户详细信息成功：${getUserDisplayName(user)}`);
        return {
            rating: data.rating,
            name: toHalfWidth(data.userName),
            b50: migrateB50(existingScores, data.b50, updateTime),
            detailed: convertDetailed(divingFishData),
            updateTime,
            scoreHistorySource: "divingFishPublic",
        };
    } else {
        return await syncFromDivingFishPublic(user, options);
    }
}

export async function syncFromDivingFishImportToken(
    user: User,
    options: SyncOptions
): Promise<SyncUpdate | null> {
    options.report?.(`正在从水鱼获取用户信息（Import-Token）：${getUserDisplayName(user)}`);
    try {
        const data = await options.clients.fetchDivingFishRecords(
            user.divingFish.importToken as string
        );
        const b50 = await options.clients.calculateB50FromRecords(data.records);
        const now = options.now ?? Date.now;
        const updateTime = now();
        const existingScores = existingScoresForSync(user);
        const detailedRecords = migrateRecordList(existingScores, data.records, updateTime);
        options.report?.(`从水鱼获取用户信息成功：${getUserDisplayName(user)}`);
        return {
            rating: data.rating,
            name: toHalfWidth(data.nickname),
            b50: migrateB50(existingScores, b50, updateTime),
            detailed: convertDetailed(detailedRecords),
            updateTime,
            scoreHistorySource: "divingFishImport",
        };
    } catch (e) {
        options.onError?.(e);
        const errorMsg = e?.toString?.() || "Unknown error";
        options.report?.(`从水鱼获取用户信息失败：${errorMsg}`, errorMsg);
        return null;
    }
}

export async function syncFromDivingFishOAuth(
    user: User,
    options: SyncOptions
): Promise<SyncUpdate | null> {
    options.report?.(`正在从水鱼获取用户信息（账号授权）：${getUserDisplayName(user)}`);
    try {
        const accessToken = user.divingFish.auth?.accessToken;
        const fetchRecords = options.clients.fetchDivingFishRecordsWithAccessToken;
        if (!accessToken || !fetchRecords) throw new Error("水鱼账号授权不可用");
        const data = await fetchRecords(accessToken);
        const b50 = await options.clients.calculateB50FromRecords(data.records);
        const now = options.now ?? Date.now;
        const updateTime = now();
        const existingScores = existingScoresForSync(user);
        const detailedRecords = migrateRecordList(existingScores, data.records, updateTime);
        options.report?.(`从水鱼获取用户信息成功：${getUserDisplayName(user)}`);
        return {
            rating: data.rating,
            name: toHalfWidth(data.nickname),
            b50: migrateB50(existingScores, b50, updateTime),
            detailed: convertDetailed(detailedRecords),
            updateTime,
            // Authenticated full records, the same kind of data an Import-Token returns.
            scoreHistorySource: "divingFishImport",
            ...(data.username ? { divingFishUsername: data.username } : {}),
        };
    } catch (e) {
        options.onError?.(e);
        const errorMsg = e?.toString?.() || "Unknown error";
        options.report?.(`从水鱼获取用户信息失败：${errorMsg}`, errorMsg);
        return null;
    }
}
