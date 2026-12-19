import { ApiError } from "./api-error";

export type JsonPrimitive = boolean | number | string | null;
export type JsonValue = JsonPrimitive | JsonObject | JsonValue[];
export interface JsonObject {
    [key: string]: JsonValue;
}

export interface SyncSnapshotV1 extends JsonObject {
    schemaVersion: 1;
    historyGeneration: string;
    users: JsonObject[];
    scoreHistory: JsonObject[];
    favorites: JsonObject[];
    appSettings: JsonObject;
    nearcadeData: JsonObject;
}

export interface CreateAccountRequestV1 {
    requestId: string;
    snapshot: SyncSnapshotV1;
}

export interface ReplaceSnapshotRequestV1 {
    baseRevision: number;
    operationId: string;
    snapshot: SyncSnapshotV1;
}

export interface UserUpsertMutationV1 {
    type: "user.upsert";
    user: JsonObject;
}

export interface UserDeleteMutationV1 {
    type: "user.delete";
    userUid: string;
}

export interface UsersReorderMutationV1 {
    type: "users.reorder";
    userUids: string[];
}

export interface FavoriteUpsertMutationV1 {
    type: "favorite.upsert";
    favorite: JsonObject;
}

export interface FavoriteDeleteMutationV1 {
    type: "favorite.delete";
    favoriteUid: string;
}

export interface FavoritesReorderMutationV1 {
    type: "favorites.reorder";
    favoriteUids: string[];
}

export interface SettingsPatchMutationV1 {
    type: "settings.patch";
    values: JsonObject;
}

export interface NearcadePatchMutationV1 {
    type: "nearcade.patch";
    values: JsonObject;
}

export interface HistoryAppendMutationV1 {
    type: "history.append";
    generationId: string;
    events: JsonObject[];
}

export interface HistoryResetMutationV1 {
    type: "history.reset";
    generationId: string;
}

export type SyncMutationV1 =
    | UserUpsertMutationV1
    | UserDeleteMutationV1
    | UsersReorderMutationV1
    | FavoriteUpsertMutationV1
    | FavoriteDeleteMutationV1
    | FavoritesReorderMutationV1
    | SettingsPatchMutationV1
    | NearcadePatchMutationV1
    | HistoryAppendMutationV1
    | HistoryResetMutationV1;

export interface PushChangesRequestV1 {
    baseRevision: number;
    operationId: string;
    mutations: SyncMutationV1[];
}

export const MAX_SNAPSHOT_BYTES = 32_000_000;
const MAX_REQUEST_BYTES = MAX_SNAPSHOT_BYTES + 1_000_000;

