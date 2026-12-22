const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { afterEach, test } = require("node:test");
const {
    contentHashOf,
    findLatestCodeChangeTime,
    generateBuildInfo,
    hashDistFiles,
} = require("./generateBuildInfo.cjs");

const temporaryDirectories = [];

afterEach(() => {
    for (const directory of temporaryDirectories.splice(0)) {
        fs.rmSync(directory, { recursive: true, force: true });
    }
});

function git(cwd, args, env = {}) {
    return execFileSync("git", args, {
        cwd,
        encoding: "utf8",
        env: { ...process.env, ...env },
    }).trim();
}

function commit(cwd, message, isoTime) {
    git(cwd, ["add", "."]);
    git(cwd, ["commit", "-m", message], {
        GIT_AUTHOR_DATE: isoTime,
        GIT_COMMITTER_DATE: isoTime,
    });
}

test("uses the latest substantive code commit and skips docs and formatting-only commits", async () => {
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "saltnet-build-info-"));
    temporaryDirectories.push(cwd);
    git(cwd, ["init"]);
    git(cwd, ["config", "user.email", "test@example.com"]);
    git(cwd, ["config", "user.name", "Test"]);

    fs.writeFileSync(path.join(cwd, "app.ts"), "export const answer={value:1};\n");
    commit(cwd, "feat: add answer", "2026-01-01T00:00:00Z");

    fs.writeFileSync(path.join(cwd, "README.md"), "documentation only\n");
    commit(cwd, "docs: update readme", "2026-01-02T00:00:00Z");

    fs.writeFileSync(path.join(cwd, "app.ts"), "export const answer = {\n    value: 1,\n};\n");
    commit(cwd, "style: format code", "2026-01-03T00:00:00Z");

    assert.equal(await findLatestCodeChangeTime(cwd), Date.parse("2026-01-01T00:00:00Z"));

    fs.writeFileSync(path.join(cwd, "app.ts"), "export const answer = {\n    value: 2,\n};\n");
    commit(cwd, "fix: change answer", "2026-01-04T00:00:00Z");

    assert.equal(await findLatestCodeChangeTime(cwd), Date.parse("2026-01-04T00:00:00Z"));
});

test("recognizes semantic whitespace changes in stylesheet code", async () => {
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "saltnet-build-info-css-"));
    temporaryDirectories.push(cwd);
    git(cwd, ["init"]);
    git(cwd, ["config", "user.email", "test@example.com"]);
    git(cwd, ["config", "user.name", "Test"]);

    fs.writeFileSync(path.join(cwd, "app.css"), ".parent .child { color: red; }\n");
    commit(cwd, "feat: add descendant selector", "2026-01-01T00:00:00Z");

    fs.writeFileSync(path.join(cwd, "app.css"), ".parent.child { color: red; }\n");
    commit(cwd, "fix: require both classes", "2026-01-02T00:00:00Z");

    assert.equal(await findLatestCodeChangeTime(cwd), Date.parse("2026-01-02T00:00:00Z"));
});

test("skips commits changing only cli, net-relay, sync-worker or docs code files", async () => {
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "saltnet-build-info-cli-docs-"));
    temporaryDirectories.push(cwd);
    git(cwd, ["init"]);
    git(cwd, ["config", "user.email", "test@example.com"]);
    git(cwd, ["config", "user.name", "Test"]);

    fs.writeFileSync(path.join(cwd, "app.ts"), "export const answer = 1;\n");
    commit(cwd, "feat: web code commit", "2026-01-01T00:00:00Z");

    fs.mkdirSync(path.join(cwd, "cli", "src"), { recursive: true });
    fs.writeFileSync(path.join(cwd, "cli", "src", "x.ts"), "export const cli = 1;\n");
    commit(cwd, "feat(cli): cli code commit", "2026-01-02T00:00:00Z");

    fs.mkdirSync(path.join(cwd, "sync-worker"));
    fs.writeFileSync(path.join(cwd, "sync-worker", "index.ts"), "export const worker = 1;\n");
    commit(cwd, "feat(sync): worker change", "2026-01-02T12:00:00Z");

    fs.mkdirSync(path.join(cwd, "net-relay"));
    fs.writeFileSync(path.join(cwd, "net-relay", "index.ts"), "export const relay = 1;\n");
    commit(cwd, "feat(net-relay): worker change", "2026-01-02T18:00:00Z");

    fs.mkdirSync(path.join(cwd, "docs", "tools"), { recursive: true });
    fs.writeFileSync(path.join(cwd, "docs", "tools", "x.mjs"), "console.log(1);\n");
    commit(cwd, "docs: tool script commit", "2026-01-03T00:00:00Z");

    assert.equal(await findLatestCodeChangeTime(cwd), Date.parse("2026-01-01T00:00:00Z"));

    fs.mkdirSync(path.join(cwd, "shared", "core"), { recursive: true });
    fs.writeFileSync(path.join(cwd, "shared", "core", "x.ts"), "export const shared = 1;\n");
    commit(cwd, "feat(shared): shared core commit", "2026-01-04T00:00:00Z");

    assert.equal(await findLatestCodeChangeTime(cwd), Date.parse("2026-01-04T00:00:00Z"));
});

