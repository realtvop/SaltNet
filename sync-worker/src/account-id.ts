import { ApiError } from "./api-error";

const ACCOUNT_ID_ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const ACCOUNT_ID_PATTERN = /^[0-9A-Z]{4}-[0-9A-Z]{4}$/;
const UNBIASED_BYTE_LIMIT =
    Math.floor(256 / ACCOUNT_ID_ALPHABET.length) * ACCOUNT_ID_ALPHABET.length;

export function generateAccountId(): string {
    let compact = "";

    while (compact.length < 8) {
        const bytes = crypto.getRandomValues(new Uint8Array(16));
        for (const byte of bytes) {
            if (byte >= UNBIASED_BYTE_LIMIT) continue;
            compact += ACCOUNT_ID_ALPHABET[byte % ACCOUNT_ID_ALPHABET.length];
            if (compact.length === 8) break;
        }
    }

    return `${compact.slice(0, 4)}-${compact.slice(4)}`;
}

export function normalizeAccountId(value: string): string {
    const compact = value.trim().toUpperCase().replaceAll("-", "");
    const normalized = `${compact.slice(0, 4)}-${compact.slice(4)}`;
    if (compact.length !== 8 || !ACCOUNT_ID_PATTERN.test(normalized)) {
        throw new ApiError(400, "invalid_account_id", "同步账户 ID 格式无效");
    }
    return normalized;
}

export function isCanonicalAccountId(value: string): boolean {
    return ACCOUNT_ID_PATTERN.test(value);
}
