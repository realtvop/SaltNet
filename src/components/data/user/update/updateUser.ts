import type { SyncUpdate } from "@core/sync/type";
import { rerateSyncUpdate } from "@core/sync/rerate";
import { getUserDisplayName, getUserServer, type User } from "@core/user/type";
import { alert, snackbar, prompt } from "mdui";
import { markDialogOpen, markDialogClosed } from "@/components/app/router";
import { useShared } from "@/components/app/shared";
import { getMusicInfoAsync } from "@/components/data/music";
import { createUserUid } from "@/components/data/user/scoreHistory";
import { ensureFreshDivingFishAuth } from "@/components/integrations/diving-fish/oauth";
import { fetchMaishiftUpdate, usesMaishift } from "@/components/integrations/maishift";
import { usesSegaId } from "@/components/integrations/net/credentials";
import { openNetImport } from "@/components/integrations/net/session";
import { fetchNetUpdate } from "@/components/integrations/net/signIn";
import { applyUserUpdate } from "./applyUpdate";
import UpdateUserWorker from "./updateUser.worker.ts?worker&inline";

const updateUserWorker = new UpdateUserWorker();
updateUserWorker.onmessage = (event: MessageEvent) => {
    const { type } = event.data;
    if (type === "snackbar") {
        const { message, errorMsg } = event.data.data;
        snackbar({
            message,
            placement: "bottom",
            autoCloseDelay: errorMsg ? 3000 : 1500,
            action: errorMsg ? "复制错误" : undefined,
            onActionClick: errorMsg ? () => navigator.clipboard.writeText(errorMsg) : undefined,
        });
    } else if (type === "updateUserResult") {
        void receiveUpdate(event.data.requestId, event.data.result);
    } else if (type === "updateUserError") {
        const requestId = event.data.requestId as string;
        finishRequest(requestId);
        snackbar({
            message: event.data.error || "更新用户失败",
            placement: "bottom",
            autoCloseDelay: 3000,
        });
    } else if (type === "alert") {
        void alert({
            ...event.data.data,
            onOpen: (dialog: any) => {
                markDialogOpen(dialog);
                // 允许 description 换行显示
                (
                    (dialog.shadowRoot as unknown as HTMLElement).querySelector(
                        "div.panel.has-description > div > slot.description"
                    ) as HTMLElement
                ).style.whiteSpace = "pre-wrap";
            },
            onClose: markDialogClosed,
        }).catch(() => undefined);
    }
};

const pendingUsers: Record<string, { user: User; userUid: string }> = {};
const latestRequestByUser: Record<string, string> = {};

