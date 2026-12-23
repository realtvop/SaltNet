import { useShared } from "@/components/app/shared";
import type { LXNSAuth } from "@core/integrations/lxns/type";
import {
    assertLXNSOAuthTokenUsable,
    createLXNSOAuthAuthorizeUrl,
    exchangeLXNSOAuthCode,
    generateCodeChallenge,
    generateCodeVerifier,
    readLXNSAuthorizationCode,
} from "@core/integrations/lxns/oauth";
import { applyLXNSAuth, LXNSTokenError } from "./token";
import { confirm, snackbar } from "mdui";
import { jwtDecode } from "jwt-decode";
import { markDialogClosed, markDialogOpen } from "@/components/app/router";
import {
    deleteScoreHistoryForUser,
    drainAndDiscardScoreHistoryForUser,
    resetUserForNewIdentity,
    createUserUid,
} from "@/components/data/user/scoreHistory";
import { cancelPendingUserUpdates } from "@/components/data/user/update/updateUser";
import {
    getLXNSOAuthTransaction,
    LXNS_OAUTH_LIFETIME,
    removeLXNSOAuthTransaction,
    storeLXNSOAuthTransaction,
} from "./oauthSession";

export { refreshLXNSOAuthToken } from "./token";

/**
 * Starts an authorization. LXNS shows its code on its own page; returns the authorize URL and the
 * state that the pasted code completes.
 */
export async function initLXNSOAuth(userIndex: number): Promise<{ url: string; state: string }> {
    const shared = useShared();
    await shared.usersLoaded;
    const user = shared.users[userIndex];
    if (!user) throw new Error("找不到要绑定的用户");
    if (!user.uid) user.uid = createUserUid();
    const clientId = import.meta.env.VITE_LXNS_OAUTH_CLIENT_ID;
    if (!clientId) throw new Error("落雪授权配置缺失");
    const codeVerifier = generateCodeVerifier();
    const codeChallenge = await generateCodeChallenge(codeVerifier);
    const state = generateCodeVerifier();

    // The new user must survive a cold PWA restart while the authorize page is open.
    await shared.persistUsers();
    storeLXNSOAuthTransaction(state, {
        userUid: user.uid,
        codeVerifier,
        clientId,
        expiresAt: Date.now() + LXNS_OAUTH_LIFETIME,
    });
    return { url: createLXNSOAuthAuthorizeUrl(clientId, codeChallenge, state), state };
}

class LXNSOAuthCancelledError extends Error {}

async function saveLXNSAuth(userUid: string, auth: LXNSAuth, expiresIn?: number): Promise<void> {
    const shared = useShared();
    const user = shared.users.find(user => user.uid === userUid);

    if (!user) throw new Error("User not found");
    if (!auth.accessToken) throw new Error("No access token available");
    const nextLXNSId = jwtDecode<{ id: number }>(auth.accessToken).id;
    if (user.lxns?.id && user.lxns.id !== nextLXNSId) {
        const confirmed = await confirm({
            headline: "将落雪绑定改为新的用户？",
            description: "确认后会清除当前成绩与历史，并作为新的本地用户开始记录。",
            confirmText: "创建新身份",
            cancelText: "取消",
            closeOnEsc: true,
            closeOnOverlayClick: true,
            onOpen: markDialogOpen,
            onClose: markDialogClosed,
        })
            .then(() => true)
            .catch(() => false);
        if (!confirmed) throw new LXNSOAuthCancelledError("已取消更换落雪帐号");
        if (!shared.users.includes(user)) throw new Error("要绑定的用户已被删除");
        const oldUid = user.uid;
        if (oldUid) {
            cancelPendingUserUpdates(oldUid);
            await drainAndDiscardScoreHistoryForUser(oldUid);
            await deleteScoreHistoryForUser(oldUid);
        }
        Object.assign(user, resetUserForNewIdentity(user));
        user.lxns = { auth: null, name: null, id: null };
    }
    if (!shared.users.includes(user)) throw new Error("要绑定的用户已被删除");
    applyLXNSAuth(user, auth, expiresIn);
    await shared.persistUsers();
    snackbar({
        message: "落雪绑定成功！",
        autoCloseDelay: 500,
    });
}

const pendingCompletions = new Map<string, Promise<void>>();

/** Finishes the authorization `state` with what the user pasted from the LXNS page. */
export function completeLXNSOAuth(state: string, input: string): Promise<void> {
    const pending = pendingCompletions.get(state);
    if (pending) return pending;
    const promise = exchangeAndSave(state, input).finally(() => {
        pendingCompletions.delete(state);
    });
    pendingCompletions.set(state, promise);
    return promise;
}

async function exchangeAndSave(state: string, input: string): Promise<void> {
    const code = readLXNSAuthorizationCode(input);
    const shared = useShared();
    await shared.usersLoaded;
    const transaction = getLXNSOAuthTransaction(state);
    if (!transaction) throw new Error("这次授权已过期，请重新授权");

    if (!shared.users.some(user => user.uid === transaction.userUid)) {
        removeLXNSOAuthTransaction(state);
        throw new Error("要绑定的用户已被删除，请重新添加用户后授权");
    }

    try {
        let token = transaction.token;
        if (!token) {
            token = await exchangeLXNSOAuthCode(code, transaction);
            // Do not redeem the single-use code again if saving or confirmation is interrupted.
            storeLXNSOAuthTransaction(state, { ...transaction, token });
        }
        assertLXNSOAuthTokenUsable(token);
        await saveLXNSAuth(transaction.userUid, token.auth, (token.expiresAt - Date.now()) / 1000);
        removeLXNSOAuthTransaction(state);
    } catch (error) {
        // A rejected code keeps its request, so a mistyped one can be pasted again.
        if (error instanceof LXNSOAuthCancelledError) removeLXNSOAuthTransaction(state);
        throw error instanceof LXNSTokenError && error.oauthError === "invalid_grant"
            ? new Error("授权码无效或已过期，请检查后重试，或重新授权")
            : error;
    }
}