test("lists every served file with its SHA-256, leaving out latest.json, sw.js and dotfiles", () => {
    const dist = fs.mkdtempSync(path.join(os.tmpdir(), "saltnet-build-info-dist-"));
    temporaryDirectories.push(dist);
    fs.mkdirSync(path.join(dist, "assets"));
    fs.mkdirSync(path.join(dist, "icons"));
    fs.writeFileSync(path.join(dist, "index.html"), "<html></html>");
    fs.writeFileSync(path.join(dist, "assets", "app-1.js"), "app");
    fs.writeFileSync(path.join(dist, "icons", "a.png"), "png");
    fs.writeFileSync(path.join(dist, "latest.json"), "{}");
    fs.writeFileSync(path.join(dist, "sw.js"), "worker");
    fs.writeFileSync(path.join(dist, ".DS_Store"), "finder");

    const sha256 = text => createHash("sha256").update(text).digest("hex");
    assert.deepEqual(hashDistFiles(dist), {
        "/assets/app-1.js": sha256("app"),
        "/icons/a.png": sha256("png"),
        "/index.html": sha256("<html></html>"),
    });
});

test("lists files in code-unit order whatever the locale would sort", () => {
    const dist = fs.mkdtempSync(path.join(os.tmpdir(), "saltnet-build-info-order-"));
    temporaryDirectories.push(dist);
    for (const name of ["b.js", "C.js", "a-1.js", "a.js", "_x.js"]) {
        fs.writeFileSync(path.join(dist, name), name);
    }
    assert.deepEqual(Object.keys(hashDistFiles(dist)), [
        "/C.js",
        "/_x.js",
        "/a-1.js",
        "/a.js",
        "/b.js",
    ]);
});

test("the content hash ignores key order and index.html, and follows every other file", () => {
    const files = { "/a.png": "1", "/assets/app.js": "2", "/index.html": "3" };
    const reordered = { "/index.html": "9", "/assets/app.js": "2", "/a.png": "1" };
    assert.equal(contentHashOf(reordered), contentHashOf(files));
    assert.notEqual(contentHashOf({ ...files, "/a.png": "4" }), contentHashOf(files));
    assert.notEqual(contentHashOf({ ...files, "/b.png": "1" }), contentHashOf(files));
});

test("a build that only changes an image keeps its build time and gets a new content hash", async () => {
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "saltnet-build-info-generate-"));
    temporaryDirectories.push(cwd);
    git(cwd, ["init"]);
    git(cwd, ["config", "user.email", "test@example.com"]);
    git(cwd, ["config", "user.name", "Test"]);
    fs.writeFileSync(path.join(cwd, ".gitignore"), "dist\n");
    fs.writeFileSync(path.join(cwd, "app.ts"), "export const answer = 1;\n");
    commit(cwd, "feat: add answer", "2026-01-01T00:00:00Z");

    const page = "<script>t=%buildTime%;h=%contentHash%</script>";
    async function build(image) {
        fs.rmSync(path.join(cwd, "dist"), { recursive: true, force: true });
        fs.mkdirSync(path.join(cwd, "dist", "assets"), { recursive: true });
        fs.writeFileSync(path.join(cwd, "dist", "index.html"), page);
        fs.writeFileSync(path.join(cwd, "dist", "assets", "app-1.js"), "app");
        fs.writeFileSync(path.join(cwd, "dist", "icon.png"), image);
        await generateBuildInfo(cwd);
        const latest = JSON.parse(fs.readFileSync(path.join(cwd, "dist", "latest.json"), "utf8"));
        const html = fs.readFileSync(path.join(cwd, "dist", "index.html"), "utf8");
        return { latest, html };
    }

    const first = await build("image 1");
    const { buildTime, contentHash, files } = first.latest;
    assert.equal(first.html, `<script>t=${buildTime};h=${contentHash}</script>`);
    assert.equal(contentHash, contentHashOf(files));
    const indexHash = createHash("sha256").update(first.html).digest("hex");
    assert.equal(files["/index.html"], indexHash);
    assert.deepEqual(first.latest.assets, ["app-1.js"]);

    assert.equal((await build("image 1")).latest.contentHash, first.latest.contentHash);

    const second = await build("image 2");
    assert.equal(second.latest.buildTime, first.latest.buildTime);
    assert.notEqual(second.latest.contentHash, first.latest.contentHash);
});
