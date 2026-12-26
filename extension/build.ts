import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { bundleScript } from "./bundle.ts";

// `--local` makes a build that sends to the dev server, and SALTNET_ORIGIN one for any other site.
const origin =
    process.env.SALTNET_ORIGIN ??
    (process.argv.includes("--local") ? "http://localhost:5173" : "https://salt.realtvop.top");
const target = new URL("./dist/", import.meta.url);

const code = await bundleScript("content", {
    __SALTNET_ORIGIN__: JSON.stringify(new URL(origin).origin),
});
await mkdir(target, { recursive: true });
await writeFile(new URL("content.js", target), code);
await copyFile(new URL("../public/favicon.png", import.meta.url), new URL("icon.png", target));
await writeFile(
    new URL("manifest.json", target),
    await readFile(new URL("./manifest.json", import.meta.url))
);
console.log(`extension/dist，发送到 ${origin}`);
