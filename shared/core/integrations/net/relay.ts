import type { NetServer, NetSyncPayload } from "./type";
import { collectNetScores } from "./collect";

/**
 * How `net-relay` answers: a line with a random boundary, then for every page a line with its path,
 * the page as the website sent it, and the boundary on a line of its own. A failure takes the
 * place of a page. The pages pass through unread, which keeps the Worker within its CPU limit.
 */
export const RELAY_PAGE = "page ";
export const RELAY_ERROR = "error ";

export interface RelayPart {
    /** The first line, which starts with `RELAY_PAGE` or `RELAY_ERROR`. */
    head: string;
    body: string;
}

export async function* readRelayParts(
    stream: ReadableStream<Uint8Array>
): AsyncGenerator<RelayPart> {
    const reader = stream.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let boundary = "";
    let searched = 0;
    try {
        for (;;) {
            const { done, value } = await reader.read();
            buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
            if (!boundary) {
                const end = buffer.indexOf("\n");
                if (end > 0) {
                    boundary = `\n${buffer.slice(0, end)}\n`;
                    buffer = buffer.slice(end + 1);
                }
            }
            for (;;) {
                const end = boundary ? buffer.indexOf(boundary, searched) : -1;
                if (end < 0) break;
                const part = buffer.slice(0, end);
                buffer = buffer.slice(end + boundary.length);
                searched = 0;
                const line = part.indexOf("\n");
                yield line < 0
                    ? { head: part, body: "" }
                    : { head: part.slice(0, line), body: part.slice(line + 1) };
            }
            // Only the tail can still turn into a boundary.
            searched = Math.max(0, buffer.length - boundary.length);
            if (done) return;
        }
    } finally {
        await reader.cancel().catch(() => undefined);
    }
}

/** What this needs of `fetch`, which has to stream the answer. */
export type RelayFetch = (
    input: string,
    init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal }
) => Promise<{
    ok: boolean;
    status: number;
    body: ReadableStream<Uint8Array> | null;
    json: () => Promise<unknown>;
}>;

export interface NetRelayOptions {
    url: string;
    server: NetServer;
    credentials: { sid: string; password: string };
    fetch: RelayFetch;
    signal?: AbortSignal;
    onProgress?: (done: number, total: number) => void;
}

/** Reads the scores of a player through the relay, which signs in to the website for them. */
export async function fetchNetScores(options: NetRelayOptions): Promise<NetSyncPayload> {
    const response = await options
        .fetch(new URL("/v1/scores", options.url).href, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(options.credentials),
            signal: options.signal,
        })
        .catch(error => {
            if (options.signal?.aborted) throw error;
            throw new Error("无法连接登录服务器，请稍后再试");
        });
    if (!response.ok || !response.body) {
        const failure = (await response.json().catch(() => null)) as { error?: unknown } | null;
        throw new Error(
            typeof failure?.error === "string"
                ? failure.error
                : `登录服务器返回了错误（${response.status}）`
        );
    }

    const parts = readRelayParts(response.body);
    try {
        return await collectNetScores({
            server: options.server,
            onProgress: options.onProgress,
            fetchPage: async path => {
                const { value } = await parts.next();
                if (value?.head === RELAY_PAGE + path) return value.body;
                throw new Error(
                    value?.head.startsWith(RELAY_ERROR)
                        ? value.head.slice(RELAY_ERROR.length)
                        : "读取中断，请重试"
                );
            },
        });
    } finally {
        await parts.return(undefined);
    }
}
