const assert = require("node:assert/strict");
const { Buffer } = require("node:buffer");
const { readFileSync } = require("node:fs");
const { resolve } = require("node:path");
const test = require("node:test");
const { runInNewContext } = require("node:vm");

const worker = readFileSync(resolve(__dirname, "../public/sw.js"), "utf8");
const png = readFileSync(resolve(__dirname, "../public/icons/random.png"));
const origin = "https://salt.realtvop.top";
const saltMetaUrl = "https://meta.salt.realtvop.top/covers/001852.png";
const lxnsUrl = "https://assets2.lxns.net/maimai/jacket/1852.png";

function corsResponse(body = png, status = 200) {
    function markCors(response) {
        const clone = response.clone.bind(response);
        return Object.defineProperties(response, {
            type: { value: "cors" },
            clone: { value: () => markCors(clone()) },
        });
    }
    return markCors(new Response(body, { status }));
}

function workerHarness(network, timers = { setTimeout, clearTimeout }) {
    const covers = new Map();
    const requests = [];
    const listeners = new Map();
    const cache = {
        async match(url) {
            return covers.get(url)?.clone();
        },
        async delete(url) {
            return covers.delete(url);
        },
        async put(url, response) {
            covers.set(url, response);
        },
    };

    runInNewContext(worker, {
        AbortController,
        BroadcastChannel: class {},
        Response,
        URL,
        clearTimeout: timers.clearTimeout,
        setTimeout: timers.setTimeout,
        self: {
            addEventListener: (name, callback) => listeners.set(name, callback),
            location: { href: `${origin}/sw.js` },
        },
        caches: {
            async open(name) {
                assert.equal(name, "SaltNetv1-Covers");
                return cache;
            },
            async match(url, options) {
                assert.equal(options.cacheName, "SaltNetv1-Main");
                assert.equal(url, `${origin}/icons/random.png`);
                return new Response(png);
            },
        },
        async createImageBitmap(blob) {
            if (!Buffer.from(await blob.arrayBuffer()).equals(png)) {
                throw new Error("invalid PNG");
            }
            return { close() {} };
        },
        async fetch(url, options) {
            assert.equal(options.mode, "cors");
            assert.equal(options.cache, "no-store");
            requests.push(url);
            return network(url, options.signal);
        },
    });

    return {
        covers,
        requests,
        message(data) {
            listeners.get("message")({ data });
        },
        async request(url = saltMetaUrl) {
            let result;
            await listeners.get("fetch")({
                request: new Request(url),
                respondWith(response) {
                    result = response;
                },
            });
            return result;
        },
    };
}

test("a valid existing SaltMeta cache entry serves the image without a request", async () => {
    const sw = workerHarness(() => assert.fail("network request"));
    sw.covers.set(saltMetaUrl, corsResponse());

    const response = await sw.request();
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), png);
    assert.deepEqual(sw.requests, []);
    assert.deepEqual([...sw.covers.keys()], [saltMetaUrl]);
});

test("concurrent cache misses share the LXNS request and save one entry under the old URL", async () => {
    const sw = workerHarness(() => corsResponse());
    const responses = await Promise.all([sw.request(), sw.request(`${saltMetaUrl}?test=1`)]);

    for (const response of responses) {
        assert.deepEqual(Buffer.from(await response.arrayBuffer()), png);
    }
    assert.deepEqual(sw.requests, [lxnsUrl]);
    assert.deepEqual([...sw.covers.keys()], [saltMetaUrl]);
});

test("LXNS errors fall back to SaltMeta and a damaged cache entry is removed individually", async () => {
    const failures = [
        () => corsResponse("rate limited", 429),
        () => corsResponse("missing", 404),
        () => corsResponse("<html>error</html>"),
        () => corsResponse(png.subarray(0, 8)),
        () => {
            throw new Error("offline");
        },
    ];
    for (const fail of failures) {
        const sw = workerHarness(url => (url === lxnsUrl ? fail() : corsResponse()));
        const otherUrl = "https://meta.salt.realtvop.top/covers/000429.png";
        sw.covers.set(otherUrl, corsResponse());
        sw.covers.set(saltMetaUrl, corsResponse("old error page"));

        const response = await sw.request();
        assert.deepEqual(Buffer.from(await response.arrayBuffer()), png);
        assert.deepEqual(sw.requests, [lxnsUrl, saltMetaUrl]);
        assert.deepEqual([...sw.covers.keys()], [otherUrl, saltMetaUrl]);
    }
});

test("a placeholder is never saved as a cover and a later load can succeed", async () => {
    let available = false;
    const sw = workerHarness(() => (available ? corsResponse() : corsResponse("unavailable", 503)));

    const response = await sw.request();
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), png);
    assert.equal(sw.covers.size, 0);

    available = true;
    await sw.request();
    assert.deepEqual(sw.requests, [lxnsUrl, saltMetaUrl, lxnsUrl]);
    assert.deepEqual([...sw.covers.keys()], [saltMetaUrl]);
});

