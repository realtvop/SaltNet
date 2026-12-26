import type { Plugin } from "vite";
import { fileURLToPath } from "node:url";
import { build } from "vite";

/** Bundles one entry of `extension/src` into a plain script. */
export async function bundleScript(
    entry: "bookmark" | "content",
    define: Record<string, string> = {}
): Promise<string> {
    const result = await build({
        configFile: false,
        publicDir: false,
        logLevel: "warn",
        define,
        build: {
            write: false,
            target: "es2022",
            lib: {
                entry: fileURLToPath(new URL(`./src/${entry}.ts`, import.meta.url)),
                formats: ["iife"],
                name: "saltnetReader",
            },
        },
    });
    const output = Array.isArray(result) ? result[0]! : result;
    if (!("output" in output)) throw new Error("unexpected watch build");
    return output.output[0].code;
}

const BOOKMARK_FILE = "net-sync.js";

/** Serves the script the bookmark loads as `/net-sync.js`. */
export function netBookmarkScript(): Plugin {
    return {
        name: "saltnet:net-bookmark-script",
        configureServer(server) {
            server.middlewares.use(`/${BOOKMARK_FILE}`, (_request, response, next) => {
                bundleScript("bookmark").then(code => {
                    response.setHeader("Content-Type", "text/javascript; charset=utf-8");
                    response.setHeader("Cache-Control", "no-store");
                    response.end(code);
                }, next);
            });
        },
        async generateBundle(options) {
            // The legacy plugin makes a second pass over the same output folder.
            if (options.format !== "es") return;
            this.emitFile({
                type: "asset",
                fileName: BOOKMARK_FILE,
                source: await bundleScript("bookmark"),
            });
        },
    };
}
