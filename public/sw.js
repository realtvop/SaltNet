"use strict";

var cacheStorageKey = "SaltNetv1-";

const FONT_HOSTS = ["fonts.googleapis.cn", "fonts.gstatic.cn", "fonts.googleapis.com", "fonts.gstatic.com"];
const SONG_COVER_ORIGIN = "https://meta.salt.realtvop.top";
const SONG_COVER_PATH = /^\/covers\/(\d{6})\.png$/;
// Icons, plates and frames load from LXNS but are cached under their old image-host URLs, so
// images cached before the switch keep serving. They share the cover queue, which limits how many
// LXNS requests run at once, and fall back to the old host.
const LXNS_ASSET_ORIGIN = "https://assets2.lxns.net";
const LXNS_COLLECTION_PATH = /^\/maimai\/(icon|plate|frame)\/(\d+)\.png$/;
const COLLECTION_IMAGE_ORIGIN = "https://collectionimg.maimai.realtvop.top";
// Each request may take this long once it starts; time spent waiting in the queue does not count.
const SONG_COVER_TIMEOUT_MS = 15000;
const SONG_COVER_CONCURRENCY = 6;
const pendingSongCovers = new Map();
// Waiting cover requests, ordered by when the page first asked for the cover. Lazy images are
// requested from the top of the page down, so covers near the top load first, and a fallback keeps
// its cover's original place instead of joining the back of the line.
const songCoverQueue = [];
let activeSongCoverRequests = 0;
let nextSongCoverOrder = 0;
// Covers the page last reported on screen, mapped to their position from the top. They leave the
// queue before every other cover; the rest keep the order above.
let songCoverPriority = new Map();

const CORE = [
    "/",
    "/index.html",
    "/favicon.ico",
    "/favicon.png",
    "/manifest.json",
    "/icons/random.png",
    "/icons/a.png",
    "/icons/aa.png",
    "/icons/aaa.png",
    "/icons/b.png",
    "/icons/bb.png",
    "/icons/bbb.png",
    "/icons/c.png",
    "/icons/d.png",
    "/icons/music_icon_ap.png",
    "/icons/music_icon_app.png",
    "/icons/music_icon_fc.png",
    "/icons/music_icon_fcp.png",
    "/icons/music_icon_fdx.png",
    "/icons/music_icon_fdxp.png",
    "/icons/music_icon_fs.png",
    "/icons/music_icon_fsp.png",
    "/icons/music_icon_sync.png",
    "/icons/s.png",
    "/icons/splus.png",
    "/icons/ss.png",
    "/icons/ssplus.png",
    "/icons/sss.png",
    "/icons/sssplus.png",
    "/icons/star1.png",
    "/icons/star2.png",
    "/icons/star3.png",
    "/MaterialIcons/regular.css",
    "/MaterialIcons/regular.woff2",
    "/b50_background.png",
];

function parseURL(url) {
    let tmp = url.substr(url.indexOf("//") + 2);
    let host = tmp.substr(0, tmp.indexOf("/"));
    let tmp2 = tmp.substr(tmp.indexOf("/"));
    let qm = tmp2.indexOf("?");
    let path, queryParam;
    if (qm < 0) {
        path = tmp2;
        queryParam = undefined;
    } else {
        path = tmp2.substr(0, qm);
        queryParam = tmp2.substr(qm);
    }

    return {
        path,
        host,
        queryParam,
    };
}

function cacheFirst(request, key) {
    return caches.open(key).then((cache) => {
        return cache.match(request, { ignoreSearch: true, ignoreVary: true }).then((response) => {
            return (
                response ||
                fetch(request).then((response) => {
                    if (response.ok || response.type === "opaque") cache.put(request, response.clone());
                    return response;
                })
            );
        });
    });
}

function cacheFirstForFonts(request, key) {
    return caches.open(key).then((cache) => {
        return cache.match(request).then((response) => {
            if (response) return response;
            return fetch(request).then((response) => {
                if (!response.ok && response.type !== "opaque") return response;
                return cache.put(request, response.clone()).then(
                    () => response,
                    () => response
                );
            });
        });
    });
}