function coverUrls(count) {
    return Array.from({ length: count }, (_, index) => {
        const id = String(index + 1).padStart(6, "0");
        return {
            saltMeta: `https://meta.salt.realtvop.top/covers/${id}.png`,
            lxns: `https://assets2.lxns.net/maimai/jacket/${index + 1}.png`,
        };
    });
}

function deferredNetwork() {
    const waiting = new Map();
    const network = url =>
        new Promise((resolve, reject) => {
            waiting.set(url, { resolve, reject });
        });
    return {
        network,
        waiting,
        settle(url, response) {
            const request = waiting.get(url);
            waiting.delete(url);
            const finish = response instanceof Error ? request.reject : request.resolve;
            finish(response);
        },
    };
}

async function settleTasks() {
    for (let i = 0; i < 20; i++) await new Promise(resolve => setImmediate(resolve));
}

test("at most six cover requests run at once and the earliest requested covers go first", async () => {
    const net = deferredNetwork();
    const sw = workerHarness(net.network);
    const urls = coverUrls(9);
    const responses = urls.map(url => sw.request(url.saltMeta));
    await settleTasks();
    const firstSix = urls.slice(0, 6).map(url => url.lxns);
    assert.deepEqual(sw.requests, firstSix);

    net.settle(urls[3].lxns, corsResponse());
    await settleTasks();
    assert.deepEqual(sw.requests.slice(6), [urls[6].lxns]);

    for (const url of [...net.waiting.keys()]) net.settle(url, corsResponse());
    await settleTasks();
    assert.deepEqual(sw.requests.slice(7), [urls[7].lxns, urls[8].lxns]);
    for (const url of [...net.waiting.keys()]) net.settle(url, corsResponse());
    for (const response of await Promise.all(responses)) {
        assert.deepEqual(Buffer.from(await response.arrayBuffer()), png);
    }
});

test("a fallback keeps its cover's place ahead of covers requested later", async () => {
    const net = deferredNetwork();
    const sw = workerHarness(net.network);
    const urls = coverUrls(8);
    const responses = urls.map(url => sw.request(url.saltMeta));
    await settleTasks();

    net.settle(urls[0].lxns, corsResponse("rate limited", 429));
    await settleTasks();
    assert.deepEqual(sw.requests.slice(6), [urls[0].saltMeta]);

    net.settle(urls[0].saltMeta, corsResponse());
    await settleTasks();
    assert.deepEqual(sw.requests.slice(7), [urls[6].lxns]);
    while (net.waiting.size) {
        for (const url of [...net.waiting.keys()]) net.settle(url, corsResponse());
        await settleTasks();
    }
    await Promise.all(responses);
});

test("the timeout starts when a request leaves the queue and aborts into the fallback", async () => {
    const timers = [];
    const fakeTimers = {
        setTimeout(callback, delay) {
            const timer = { callback, delay, cleared: false };
            timers.push(timer);
            return timer;
        },
        clearTimeout(timer) {
            if (timer) {
                timer.cleared = true;
            }
        },
    };
    const net = deferredNetwork();
    const network = (url, signal) => {
        const pending = net.network(url);
        signal.addEventListener("abort", () => net.settle(url, new Error("aborted")));
        return pending;
    };
    const sw = workerHarness(network, fakeTimers);
    const urls = coverUrls(7);
    const responses = urls.map(url => sw.request(url.saltMeta));
    await settleTasks();

    assert.equal(timers.length, 6);
    assert.ok(timers.every(timer => timer.delay === 15000));

    timers[0].callback();
    await settleTasks();
    assert.deepEqual(sw.requests.slice(6), [urls[0].saltMeta]);
    assert.equal(timers.length, 7);

    while (net.waiting.size) {
        for (const url of [...net.waiting.keys()]) net.settle(url, corsResponse());
        await settleTasks();
    }
    for (const response of await Promise.all(responses)) {
        assert.deepEqual(Buffer.from(await response.arrayBuffer()), png);
    }
});

async function settleAll(net) {
    while (net.waiting.size) {
        for (const url of [...net.waiting.keys()]) net.settle(url, corsResponse());
        await settleTasks();
    }
}

test("covers the page reports on screen leave the queue first, top to bottom", async () => {
    const net = deferredNetwork();
    const sw = workerHarness(net.network);
    const urls = coverUrls(9);
    const responses = urls.map(url => sw.request(url.saltMeta));
    await settleTasks();

    sw.message({
        action: "coverPriority",
        urls: [
            `${urls[8].saltMeta}?v=1`,
            42,
            "https://example.com/covers/000007.png",
            urls[7].saltMeta,
        ],
    });
    net.settle(urls[0].lxns, corsResponse());
    await settleTasks();
    assert.deepEqual(sw.requests.slice(6), [urls[8].lxns]);

    net.settle(urls[1].lxns, corsResponse());
    await settleTasks();
    assert.deepEqual(sw.requests.slice(7), [urls[7].lxns]);

    await settleAll(net);
    await Promise.all(responses);
});

