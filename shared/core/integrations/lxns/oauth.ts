import type { CoreConfig } from "../../config";
import type { LXNSTokenRequestOptions } from "./token";
import type { LXNSAuth } from "./type";
import { jwtDecode } from "jwt-decode";
import { resolveCoreConfig } from "../../config";
import { LXNSTokenError, requestLXNSToken } from "./token";

export interface LXNSOAuthToken {
    auth: LXNSAuth;
    expiresAt: number;
}

export interface LXNSOAuthTransaction {
    userUid: string;
    codeVerifier: string;
    clientId: string;
    expiresAt: number;
    token?: LXNSOAuthToken;
}

export const LXNS_OAUTH_LIFETIME = 15 * 60 * 1000;
/**
 * The out-of-band redirect: LXNS shows the authorization code on its own page instead of
 * redirecting, and the user pastes it back. Every authorization uses it, because a redirect to a
 * page does not reliably come back to an installed app. The "无回调地址" option of an LXNS
 * application registers exactly this value.
 */
export const LXNS_OOB_REDIRECT_URI = "urn:ietf:wg:oauth:2.0:oob";
export const LXNS_OAUTH_SCOPE = "read_user_profile read_player write_player";
// eslint-disable-next-line regexp/prefer-w, regexp/use-ignore-case -- Keep the documented PKCE rule verbatim.
export const LXNS_PKCE_VALUE = /^[A-Za-z0-9_-]{43,128}$/;

export type LXNSRandomBytes = (bytes: Uint8Array) => void;
export type LXNSSha256Digest = (bytes: Uint8Array) => Promise<ArrayBuffer>;

function defaultRandomBytes(bytes: Uint8Array): void {
    globalThis.crypto.getRandomValues(bytes);
}

async function defaultSha256Digest(bytes: Uint8Array): Promise<ArrayBuffer> {
    return globalThis.crypto.subtle.digest("SHA-256", bytes);
}

export function base64UrlEncode(bytes: Uint8Array): string {
    let binary = "";
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function generateCodeVerifier(randomBytes: LXNSRandomBytes = defaultRandomBytes): string {
    const bytes = new Uint8Array(64);
    randomBytes(bytes);
    return base64UrlEncode(bytes);
}

export async function generateCodeChallenge(
    verifier: string,
    digest: LXNSSha256Digest = defaultSha256Digest
): Promise<string> {
    const hash = await digest(new TextEncoder().encode(verifier));
    return base64UrlEncode(new Uint8Array(hash));
}

export interface LXNSOAuthAuthorizeUrlOptions {
    config?: Pick<Partial<CoreConfig>, "lxnsBaseUrl">;
}

export function createLXNSOAuthAuthorizeUrl(
    clientId: string,
    codeChallenge: string,
    state: string,
    options: LXNSOAuthAuthorizeUrlOptions = {}
): string {
    const { lxnsBaseUrl } = resolveCoreConfig(options.config);
    const base = lxnsBaseUrl.replace(/\/+$/, "");
    const params = new URLSearchParams({
        response_type: "code",
        client_id: clientId,
        redirect_uri: LXNS_OOB_REDIRECT_URI,
        code_challenge: codeChallenge,
        state,
        code_challenge_method: "S256",
        scope: LXNS_OAUTH_SCOPE,
    });
    return `${base}/oauth/authorize?${params}`;
}

/**
 * The authorization code in what the user pasted from the LXNS page: the bare code, or anything
 * carrying `code=` as a query parameter.
 */
export function readLXNSAuthorizationCode(input: string): string {
    const value = input.trim();
    const code = value.includes("code=")
        ? new URLSearchParams(value.slice(value.indexOf("?") + 1)).get("code")?.trim() || ""
        : value;
    if (!code || /\s|:\/\//.test(code)) throw new Error("请粘贴落雪显示的授权码");
    return code;
}

export function validateLXNSOAuthTransaction(
    value: unknown,
    now: number
): LXNSOAuthTransaction | null {
    if (
        value &&
        typeof value === "object" &&
        typeof (value as LXNSOAuthTransaction).userUid === "string" &&
        (value as LXNSOAuthTransaction).userUid &&
        typeof (value as LXNSOAuthTransaction).codeVerifier === "string" &&
        LXNS_PKCE_VALUE.test((value as LXNSOAuthTransaction).codeVerifier) &&
        typeof (value as LXNSOAuthTransaction).clientId === "string" &&
        (value as LXNSOAuthTransaction).clientId &&
        Number.isFinite((value as LXNSOAuthTransaction).expiresAt) &&
        (value as LXNSOAuthTransaction).expiresAt > now &&
        (value as LXNSOAuthTransaction).expiresAt <= now + LXNS_OAUTH_LIFETIME
    ) {
        return value as LXNSOAuthTransaction;
    }
    return null;
}

export interface LXNSOAuthExchangeOptions extends LXNSTokenRequestOptions {
    now?: number;
}

export async function exchangeLXNSOAuthCode(
    code: string,
    transaction: LXNSOAuthTransaction,
    options: LXNSOAuthExchangeOptions = {}
): Promise<LXNSOAuthToken> {
    const { now, ...requestOptions } = options;
    const data = await requestLXNSToken(
        {
            grant_type: "authorization_code",
            code,
            client_id: transaction.clientId,
            redirect_uri: LXNS_OOB_REDIRECT_URI,
            code_verifier: transaction.codeVerifier,
        },
        requestOptions
    );
    const expiresFrom = now ?? Date.now();
    return {
        auth: {
            accessToken: data.access_token,
            refreshToken: data.refresh_token,
            tokenType: data.token_type,
        },
        expiresAt: data.expires_in
            ? expiresFrom + data.expires_in * 1000
            : jwtDecode<{ exp: number }>(data.access_token).exp * 1000,
    };
}

export function assertLXNSOAuthTokenUsable(token: LXNSOAuthToken, now = Date.now()): void {
    if (!Number.isFinite(token.expiresAt) || token.expiresAt <= now) {
        throw new LXNSTokenError("落雪授权已过期，请重新授权", "invalid_grant");
    }
}
