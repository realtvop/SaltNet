const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { readFileSync } = require("node:fs");
const { resolve } = require("node:path");
const test = require("node:test");
const { runInNewContext } = require("node:vm");

const worker = readFileSync(resolve(__dirname, "../public/sw.js"), "utf8");
const origin = "https://salt.realtvop.top";
const hashHeader = "X-SaltNet-Hash";

function sha256(text) {
    return createHash("sha256").update(text).digest("hex");
}

// A made-up build: path -> file content. "/" is served index.html.
function build(version, assets) {
    const site = {
        "/index.html": `<html>${version}</html>`,
        "/favicon.ico": "icon",
        "/manifest.json": "{}",
        "/robots.txt": "robots",
    };
    for (const [name, content] of Object.entries(assets)) site[`/assets/${name}`] = content;
    return site;
}

function manifest(site) {
    const files = {};
    for (const [path, content] of Object.entries(site)) files[path] = sha256(content);
    return { buildTime: "1", assets: [], files };
}

class MemoryCache {
    constructor() {
        this.entries = new Map();
    }

    async match(url) {
        return this.entries.get(typeof url === "string" ? url : url.url)?.clone();
    }

    async put(url, response) {
        this.entries.set(typeof url === "string" ? url : url.url, response);
    }

    async delete(url) {
        return this.entries.delete(typeof url === "string" ? url : url.url);
    }

    async keys() {
        return [...this.entries.keys()].map(url => new Request(url));
    }

    async addAll(urls) {
        for (const url of urls) this.entries.set(new URL(url, origin).href, new Response(url));
    }
}

function workerHarness(server) {
    const stores = new Map();
    const listeners = new Map();
    const requests = [];
    const posts = [];

    runInNewContext(worker, {
        AbortController,
        BroadcastChannel: class {
            constructor(name) {
                this.name = name;
            }

            postMessage(message) {
                posts.push([this.name, message.type]);
            }
        },
        Headers,
        Request,
        Response,
        URL,
        clearTimeout,
        console: { error() {}, log() {} },
        crypto: globalThis.crypto,
        setTimeout,
        self: {
            addEventListener: (name, callback) => listeners.set(name, callback),
            location: { href: `${origin}/sw.js` },
            skipWaiting() {},
            clients: { claim() {} },
        },
        caches: {
            async keys() {
                return [...stores.keys()];
            },
            async open(name) {
                if (!stores.has(name)) stores.set(name, new MemoryCache());
                return stores.get(name);
            },
        },
        async fetch(url, options) {
            const path = new URL(url).pathname;
            requests.push([path, options.cache]);
            if (path === "/latest.json") {
                return server.site
                    ? new Response(JSON.stringify(manifest(server.site)))
                    : new Response("missing", { status: 404 });
            }
            const content =
                server.serve?.(path, options) ?? server.site?.[path === "/" ? "/index.html" : path];
            return content === undefined
                ? new Response("missing", { status: 404 })
                : new Response(content, { headers: { "Content-Length": "999" } });
        },
    });

    const main = () => stores.get("SaltNetv1-Main");
    return {
        requests,
        posts,
        main,
        stores,
        async activate() {
            let done;
            listeners.get("activate")({ waitUntil: promise => (done = promise) });
            await done;
        },
        async expectNetwork(request) {
            await listeners.get("fetch")({
                request,
                respondWith: () => assert.fail("Worker intercepted a network-only request"),
            });
        },
        async cachedText(path) {
            return (await main().match(`${origin}${path}`))?.text();
        },
        cachedPaths() {
            return [...main().entries.keys()].map(url => url.slice(origin.length)).sort();
        },
        async install() {
            let done;
            listeners.get("install")({ waitUntil: promise => (done = promise) });
            await done;
        },
        async update(force) {
            let done;
            listeners.get("message")({
                data: { action: "update", assets: [], force },
                waitUntil: promise => (done = promise),
            });
            await done;
        },
        downloads() {
            return requests
                .map(([path]) => path)
                .filter(path => path !== "/latest.json")
                .sort();
        },
    };
}