test("a fallback for an on-screen cover goes before off-screen covers", async () => {
    const net = deferredNetwork();
    const sw = workerHarness(net.network);
    const urls = coverUrls(8);
    const responses = urls.map(url => sw.request(url.saltMeta));
    await settleTasks();

    sw.message({ action: "coverPriority", urls: [urls[7].saltMeta, urls[5].saltMeta] });
    net.settle(urls[5].lxns, corsResponse("rate limited", 429));
    await settleTasks();
    assert.deepEqual(sw.requests.slice(6), [urls[7].lxns]);

    net.settle(urls[0].lxns, corsResponse());
    await settleTasks();
    assert.deepEqual(sw.requests.slice(7), [urls[5].saltMeta]);

    await settleAll(net);
    await Promise.all(responses);
});

test("covers scrolled off screen go back to first-requested order", async () => {
    const net = deferredNetwork();
    const sw = workerHarness(net.network);
    const urls = coverUrls(8);
    const responses = urls.map(url => sw.request(url.saltMeta));
    await settleTasks();

    sw.message({ action: "coverPriority", urls: [urls[7].saltMeta] });
    sw.message({ action: "coverPriority", urls: [] });
    net.settle(urls[0].lxns, corsResponse());
    await settleTasks();
    assert.deepEqual(sw.requests.slice(6), [urls[6].lxns]);

    await settleAll(net);
    await Promise.all(responses);
});

const lxnsIconUrl = "https://assets2.lxns.net/maimai/icon/101.png";
const oldIconUrl = "https://collectionimg.maimai.realtvop.top/icon/000101.png";

test("an LXNS collection image is served from the cache entry under its old image-host URL", async () => {
    const sw = workerHarness(() => assert.fail("network request"));
    sw.covers.set(oldIconUrl, corsResponse());

    const response = await sw.request(lxnsIconUrl);
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), png);
    assert.deepEqual(sw.requests, []);
});

test("a missing collection image loads from LXNS once and is saved under the old URL", async () => {
    const sw = workerHarness(() => corsResponse());
    const plateUrl = "https://assets2.lxns.net/maimai/plate/557001.png";
    const responses = await Promise.all([
        sw.request(lxnsIconUrl),
        sw.request(`${lxnsIconUrl}?v=1`),
        sw.request(plateUrl),
    ]);

    for (const response of responses) {
        assert.deepEqual(Buffer.from(await response.arrayBuffer()), png);
    }
    assert.deepEqual(sw.requests, [lxnsIconUrl, plateUrl]);
    const oldPlateUrl = "https://collectionimg.maimai.realtvop.top/plate/557001.png";
    assert.deepEqual([...sw.covers.keys()].sort(), [oldIconUrl, oldPlateUrl].sort());
});

test("a collection image falls back to the old host and fails without a placeholder", async () => {
    const rateLimited = corsResponse("rate limited", 429);
    const sw = workerHarness(url => (url === lxnsIconUrl ? rateLimited : corsResponse()));
    const response = await sw.request(lxnsIconUrl);
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), png);
    assert.deepEqual(sw.requests, [lxnsIconUrl, oldIconUrl]);
    assert.deepEqual([...sw.covers.keys()], [oldIconUrl]);

    const failing = workerHarness(() => corsResponse("unavailable", 503));
    const failed = await failing.request(lxnsIconUrl);
    assert.equal(failed.type, "error");
    assert.equal(failing.covers.size, 0);
});

test("collection images share the six-request queue and on-screen priority with covers", async () => {
    const net = deferredNetwork();
    const sw = workerHarness(net.network);
    const urls = coverUrls(7);
    const responses = urls.map(url => sw.request(url.saltMeta));
    responses.push(sw.request(lxnsIconUrl));
    await settleTasks();
    const firstSix = urls.slice(0, 6).map(url => url.lxns);
    assert.deepEqual(sw.requests, firstSix);

    sw.message({ action: "coverPriority", urls: [`${lxnsIconUrl}?v=1`] });
    net.settle(urls[0].lxns, corsResponse());
    await settleTasks();
    assert.deepEqual(sw.requests.slice(6), [lxnsIconUrl]);

    net.settle(urls[1].lxns, corsResponse());
    await settleTasks();
    assert.deepEqual(sw.requests.slice(7), [urls[6].lxns]);

    await settleAll(net);
    await Promise.all(responses);
    assert.ok(sw.covers.has(oldIconUrl));
});