async function cacheFirstForCovers(request, key) {
    const cache = await caches.open(key);
    const matchOptions = { ignoreSearch: true, ignoreVary: true };
    const cached = await cache.match(request, matchOptions);
    if (cached?.ok && cached.type === "cors") return cached;
    if (cached) await cache.delete(request, matchOptions).catch(() => {});

    const response = await fetch(request);
    if (response.ok && response.type === "cors") {
        await cache.put(request, response.clone()).catch(() => {});
    }
    return response;
}

async function isSongCover(response) {
    if (response?.status !== 200 || response.type !== "cors") return false;

    try {
        const blob = await response.clone().blob();
        const signature = new Uint8Array(await blob.slice(0, 8).arrayBuffer());
        const pngSignature = [137, 80, 78, 71, 13, 10, 26, 10];
        if (!pngSignature.every((byte, index) => signature[index] === byte)) return false;

        const bitmap = await createImageBitmap(blob);
        bitmap.close();
        return true;
    } catch {
        return false;
    }
}

function collectionImageCacheUrl(kind, id) {
    return `${COLLECTION_IMAGE_ORIGIN}/${kind}/${id.padStart(6, "0")}.png`;
}

// The cache URL of a song cover or LXNS collection image, which also keys its queue position.
function songCoverKey(url) {
    try {
        const parsed = new URL(url);
        if (parsed.origin === SONG_COVER_ORIGIN && SONG_COVER_PATH.test(parsed.pathname)) {
            return SONG_COVER_ORIGIN + parsed.pathname;
        }
        const collection = parsed.origin === LXNS_ASSET_ORIGIN && LXNS_COLLECTION_PATH.exec(parsed.pathname);
        if (collection) return collectionImageCacheUrl(collection[1], collection[2]);
    } catch {
        // Ignore anything that is not a cover URL.
    }
}

function setSongCoverPriority(urls) {
    const priority = new Map();
    if (Array.isArray(urls)) {
        for (const url of urls) {
            const key = typeof url === "string" ? songCoverKey(url) : undefined;
            if (key && !priority.has(key)) priority.set(key, priority.size);
        }
    }
    songCoverPriority = priority;
}

function nextSongCoverIndex() {
    let next = 0;
    let nextRank = Infinity;
    songCoverQueue.forEach((entry, index) => {
        const rank = songCoverPriority.get(entry.key);
        if (rank !== undefined && rank < nextRank) {
            next = index;
            nextRank = rank;
        }
    });
    return next;
}

function drainSongCoverQueue() {
    while (activeSongCoverRequests < SONG_COVER_CONCURRENCY && songCoverQueue.length) {
        const [{ run }] = songCoverQueue.splice(nextSongCoverIndex(), 1);
        activeSongCoverRequests++;
        run().finally(() => {
            activeSongCoverRequests--;
            drainSongCoverQueue();
        });
    }
}

function queueSongCoverRequest(order, key, task) {
    return new Promise(resolve => {
        const entry = { order, key, run: () => task().then(resolve, () => resolve(undefined)) };
        let index = songCoverQueue.findIndex(queued => queued.order > order);
        if (index < 0) index = songCoverQueue.length;
        songCoverQueue.splice(index, 0, entry);
        drainSongCoverQueue();
    });
}

function fetchSongCover(url, cacheUrl, order) {
    return queueSongCoverRequest(order, cacheUrl, () => requestSongCover(url));
}

async function requestSongCover(url) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), SONG_COVER_TIMEOUT_MS);
    try {
        const response = await fetch(url, {
            mode: "cors",
            credentials: "omit",
            cache: "no-store",
            signal: controller.signal,
        });
        if (await isSongCover(response)) return response;
    } catch {
        // Try the next source when the network request fails.
    } finally {
        clearTimeout(timeout);
    }
}

