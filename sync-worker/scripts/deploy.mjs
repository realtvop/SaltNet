import { execFileSync } from "node:child_process";
import { readFile, writeFile, unlink } from "node:fs/promises";
import { createInterface } from "node:readline/promises";
import { randomUUID } from "node:crypto";

const secret = await readFile(".env.deploy", "utf8");
if (!/^ACCESS_TOKEN=[A-Za-z0-9_-]{32,}$/.test(secret.trim())) {
    throw new Error("请按 README 在 .env.deploy 设置 ACCESS_TOKEN");
}
const ask = createInterface({ input: process.stdin, output: process.stdout });
try {
    const id = (await ask.question("D1 数据库 UUID：")).trim();
    if (!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id) || !/[1-9a-f]/i.test(id)) {
        throw new Error("无效的 D1 UUID");
    }
    const run = (...args) => execFileSync("wrangler", args, { stdio: "inherit" });
    run("whoami");
    if ((await ask.question(`迁移 ${id} 并部署 saltnet-sync？输入 yes 继续：`)) === "yes") {
        const config = `wrangler.${randomUUID()}.jsonc`;
        const template = await readFile("wrangler.jsonc", "utf8");
        await writeFile(config, template.replace("00000000-0000-0000-0000-000000000000", id), {
            flag: "wx",
        });
        try {
            run("d1", "migrations", "apply", "DB", "--remote", "--config", config);
            run("deploy", "--config", config, "--keep-vars", "--secrets-file", ".env.deploy");
        } finally {
            await unlink(config);
        }
    }
} finally {
    ask.close();
}
