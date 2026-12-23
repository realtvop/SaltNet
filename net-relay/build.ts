import { mkdir, rm, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { build } from "vite";

// Vercel's Build Output API: one bundled function, so nothing else of the repository is uploaded.
const output = new URL("./.vercel/output/", import.meta.url);
const relay = new URL("functions/relay.func/", output);

await rm(output, { recursive: true, force: true });
await build({
    configFile: false,
    publicDir: false,
    logLevel: "warn",
    build: {
        ssr: fileURLToPath(new URL("./src/node.ts", import.meta.url)),
        target: "node24",
        outDir: fileURLToPath(relay),
        rollupOptions: { output: { entryFileNames: "index.mjs" } },
    },
});
await mkdir(relay, { recursive: true });

async function writeJson(url: URL, value: unknown): Promise<void> {
    await writeFile(url, `${JSON.stringify(value, null, 4)}\n`);
}
await writeJson(new URL(".vc-config.json", relay), {
    runtime: "nodejs24.x",
    handler: "index.mjs",
    launcherType: "Nodejs",
    supportsResponseStreaming: true,
    // Tokyo, close to the website.
    regions: ["hnd1"],
    maxDuration: 120,
});
await writeJson(new URL("config.json", output), {
    version: 3,
    routes: [{ src: "/.*", dest: "/relay" }],
});
console.log("net-relay/.vercel/output");