// Serves an image cached under cacheUrl, or tries the sources in turn through the queue and saves
// the first valid PNG under cacheUrl. Returns undefined when every source fails.
async function loadQueuedImage(cacheUrl, sources, order) {
    const cache = await caches.open(cacheStorageKey + "Covers").catch(() => undefined);
    const matchOptions = { ignoreSearch: true, ignoreVary: true };
    const cached = await cache?.match(cacheUrl, matchOptions).catch(() => undefined);
    if (await isSongCover(cached)) return cached;
    if (cached) await cache.delete(cacheUrl, matchOptions).catch(() => {});

    for (const source of sources) {
        const response = await fetchSongCover(source, cacheUrl, order);
        if (response) {
            await cache?.put(cacheUrl, response.clone()).catch(() => {});
            return response;
        }
    }
}

async function loadSongCover(cacheUrl, songId, order) {
    const response = await loadQueuedImage(
        cacheUrl,
        [`${LXNS_ASSET_ORIGIN}/maimai/jacket/${songId}.png`, cacheUrl],
        order
    );
    if (response) return response;

    const placeholder = await caches
        .match(new URL("/icons/random.png", self.location.href).href, {
            cacheName: cacheStorageKey + "Main",
        })
        .catch(() => undefined);
    if (!placeholder?.ok) return Response.error();
    return new Response(placeholder.body, {
        headers: { "Content-Type": "image/png", "Cache-Control": "no-store" },
    });
}

// Concurrent requests for the same image share one lookup.
async function sharedImageResponse(cacheUrl, load) {
    let pending = pendingSongCovers.get(cacheUrl);
    if (!pending) {
        pending = load(nextSongCoverOrder++).finally(() => pendingSongCovers.delete(cacheUrl));
        pendingSongCovers.set(cacheUrl, pending);
    }
    return (await pending).clone();
}

function songCoverResponse(path, songId) {
    const cacheUrl = SONG_COVER_ORIGIN + path;
    return sharedImageResponse(cacheUrl, order => loadSongCover(cacheUrl, songId, order));
}

// Without a placeholder: a song cover would be the wrong picture, so a failed image stays broken.
function collectionImageResponse(lxnsUrl, kind, id) {
    const cacheUrl = collectionImageCacheUrl(kind, id);
    return sharedImageResponse(cacheUrl, async order => {
        return (await loadQueuedImage(cacheUrl, [lxnsUrl, cacheUrl], order)) ?? Response.error();
    });
}

function cacheOrOnline(request, key) {
    return caches.open(key).then((cache) => {
        return cache.match(request, { ignoreSearch: true, ignoreVary: true }).then((response) => {
            return response || fetch(request);
        });
    });
}

function onlineFirst(request, key) {
    return caches.open(key).then((cache) => {
        const offlineFetch = () => {
            return cache.match(request, { ignoreSearch: true, ignoreVary: true }).then((response) => {
                return response;
            });
        };
        if (!navigator.onLine) return offlineFetch();
        return fetch(request)
            .then((response) => {
                if (response.ok) cache.put(request, response.clone());
                return response;
            })
            .catch(offlineFetch);
    });
}

const MAIN_CACHE = cacheStorageKey + "Main";
const STATE_CACHE = cacheStorageKey + "State";
// Which paths the last update kept, so the one after it can still leave them for pages that have
// not reloaded yet.
const PRECACHE_STATE_URL = "/__saltnet-precache-state.json";
// Each cached app file carries the SHA-256 that latest.json listed for it.
const HASH_HEADER = "X-SaltNet-Hash";

function sameOriginUrl(path) {
    return new URL(path, self.location.href).href;
}

async function sha256Hex(buffer) {
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", buffer));
    return Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
}

// The files kept for offline use: CORE and the build's assets, mapped to their expected hashes.
// "/" is served index.html.
function precacheList(files) {
    const list = new Map();
    for (const path of CORE) {
        const hash = files[path === "/" ? "/index.html" : path];
        if (typeof hash === "string") list.set(path, hash);
    }
    for (const [path, hash] of Object.entries(files)) {
        if (path.startsWith("/assets/") && typeof hash === "string") list.set(path, hash);
    }
    return list;
}

