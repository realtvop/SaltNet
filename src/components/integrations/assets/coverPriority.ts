import { isCoverURL, isLXNSCollectionImageURL } from "./index";

/** Waits this long after the last change before telling the service worker, to batch scrolling. */
const REPORT_DELAY_MS = 100;

/** A cover on screen: its URL and the top and left of its image in the viewport. */
export type VisibleCover = [url: string, top: number, left: number];

/**
 * Orders the covers on screen top to bottom, then left to right, keeping the first copy of each URL.
 */
export function orderVisibleCovers(covers: VisibleCover[]): string[] {
    const sorted = [...covers].sort((a, b) => a[1] - b[1] || a[2] - b[2]);
    return [...new Set(sorted.map(cover => cover[0]))];
}

/** Images the service worker loads through its queue: song covers and LXNS collection images. */
export function isQueuedImageURL(url: string): boolean {
    return isCoverURL(url) || isLXNSCollectionImageURL(url);
}

function canReport(): boolean {
    if (!("serviceWorker" in navigator)) {
        return false;
    }
    return typeof IntersectionObserver !== "undefined" && typeof MutationObserver !== "undefined";
}

function imagesIn(node: Node): HTMLImageElement[] {
    if (node instanceof HTMLImageElement) {
        return [node];
    }
    if (node instanceof Element) {
        return [...node.querySelectorAll("img")];
    }
    return [];
}

function toVisibleCover(img: HTMLImageElement): VisibleCover {
    const rect = img.getBoundingClientRect();
    return [img.src, rect.top, rect.left];
}

/**
 * Tells the service worker which song covers and LXNS collection images are on screen, so it loads
 * them before images the user has scrolled past or not reached yet. The worker still loads the
 * others afterwards.
 */
export function startCoverPriority(): void {
    if (!canReport()) {
        return;
    }

    const tracked = new Set<HTMLImageElement>();
    const visible = new Set<HTMLImageElement>();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let lastReport = "";

    function report(): void {
        timer = undefined;
        const controller = navigator.serviceWorker.controller;
        if (!controller) {
            return;
        }
        const onScreen = [...visible].filter(img => img.isConnected && isQueuedImageURL(img.src));
        const urls = orderVisibleCovers(onScreen.map(toVisibleCover));
        const key = urls.join("\n");
        if (key === lastReport) {
            return;
        }
        lastReport = key;
        controller.postMessage({ action: "coverPriority", urls });
    }

    function scheduleReport(): void {
        timer ??= setTimeout(report, REPORT_DELAY_MS);
    }

    function onIntersection(entries: IntersectionObserverEntry[]): void {
        for (const entry of entries) {
            const img = entry.target as HTMLImageElement;
            visible.delete(img);
            if (entry.isIntersecting) {
                visible.add(img);
            }
        }
        scheduleReport();
    }
    const intersection = new IntersectionObserver(onIntersection);

    function untrack(img: HTMLImageElement): void {
        if (!tracked.delete(img)) {
            return;
        }
        visible.delete(img);
        intersection.unobserve(img);
        scheduleReport();
    }

    function track(img: HTMLImageElement): void {
        if (!img.isConnected || !isQueuedImageURL(img.src)) {
            untrack(img);
            return;
        }
        if (tracked.has(img)) {
            // The same element may now show another cover.
            scheduleReport();
            return;
        }
        tracked.add(img);
        intersection.observe(img);
    }

    function onMutation(records: MutationRecord[]): void {
        for (const record of records) {
            if (record.type === "attributes") {
                imagesIn(record.target).forEach(track);
            }
            record.removedNodes.forEach(node => imagesIn(node).forEach(untrack));
            record.addedNodes.forEach(node => imagesIn(node).forEach(track));
        }
    }
    const mutations = new MutationObserver(onMutation);
    mutations.observe(document.body, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: ["src"],
    });
    imagesIn(document.body).forEach(track);

    function onControllerChange(): void {
        lastReport = "";
        scheduleReport();
    }
    navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);
}