function createRequestId(): string {
    return (
        globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`
    );
}

/** Registers an update of the user; an earlier one still running is dropped. */
function startRequest(user: User): string {
    const requestId = createRequestId();
    const userUid = user.uid as string;
    const previousRequest = latestRequestByUser[userUid];
    if (previousRequest) delete pendingUsers[previousRequest];
    latestRequestByUser[userUid] = requestId;
    pendingUsers[requestId] = { user, userUid };
    return requestId;
}

/** Ends an update; null when it was cancelled or replaced, and its result must not be used. */
function finishRequest(requestId: string): { user: User; userUid: string } | null {
    const pending = pendingUsers[requestId];
    if (!pending) return null;
    delete pendingUsers[requestId];
    if (latestRequestByUser[pending.userUid] !== requestId) return null;
    delete latestRequestByUser[pending.userUid];
    return pending;
}

/** Stores what the worker read, rated by the chart data of this app. */
async function receiveUpdate(requestId: string, result: SyncUpdate | null): Promise<void> {
    let update = result;
    if (update?.detailed && pendingUsers[requestId]) {
        try {
            // Every source of the worker holds CN scores.
            const music = await getMusicInfoAsync("cn");
            if (music) update = rerateSyncUpdate(update, Object.values(music.chartList));
        } catch (error) {
            console.error("Failed to rate the synced scores:", error);
        }
    }
    const pending = finishRequest(requestId);
    if (pending && update) applyUserUpdate(pending.user, pending.userUid, update, requestId);
}

/**
 * The worker never refreshes a Diving Fish token (it would hold a copy that the next refresh
 * voids), so refresh it here first. A failure is reported and the sync goes on: an authorization
 * Diving Fish rejected is gone by then, and the user's other sources take over.
 */
async function refreshDivingFishAuthBeforeSync(user: User): Promise<void> {
    try {
        await ensureFreshDivingFishAuth(user, () => useShared().persistUsers());
    } catch (error) {
        console.error("Failed to refresh the Diving Fish authorization:", error);
        snackbar({
            message: error instanceof Error ? error.message : "刷新水鱼授权失败",
            placement: "bottom",
            autoCloseDelay: 3000,
        });
    }
}

async function postUpdateRequest(user: User, qrCode?: string): Promise<void> {
    await refreshDivingFishAuthBeforeSync(user);
    const plainUser: User = JSON.parse(JSON.stringify(user));
    const requestId = startRequest(user);
    updateUserWorker.postMessage({ type: "updateUser", requestId, user: plainUser, qrCode });
}

/** Updates a user outside the CN server, whose scores are read by the page itself. */
async function updateFromSource(
    user: User,
    source: string,
    fetchUpdate: (user: User) => Promise<{ update: SyncUpdate; unmatched: number }>
): Promise<void> {
    const name = getUserDisplayName(user);
    // Replacing a running update would sign in to the same account twice.
    if (latestRequestByUser[user.uid as string]) {
        snackbar({ message: `正在更新 ${name}，请稍候`, autoCloseDelay: 1500 });
        return;
    }
    const requestId = startRequest(user);
    snackbar({ message: `正在从 ${source} 获取用户信息：${name}`, autoCloseDelay: 1500 });
    try {
        const { update, unmatched } = await fetchUpdate(user);
        const isNew = update.updateTime !== user.data.updateTime;
        const pending = finishRequest(requestId);
        if (!pending) return;
        // Saving the edit dialog replaces the user object while the scores are being read.
        const current = useShared().users.find(item => item.uid === pending.userUid);
        if (!current) return;
        applyUserUpdate(current, pending.userUid, update, requestId);
        const result = isNew
            ? `从 ${source} 获取用户信息成功：${getUserDisplayName(current)}`
            : `${source} 上没有 ${name} 的新成绩`;
        snackbar({
            message: unmatched ? `${result}，${unmatched} 个成绩找不到对应曲目` : result,
            autoCloseDelay: unmatched ? 3000 : 1500,
        });
    } catch (error) {
        console.error(`Failed to update from ${source}:`, error);
        if (!finishRequest(requestId)) return;
        snackbar({
            message: `${name}：${error instanceof Error ? error.message : `从 ${source} 更新失败`}`,
            autoCloseDelay: 3000,
        });
    }
}

export function updateUserWithWorker(user: User) {
    // 检查并生成 uid
    if (!user.uid) {
        user.uid = createUserUid();
    }
    // 直接读官方 NET，比 maishift 上次同步的成绩新
    if (usesSegaId(user)) {
        void updateFromSource(user, "NET", fetchNetUpdate);
        return;
    }
    if (usesMaishift(user)) {
        void updateFromSource(user, "maishift", fetchMaishiftUpdate);
        return;
    }
    // 其他服没有绑定账号时，成绩只能由玩家从官方 NET 带过来
    if (getUserServer(user) !== "cn") {
        openNetImport(user.uid);
        return;
    }

    const shouldPromptQrCode = user.inGame?.enabled && !user.inGame?.useFastUpdate;

    if (shouldPromptQrCode) {
        void prompt({
            headline: "更新用户数据",
            description: `输入二维码扫描结果或复制的二维码页面链接（需要登录帐号）${user.data.detailed && user.inGame.id ? `，日常更新建议留空使用快速更新（不会尝试登录帐号）` : ""}`,
            confirmText: "更新",
            cancelText: "取消",
            closeOnEsc: true,
            closeOnOverlayClick: true,
            onOpen: markDialogOpen,
            onClose: markDialogClosed,
            onConfirm: (value: string) => {
                if (!value?.trim() && !(user.data.detailed && user.inGame.id)) {
                    snackbar({
                        message: "首次更新请输入二维码内容",
                        placement: "bottom",
                        autoCloseDelay: 1500,
                    });
                    return false;
                }
                void postUpdateRequest(user, value);
                return true;
            },
        }).catch(() => undefined);
        return;
    }

    void postUpdateRequest(user);
}

export function hasPendingUserUpdates(): boolean {
    return Object.keys(pendingUsers).length > 0;
}

export function cancelPendingUserUpdates(userUid?: string): void {
    for (const [requestId, pending] of Object.entries(pendingUsers)) {
        if (!userUid || pending.userUid === userUid) delete pendingUsers[requestId];
    }
    if (userUid) delete latestRequestByUser[userUid];
    else for (const key of Object.keys(latestRequestByUser)) delete latestRequestByUser[key];
}

export function checkLoginWithWorker(user: User) {
    const plainUser: User = JSON.parse(JSON.stringify(user));
    void prompt({
        headline: "检查登录状态",
        description: "输入二维码扫描结果或复制的二维码页面链接。此操作不会尝试登录您的帐户。",
        confirmText: "检查",
        cancelText: "取消",
        closeOnEsc: true,
        closeOnOverlayClick: true,
        onOpen: markDialogOpen,
        onClose: markDialogClosed,
        onConfirm: (value: string) => {
            if (!value?.trim()) {
                snackbar({
                    message: "二维码不能为空",
                    placement: "bottom",
                    autoCloseDelay: 1500,
                });
                return false;
            }
            updateUserWorker.postMessage({ type: "checkLogin", user: plainUser, qrCode: value });
            return true;
        },
    }).catch(() => undefined);
}

export function clearIllegalTicketsWithWorker(user: User, qrCode: string) {
    const plainUser: User = JSON.parse(JSON.stringify(user));

    updateUserWorker.postMessage({ type: "clearIllegalTickets", user: plainUser, qrCode });
}
export function previewStockedTicketsWithWorker(user: User) {
    const plainUser: User = JSON.parse(JSON.stringify(user));

    updateUserWorker.postMessage({ type: "previewStockedTickets", user: plainUser });
}