function isObject(value: unknown): value is Record<string, unknown> {
    return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isObjectArray(value: unknown): value is JsonObject[] {
    return Array.isArray(value) && value.every(isObject);
}

function assertString(value: unknown, field: string, minimumLength = 1): string {
    if (typeof value !== "string" || value.length < minimumLength || value.length > 128) {
        throw new ApiError(
            400,
            "invalid_request",
            `${field} 必须是 ${minimumLength} 至 128 个字符`
        );
    }
    return value;
}

function assertUniqueStringArray(value: unknown, field: string): string[] {
    if (!Array.isArray(value) || value.some((item) => typeof item !== "string" || !item)) {
        throw new ApiError(400, "invalid_request", `${field} 必须是字符串数组`);
    }
    const strings = value as string[];
    if (new Set(strings).size !== strings.length) {
        throw new ApiError(400, "invalid_request", `${field} 不能包含重复值`);
    }
    return strings;
}

function assertBoundedString(value: unknown, field: string, minimumLength: number): string {
    return assertString(value, field, minimumLength);
}

export function getStableObjectUid(value: JsonObject, field: string): string {
    return assertString(value.uid, `${field}.uid`);
}

export function getHistoryEventKey(event: JsonObject): string {
    const userUid = assertString(event.userUid, "scoreHistory.userUid");
    const batchId = assertString(event.batchId, "scoreHistory.batchId");
    const chartKey = assertString(event.chartKey, "scoreHistory.chartKey");
    if (!Number.isSafeInteger(event.sequence) || Number(event.sequence) < 0) {
        throw new ApiError(400, "invalid_snapshot", "scoreHistory.sequence 必须是非负整数");
    }
    if (event.kind !== "initial" && event.kind !== "change") {
        throw new ApiError(400, "invalid_snapshot", "scoreHistory.kind 无效");
    }
    return `${userUid}:${batchId}:${chartKey}:${Number(event.sequence)}:${event.kind}`;
}

function validateSnapshotIdentities(snapshot: SyncSnapshotV1): void {
    const userUids = snapshot.users.map((user, index) =>
        getStableObjectUid(user, `users[${index}]`)
    );
    if (new Set(userUids).size !== userUids.length) {
        throw new ApiError(400, "invalid_snapshot", "users 包含重复 uid");
    }

    const favoriteUids = snapshot.favorites.map((favorite, index) =>
        getStableObjectUid(favorite, `favorites[${index}]`)
    );
    if (new Set(favoriteUids).size !== favoriteUids.length) {
        throw new ApiError(400, "invalid_snapshot", "favorites 包含重复 uid");
    }

    const userUidSet = new Set(userUids);
    const eventKeys = new Set<string>();
    for (const event of snapshot.scoreHistory) {
        const eventKey = getHistoryEventKey(event);
        if (!userUidSet.has(String(event.userUid))) {
            throw new ApiError(400, "invalid_snapshot", "成绩历史引用了不存在的用户");
        }
        if (eventKeys.has(eventKey)) {
            throw new ApiError(400, "invalid_snapshot", "成绩历史包含重复事件");
        }
        eventKeys.add(eventKey);
    }
}

export function parseSnapshot(value: unknown): SyncSnapshotV1 {
    if (!isObject(value)) {
        throw new ApiError(400, "invalid_snapshot", "同步快照必须是对象");
    }
    if (value.schemaVersion !== 1) {
        throw new ApiError(400, "unsupported_snapshot_schema", "不支持的同步快照版本");
    }
    assertBoundedString(value.historyGeneration, "historyGeneration", 1);
    if (!isObjectArray(value.users)) {
        throw new ApiError(400, "invalid_snapshot", "users 必须是对象数组");
    }
    if (!isObjectArray(value.scoreHistory)) {
        throw new ApiError(400, "invalid_snapshot", "scoreHistory 必须是对象数组");
    }
    if (!isObjectArray(value.favorites)) {
        throw new ApiError(400, "invalid_snapshot", "favorites 必须是对象数组");
    }
    if (!isObject(value.appSettings) || !isObject(value.nearcadeData)) {
        throw new ApiError(400, "invalid_snapshot", "应用设置必须是对象");
    }
    const snapshot = value as SyncSnapshotV1;
    validateSnapshotIdentities(snapshot);
    return snapshot;
}

async function readJsonObject(request: Request): Promise<Record<string, unknown>> {
    const declaredLength = Number(request.headers.get("Content-Length"));
    if (Number.isFinite(declaredLength) && declaredLength > MAX_REQUEST_BYTES) {
        throw new ApiError(413, "request_too_large", "请求体超过允许大小");
    }

    const text = await request.text();
    if (new TextEncoder().encode(text).byteLength > MAX_REQUEST_BYTES) {
        throw new ApiError(413, "request_too_large", "请求体超过允许大小");
    }

    try {
        const value: unknown = JSON.parse(text);
        if (!isObject(value)) throw new Error("not an object");
        return value;
    } catch {
        throw new ApiError(400, "invalid_json", "请求体不是有效的 JSON 对象");
    }
}

export async function parseCreateAccountRequest(request: Request): Promise<CreateAccountRequestV1> {
    const value = await readJsonObject(request);
    return {
        requestId: assertBoundedString(value.requestId, "requestId", 8),
        snapshot: parseSnapshot(value.snapshot),
    };
}

export async function parseReplaceSnapshotRequest(
    request: Request
): Promise<ReplaceSnapshotRequestV1> {
    const value = await readJsonObject(request);
    if (!Number.isSafeInteger(value.baseRevision) || Number(value.baseRevision) < 1) {
        throw new ApiError(400, "invalid_request", "baseRevision 必须是正整数");
    }
    return {
        baseRevision: Number(value.baseRevision),
        operationId: assertBoundedString(value.operationId, "operationId", 8),
        snapshot: parseSnapshot(value.snapshot),
    };
}

function parseMutation(value: unknown, index: number): SyncMutationV1 {
    if (!isObject(value) || typeof value.type !== "string") {
        throw new ApiError(400, "invalid_mutation", `mutations[${index}] 无效`);
    }
    switch (value.type) {
        case "user.upsert":
            if (!isObject(value.user)) break;
            getStableObjectUid(value.user as JsonObject, `mutations[${index}].user`);
            return { type: value.type, user: value.user as JsonObject };
        case "user.delete":
            return {
                type: value.type,
                userUid: assertString(value.userUid, `mutations[${index}].userUid`),
            };
        case "users.reorder":
            return {
                type: value.type,
                userUids: assertUniqueStringArray(value.userUids, `mutations[${index}].userUids`),
            };
        case "favorite.upsert":
            if (!isObject(value.favorite)) break;
            getStableObjectUid(value.favorite as JsonObject, `mutations[${index}].favorite`);
            return { type: value.type, favorite: value.favorite as JsonObject };
        case "favorite.delete":
            return {
                type: value.type,
                favoriteUid: assertString(value.favoriteUid, `mutations[${index}].favoriteUid`),
            };
        case "favorites.reorder":
            return {
                type: value.type,
                favoriteUids: assertUniqueStringArray(
                    value.favoriteUids,
                    `mutations[${index}].favoriteUids`
                ),
            };
        case "settings.patch":
            if (isObject(value.values)) {
                return { type: value.type, values: value.values as JsonObject };
            }
            break;
        case "nearcade.patch":
            if (isObject(value.values)) {
                return { type: value.type, values: value.values as JsonObject };
            }
            break;
        case "history.append":
            if (!isObjectArray(value.events) || !value.events.length) break;
            for (const event of value.events) getHistoryEventKey(event);
            return {
                type: value.type,
                generationId: assertString(value.generationId, `mutations[${index}].generationId`),
                events: value.events,
            };
        case "history.reset":
            return {
                type: value.type,
                generationId: assertString(value.generationId, `mutations[${index}].generationId`),
            };
    }
    throw new ApiError(400, "invalid_mutation", `mutations[${index}] 字段无效`);
}

export function parseMutationList(value: unknown): SyncMutationV1[] {
    if (!Array.isArray(value) || value.length < 1 || value.length > 500) {
        throw new ApiError(400, "invalid_request", "mutations 必须包含 1 至 500 项");
    }
    return value.map(parseMutation);
}

export async function parsePushChangesRequest(request: Request): Promise<PushChangesRequestV1> {
    const value = await readJsonObject(request);
    if (!Number.isSafeInteger(value.baseRevision) || Number(value.baseRevision) < 1) {
        throw new ApiError(400, "invalid_request", "baseRevision 必须是正整数");
    }
    return {
        baseRevision: Number(value.baseRevision),
        operationId: assertBoundedString(value.operationId, "operationId", 8),
        mutations: parseMutationList(value.mutations),
    };
}
