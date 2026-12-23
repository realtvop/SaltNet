import type { RequestListener } from "node:http";
import { createServer } from "node:http";
import "./build.ts";

const bundle = new URL("./.vercel/output/functions/relay.func/index.mjs", import.meta.url);
const { default: handler } = (await import(bundle.href)) as { default: RequestListener };
const port = Number(process.env.PORT) || 8788;
createServer(handler).listen(port, "127.0.0.1", () => {
    console.log(`http://localhost:${port}`);
});