test("install keeps the core files and the build's assets, each with the hash latest.json lists", async () => {
    const server = { site: build("v1", { "app-1.js": "app 1", "big.wasm": "wasm" }) };
    const sw = workerHarness(server);
    await sw.install();

    assert.deepEqual(sw.cachedPaths(), [
        "/",
        "/assets/app-1.js",
        "/assets/big.wasm",
        "/favicon.ico",
        "/index.html",
        "/manifest.json",
    ]);
    const cached = await sw.main().match(`${origin}/assets/big.wasm`);
    assert.equal(cached.headers.get(hashHeader), sha256("wasm"));
    assert.equal(cached.headers.get("Content-Length"), null);
    assert.equal(await sw.cachedText("/"), "<html>v1</html>");
});

test("an update downloads only the files whose hash changed", async () => {
    const server = { site: build("v1", { "app-1.js": "app 1", "big.wasm": "wasm" }) };
    const sw = workerHarness(server);
    await sw.install();
    sw.requests.length = 0;

    server.site = build("v2", { "app-2.js": "app 2", "big.wasm": "wasm" });
    server.site["/favicon.ico"] = "new icon";
    await sw.update();

    assert.deepEqual(sw.downloads(), ["/", "/assets/app-2.js", "/favicon.ico", "/index.html"]);
    assert.ok(sw.requests.every(([path, mode]) => path === "/latest.json" || mode === "no-cache"));
    assert.deepEqual(sw.posts, [["updateFinish", "UPDATED"]]);
    assert.equal(await sw.cachedText("/index.html"), "<html>v2</html>");
    assert.equal(await sw.cachedText("/favicon.ico"), "new icon");
});

test("files of the previous build stay until the update after, and browsed pages are dropped", async () => {
    const server = { site: build("v1", { "app-1.js": "app 1" }) };
    const sw = workerHarness(server);
    await sw.install();

    await sw.main().put(`${origin}/songs`, new Response("<html>v1</html>"));
    await sw.main().put(`${origin}/index.html?from=share`, new Response("<html>v1</html>"));
    server.site = build("v2", { "app-2.js": "app 2" });
    await sw.update();
    assert.deepEqual(sw.cachedPaths(), [
        "/",
        "/assets/app-1.js",
        "/assets/app-2.js",
        "/favicon.ico",
        "/index.html",
        "/manifest.json",
    ]);

    server.site = build("v3", { "app-3.js": "app 3" });
    await sw.update();
    assert.deepEqual(
        sw.cachedPaths().filter(path => path.startsWith("/assets/")),
        ["/assets/app-2.js", "/assets/app-3.js"]
    );
});

test("files cached without a hash, as older workers left them, are downloaded again", async () => {
    const server = { site: build("v1", { "app-1.js": "app 1" }) };
    const sw = workerHarness(server);
    await sw.install();
    await sw.main().put(`${origin}/favicon.ico`, new Response("icon"));
    sw.requests.length = 0;

    await sw.update();
    assert.deepEqual(sw.downloads(), ["/favicon.ico"]);
});

test("a copy that does not match is asked for again past the HTTP cache", async () => {
    const server = {
        site: build("v1", { "app-1.js": "app 1" }),
        serve: (path, options) =>
            path === "/assets/app-1.js" && options.cache === "no-cache" ? "stale" : undefined,
    };
    const sw = workerHarness(server);
    await sw.install();

    assert.deepEqual(
        sw.requests.filter(([path]) => path === "/assets/app-1.js"),
        [
            ["/assets/app-1.js", "no-cache"],
            ["/assets/app-1.js", "reload"],
        ]
    );
    assert.equal(await sw.cachedText("/assets/app-1.js"), "app 1");
});

