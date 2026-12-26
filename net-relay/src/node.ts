import type { IncomingMessage, ServerResponse } from "node:http";
import type { ReadableStream as NodeReadableStream } from "node:stream/web";
import process from "node:process";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { handleRequest } from "./index";

const DEFAULT_ORIGINS =
    "https://salt.realtvop.top,https://alpha.salt.realtvop.top,http://localhost:5173,http://saltnet-rebuilt.localhost:5173";

function toRequest(message: IncomingMessage): Request {
    const headers = new Headers();
    for (const [name, value] of Object.entries(message.headers)) {
        if (value !== undefined) headers.set(name, String(value));
    }
    const hasBody = message.method !== "GET" && message.method !== "HEAD";
    return new Request(new URL(message.url ?? "/", "http://relay.invalid"), {
        method: message.method,
        headers,
        ...(hasBody && { body: Readable.toWeb(message) as ReadableStream, duplex: "half" }),
    } as RequestInit);
}

/** The Node handler that Vercel and the local server run. */
export default async function handler(
    message: IncomingMessage,
    response: ServerResponse
): Promise<void> {
    const answer = await handleRequest(toRequest(message), {
        ALLOWED_ORIGINS: process.env.ALLOWED_ORIGINS || DEFAULT_ORIGINS,
    });
    response.statusCode = answer.status;
    answer.headers.forEach((value, name) => response.setHeader(name, value));
    if (!answer.body) {
        response.end();
        return;
    }
    try {
        await pipeline(Readable.fromWeb(answer.body as NodeReadableStream), response);
    } catch {
        // The player left, which also stops the reading, or a page broke off.
        response.destroy();
    }
}
