import type { LXNSOAuthTransaction } from "@core/integrations/lxns/oauth";
import {
    LXNS_OAUTH_LIFETIME,
    LXNS_PKCE_VALUE,
    validateLXNSOAuthTransaction,
} from "@core/integrations/lxns/oauth";

export type { LXNSOAuthTransaction };
export { LXNS_OAUTH_LIFETIME };

const STORAGE_PREFIX = "saltnet:lxns:oauth:";

export function storeLXNSOAuthTransaction(state: string, transaction: LXNSOAuthTransaction): void {
    window.localStorage.setItem(STORAGE_PREFIX + state, JSON.stringify(transaction));
}

export function removeLXNSOAuthTransaction(state: string): void {
    window.localStorage.removeItem(STORAGE_PREFIX + state);
}

export function getLXNSOAuthTransaction(state: string): LXNSOAuthTransaction | null {
    if (!LXNS_PKCE_VALUE.test(state)) {
        return null;
    }
    const stored = window.localStorage.getItem(STORAGE_PREFIX + state);
    if (!stored) {
        return null;
    }
    try {
        const transaction = validateLXNSOAuthTransaction(JSON.parse(stored), Date.now());
        if (transaction) {
            return transaction;
        }
    } catch {
        // Discard malformed or expired records without touching other requests.
    }
    removeLXNSOAuthTransaction(state);
    return null;
}

/** The state of the newest authorization that is not finished yet. */
export function getLatestLXNSOAuthState(): string | null {
    let latest: { state: string; expiresAt: number } | null = null;
    for (let i = window.localStorage.length - 1; i >= 0; i--) {
        const key = window.localStorage.key(i);
        if (!key?.startsWith(STORAGE_PREFIX)) {
            continue;
        }
        const state = key.slice(STORAGE_PREFIX.length);
        const transaction = getLXNSOAuthTransaction(state);
        if (transaction && (!latest || transaction.expiresAt > latest.expiresAt)) {
            latest = { state, expiresAt: transaction.expiresAt };
        }
    }
    return latest?.state ?? null;
}