test("a failed update changes nothing and tells the page", async () => {
    const server = { site: build("v1", { "app-1.js": "app 1" }) };
    const sw = workerHarness(server);
    await sw.install();
    const before = sw.cachedPaths();

    server.site = build("v2", { "app-2.js": "app 2" });
    server.serve = path => (path === "/assets/app-2.js" ? "wrong" : undefined);
    await sw.update();

    assert.deepEqual(sw.posts, [["updateFailed", "FAILED"]]);
    assert.deepEqual(sw.cachedPaths(), before);
    assert.equal(await sw.cachedText("/index.html"), "<html>v1</html>");
});

test("a forced update replaces every app file past the HTTP cache and leaves other caches alone", async () => {
    const server = { site: build("v1", { "app-1.js": "app 1" }) };
    const sw = workerHarness(server);
    await sw.install();
    const covers = new MemoryCache();
    await covers.put("https://meta.salt.realtvop.top/covers/000001.png", new Response("cover"));
    sw.stores.set("SaltNetv1-Covers", covers);
    // A broken copy that still carries the right hash, which a normal update would keep.
    await sw
        .main()
        .put(
            `${origin}/assets/app-1.js`,
            new Response("broken", { headers: { [hashHeader]: sha256("app 1") } })
        );
    sw.requests.length = 0;

    await sw.update(true);

    assert.deepEqual(sw.downloads(), sw.cachedPaths());
    assert.ok(sw.requests.every(([path, mode]) => path === "/latest.json" || mode === "reload"));
    assert.equal(await sw.cachedText("/assets/app-1.js"), "app 1");
    assert.equal(covers.entries.size, 1);
    assert.deepEqual(sw.posts, [["updateFinish", "UPDATED"]]);
});

test("a failed forced update keeps the cached app", async () => {
    const server = { site: build("v1", { "app-1.js": "app 1" }) };
    const sw = workerHarness(server);
    await sw.install();
    const before = sw.cachedPaths();

    server.site = undefined;
    await sw.update(true);

    assert.deepEqual(sw.posts, [["updateFailed", "FAILED"]]);
    assert.deepEqual(sw.cachedPaths(), before);
});

test("a list without index.html is not taken as a build", async () => {
    const sw = workerHarness({ site: { "/assets/app-1.js": "app 1" } });
    await sw.update();
    assert.deepEqual(sw.posts, [["updateFailed", "FAILED"]]);
});

test("install falls back to the core list when latest.json cannot be read", async () => {
    const sw = workerHarness({ site: undefined });
    await sw.install();
    assert.ok(sw.cachedPaths().includes("/index.html"));
    assert.ok(sw.cachedPaths().includes("/icons/random.png"));
});

const account = "https://sync.example.org/prefix/v1/accounts/AAAA-BBBB";

test("explicit bypasses and authenticated sync pages skip worker caches", async () => {
    const sw = workerHarness({});
    await sw.expectNetwork(new Request(`${origin}/icon.png?nocache`));
    await sw.expectNetwork(new Request(`${origin}/icon.png?v=2&nocache=1`));
    await sw.expectNetwork(new Request(`${origin}/icon.png`, { cache: "no-store" }));
    for (const path of ["/changes?afterRevision=1", "/changes?afterRevision=2", "/snapshot"]) {
        const headers = { Authorization: "Bearer test" };
        await sw.expectNetwork(new Request(account + path, { headers }));
    }
    assert.equal(sw.stores.size, 0);
});

test("activation removes legacy sync pages and snapshots but keeps public assets", async () => {
    const sw = workerHarness({});
    for (const name of ["SaltNetv1-Main", "SaltNetv1-ExternalRes"]) {
        const cache = new MemoryCache();
        sw.stores.set(name, cache);
        for (const path of ["/changes?afterRevision=1", "/changes?afterRevision=2", "/snapshot"]) {
            await cache.put(account + path, new Response("private"));
        }
        await cache.put(`${origin}/icon.png`, new Response("public"));
    }
    await sw.activate();
    for (const cache of sw.stores.values()) {
        assert.deepEqual([...cache.entries.keys()], [`${origin}/icon.png`]);
    }
});