// Downloads a file and checks it against latest.json. A copy that does not match may be stale in
// the HTTP cache or a CDN, so it is asked for once more bypassing the HTTP cache. A forced download
// bypasses it from the start.
async function downloadAppFile(path, hash, force) {
    for (const cacheMode of force ? ["reload"] : ["no-cache", "reload"]) {
        const response = await fetch(sameOriginUrl(path), { cache: cacheMode });
        if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
        const body = await response.arrayBuffer();
        if ((await sha256Hex(body)) !== hash) continue;

        const headers = new Headers(response.headers);
        // The body is stored decoded.
        headers.delete("Content-Encoding");
        headers.delete("Content-Length");
        headers.set(HASH_HEADER, hash);
        return new Response(body, { status: response.status, statusText: response.statusText, headers });
    }
    throw new Error(`${path}: the downloaded file does not match latest.json`);
}

async function readPrecacheState(stateCache) {
    try {
        const paths = await (await stateCache.match(sameOriginUrl(PRECACHE_STATE_URL)))?.json();
        return new Set(Array.isArray(paths) ? paths : []);
    } catch {
        return new Set();
    }
}

// Brings the main cache up to the build latest.json describes, downloading only the files whose
// hash changed. Every changed file is downloaded and checked before the cache is touched, and the
// pages go in last, so a failed update leaves the old version whole. With force, every file is
// downloaded again and replaced, whatever its cached hash says.
async function syncMainCache(force = false) {
    const manifestResponse = await fetch(sameOriginUrl("/latest.json"), { cache: "no-store" });
    if (!manifestResponse.ok) throw new Error(`latest.json: HTTP ${manifestResponse.status}`);
    const files = (await manifestResponse.json())?.files;
    if (!files || typeof files !== "object") throw new Error("latest.json does not list files");

    const wanted = precacheList(files);
    if (!wanted.has("/index.html")) throw new Error("latest.json does not list index.html");
    const cache = await caches.open(MAIN_CACHE);
    const stale = [];
    for (const [path, hash] of wanted) {
        const cached = await cache.match(sameOriginUrl(path));
        if (force || cached?.headers.get(HASH_HEADER) !== hash) stale.push([path, hash]);
    }
    const downloaded = await Promise.all(
        stale.map(async ([path, hash]) => [path, await downloadAppFile(path, hash, force)])
    );
    const isPage = path => path === "/" || path.endsWith(".html");
    downloaded.sort(([a], [b]) => isPage(a) - isPage(b));
    for (const [path, response] of downloaded) await cache.put(sameOriginUrl(path), response);

    // Drop what the last two updates did not keep: files of older builds and pages cached while
    // browsing, which would otherwise keep serving an old index.html.
    const stateCache = await caches.open(STATE_CACHE);
    const previous = await readPrecacheState(stateCache);
    for (const request of await cache.keys()) {
        const url = new URL(request.url);
        const keep = !url.search && (wanted.has(url.pathname) || previous.has(url.pathname));
        if (!keep) await cache.delete(request);
    }
    await stateCache.put(
        sameOriginUrl(PRECACHE_STATE_URL),
        new Response(JSON.stringify([...wanted.keys()]), {
            headers: { "Content-Type": "application/json" },
        })
    );
}

let mainCacheSync = Promise.resolve();
function queueMainCacheSync(force = false) {
    // mainCacheSync never rejects.
    const run = mainCacheSync.then(() => syncMainCache(force));
    mainCacheSync = run.catch(() => {});
    return run;
}

self.addEventListener("install", (e) => {
    e.waitUntil(
        queueMainCacheSync().catch(error => {
            console.error("SW_Precache_Failed: ", error);
            return caches.open(MAIN_CACHE).then(cache => cache.addAll(CORE));
        })
    );
    self.skipWaiting();
});

