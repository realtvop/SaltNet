import { NET_PAGES } from "../../shared/core/integrations/net/collect";
import { RELAY_ERROR, RELAY_PAGE } from "../../shared/core/integrations/net/relay";
import { NetSession, RelayError } from "./session";

export interface Env {
    /** Origins of the SaltNet sites that may call this, separated by commas. */
    ALLOWED_ORIGINS: string;
    LIMITER?: { limit: (options: { key: string }) => Promise<{ success: boolean }> };
}

const MAX_BODY = 2_000;
const PAUSE_MS = 500;

function reply(status: number, error: string): Response {
    return Response.json({ error }, { status });
}

function describe(error: unknown): RelayError {
    return error instanceof RelayError ? error : new RelayError(502, "读取失败，请稍后再试");
}

async function readCredentials(request: Request): Promise<{ sid: string; password: string }> {
    const text = await request.text();
    let value: { sid?: unknown; password?: unknown } | null = null;
    try {
        if (text.length <= MAX_BODY) value = JSON.parse(text);
    } catch {
        // Reported below, without repeating what was sent.
    }
    const { sid, password } = value ?? {};
    if (typeof sid !== "string" || !sid || typeof password !== "string" || !password) {
        throw new RelayError(400, "请输入 SEGA ID 和密码");
    }
    return { sid, password };
}

function streamPages(session: NetSession, pauseMs: number): ReadableStream<Uint8Array> {
    const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
    const encoder = new TextEncoder();
    const boundary = crypto.randomUUID();

    async function write(text: string): Promise<void> {
        const writer = writable.getWriter();
        try {
            await writer.write(encoder.encode(text));
        } finally {
            writer.releaseLock();
        }
    }

    async function run(): Promise<void> {
        await write(`${boundary}\n`);
        for (const [index, path] of NET_PAGES.entries()) {
            if (index) await new Promise(resolve => setTimeout(resolve, pauseMs));
            let page: ReadableStream<Uint8Array>;
            try {
                page = await session.open(path);
            } catch (error) {
                await write(`${RELAY_ERROR}${describe(error).message}\n${boundary}\n`);
                break;
            }
            await write(`${RELAY_PAGE}${path}\n`);
            await page.pipeTo(writable, { preventClose: true });
            await write(`\n${boundary}\n`);
        }
        await writable.close();
    }

    // Fails when the player leaves or a page breaks off; the reader then sees an unfinished part.
    run().catch(error => writable.abort(error).catch(() => undefined));
    return readable;
}

export async function handleRequest(
    request: Request,
    env: Env,
    fetcher: typeof fetch = (input, init) => fetch(input, init),
    pauseMs = PAUSE_MS
): Promise<Response> {
    const origin = request.headers.get("Origin") ?? "";
    if (!env.ALLOWED_ORIGINS.split(",").includes(origin)) return reply(403, "不允许的来源");

    async function respond(): Promise<Response> {
        if (request.method === "OPTIONS") {
            return new Response(null, {
                status: 204,
                headers: {
                    "Access-Control-Allow-Methods": "POST",
                    "Access-Control-Allow-Headers": "Content-Type",
                    "Access-Control-Max-Age": "86400",
                },
            });
        }
        if (new URL(request.url).pathname !== "/v1/scores") return reply(404, "接口不存在");
        if (request.method !== "POST") return reply(405, "请求方法不受支持");

        const key = request.headers.get("CF-Connecting-IP") ?? "unknown";
        if (env.LIMITER && !(await env.LIMITER.limit({ key })).success) {
            return reply(429, "请求太频繁，请一分钟后再试");
        }
        try {
            const { sid, password } = await readCredentials(request);
            const session = new NetSession(fetcher);
            await session.signIn(sid, password);
            return new Response(streamPages(session, pauseMs), {
                headers: { "Content-Type": "text/plain; charset=utf-8" },
            });
        } catch (error) {
            const { status, message } = describe(error);
            return reply(status, message);
        }
    }

    const response = await respond();
    response.headers.set("Access-Control-Allow-Origin", origin);
    response.headers.set("Vary", "Origin");
    response.headers.set("Cache-Control", "no-store");
    return response;
}

export default {
    fetch: (request: Request, env: Env) => handleRequest(request, env),
};
