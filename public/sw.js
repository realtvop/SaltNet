"use strict";

var cacheStorageKey = "SaltNetv1-";

const FONT_HOSTS = ["fonts.googleapis.cn", "fonts.gstatic.cn", "fonts.googleapis.com", "fonts.gstatic.com"];
const SONG_COVER_ORIGIN = "https://meta.salt.realtvop.top";
const SONG_COVER_PATH = /^\/covers\/(\d{6})\.png$/;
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

function songCoverKey(url) {
    try {
        const parsed = new URL(url);
        if (parsed.origin !== SONG_COVER_ORIGIN || !SONG_COVER_PATH.test(parsed.pathname)) return;
        return SONG_COVER_ORIGIN + parsed.pathname;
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

async function loadSongCover(cacheUrl, songId, order) {
    const cache = await caches.open(cacheStorageKey + "Covers").catch(() => undefined);
    const matchOptions = { ignoreSearch: true, ignoreVary: true };
    const cached = await cache?.match(cacheUrl, matchOptions).catch(() => undefined);
    if (await isSongCover(cached)) return cached;
    if (cached) await cache.delete(cacheUrl, matchOptions).catch(() => {});

    const response =
        (await fetchSongCover(`https://assets2.lxns.net/maimai/jacket/${songId}.png`, cacheUrl, order)) ??
        (await fetchSongCover(cacheUrl, cacheUrl, order));
    if (response) {
        await cache?.put(cacheUrl, response.clone()).catch(() => {});
        return response;
    }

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

async function songCoverResponse(path, songId) {
    const cacheUrl = SONG_COVER_ORIGIN + path;
    let pending = pendingSongCovers.get(cacheUrl);
    if (!pending) {
        pending = loadSongCover(cacheUrl, songId, nextSongCoverOrder++).finally(() => pendingSongCovers.delete(cacheUrl));
        pendingSongCovers.set(cacheUrl, pending);
    }
    return (await pending).clone();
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

self.addEventListener("install", (e) => {
    e.waitUntil(
        caches.open(cacheStorageKey + "Main").then(function (cache) {
            return cache.addAll(CORE);
        })
    );
    self.skipWaiting();
});

self.addEventListener("fetch", async function (e) {
    if (e.request.method !== "GET") return;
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
self.addEventListener("activate", function (e) {
    e.waitUntil(
        caches
            .keys()
            .then((cacheNames) => {
                return Promise.all(
                    cacheNames
                        .filter((cacheNames) => {
                            return !cacheNames.startsWith(cacheStorageKey);
                        })
                        .map((cacheNames) => {
                            return caches.delete(cacheNames);
                        })
                );
            })
            .then(() => {
                return self.clients.claim();
            })
    );
});

const broadcast = new BroadcastChannel('updateFinish');
self.addEventListener('message', event => {
    const evtAct = event.data?.action;
    if (!evtAct) return;
    if (evtAct === "coverPriority") {
        setSongCoverPriority(event.data.urls);
        return;
    }
    if (evtAct === "update") {
        const assets = JSON.parse(JSON.stringify(CORE));
        for (const asset of event.data.assets) assets.push(`/assets/${asset}`);

        caches.delete(cacheStorageKey + "Main");
        caches.open(cacheStorageKey + "Main").then(function (cache) {
            return cache.addAll(assets);
        }).then(() => {
            broadcast.postMessage({ type: 'UPDATED', });
        });
    }
});