self.addEventListener("fetch", async function (e) {
    if (e.request.method !== "GET") return;
    // Cache matching ignores query parameters, including sync cursors.
    if (e.request.cache === "no-store" || e.request.headers.has("Authorization") ||
        new URL(e.request.url).searchParams.has("nocache")) return;
    const urlOri = e.request.url;
    const urlParsed = parseURL(urlOri);
    const currentUrlParsed = parseURL(self.location.href);
    if (urlOri.startsWith(`${SONG_COVER_ORIGIN}/`)) {
        const cover = SONG_COVER_PATH.exec(urlParsed.path);
        if (cover) {
            e.respondWith(songCoverResponse(urlParsed.path, Number(cover[1])));
            return;
        }
    }
    if (urlOri.startsWith(`${LXNS_ASSET_ORIGIN}/`)) {
        const collection = LXNS_COLLECTION_PATH.exec(urlParsed.path);
        if (collection) {
            e.respondWith(collectionImageResponse(LXNS_ASSET_ORIGIN + urlParsed.path, collection[1], collection[2]));
            return;
        }
    }
    if (urlOri.startsWith("http")) {
        if (FONT_HOSTS.includes(urlParsed.host)) {
            e.respondWith(cacheFirstForFonts(e.request, cacheStorageKey + "Fonts"));
            return;
        } else if (urlParsed.path.endsWith("sw.v2.js") ||
            (urlParsed.path.endsWith(".json") && !urlParsed.path.endsWith("manifest.json")) ||
            urlOri.includes("lxns.net/api") || urlOri.includes("diving-fish.com/api") ||
            urlParsed.host.includes("fonts.googleapis.com") || urlParsed.host.includes("fonts.gstatic.com") ||
            ["saltnet-api.bilibiili.com", "salt_api_backup.realtvop.top", "api.salt.realtvop.top", "www.googletagmanager.com", "vercel.live", "nearcade.phizone.cn"].includes(urlParsed.host) || urlParsed.host.includes("localhost")
        ) {
            return;
        } else if (urlOri.includes("meta.salt.realtvop.top") || urlOri.includes("jacket.maimai.realtvop.top") || urlOri.includes("collectionimg.maimai.realtvop.top") || urlOri.includes("diving-fish.com/covers")) {
            e.respondWith(cacheFirstForCovers(e.request, cacheStorageKey + "Covers"));
            return;
        } else if (urlParsed.host == currentUrlParsed.host) {
            e.respondWith(cacheFirst(e.request, cacheStorageKey + "Main"));
            return;
        } else {
            e.respondWith(cacheFirst(e.request, cacheStorageKey + "ExternalRes"));
            return;
        };
    }
    return;
});
async function cleanCache(name) {
    if (!name.startsWith(cacheStorageKey)) return caches.delete(name);
    if (name !== MAIN_CACHE && name !== cacheStorageKey + "ExternalRes") return;

    // Older workers stored authenticated responses, including snapshots and changes.
    const cache = await caches.open(name);
    const requests = await cache.keys();
    await Promise.all(requests
        .filter(request => request.headers.has("Authorization") ||
            /\/v1\/accounts\/[^/]+\/(changes|snapshot)$/.test(new URL(request.url).pathname))
        .map(request => cache.delete(request, { ignoreVary: true })));
}

self.addEventListener("activate", function (e) {
    e.waitUntil(
        caches.keys()
            .then(names => Promise.all(names.map(cleanCache)))
            .then(() => self.clients.claim())
    );
});

const broadcast = new BroadcastChannel('updateFinish');
const updateFailed = new BroadcastChannel('updateFailed');
self.addEventListener('message', event => {
    const evtAct = event.data?.action;
    if (!evtAct) return;
    if (evtAct === "coverPriority") {
        setSongCoverPriority(event.data.urls);
        return;
    }
    if (evtAct === "update") {
        // The worker reads latest.json itself; the asset list pages send is for older workers.
        const update = queueMainCacheSync(event.data.force === true).then(
            () => broadcast.postMessage({ type: 'UPDATED', }),
            error => {
                console.error("SW_Update_Failed: ", error);
                updateFailed.postMessage({ type: 'FAILED', });
            }
        );
        event.waitUntil?.(update);
    }
});
