import type { VisibleCover } from "./coverPriority";
import { describe, expect, it } from "vitest";
import { isQueuedImageURL, orderVisibleCovers } from "./coverPriority";
import { getCollectionImageURL, isCoverURL, isLXNSCollectionImageURL } from "./index";

describe("orderVisibleCovers", () => {
    it("orders covers top to bottom, then left to right, without duplicates", () => {
        const covers: VisibleCover[] = [
            ["c", 200, 0],
            ["b", 0, 300],
            ["a", 0, 0],
            ["b", 400, 0],
        ];
        expect(orderVisibleCovers(covers)).toEqual(["a", "b", "c"]);
    });
});

describe("isCoverURL", () => {
    it("accepts song cover URLs only", () => {
        expect(isCoverURL("https://meta.salt.realtvop.top/covers/001852.png")).toBe(true);
        expect(isCoverURL("https://meta.salt.realtvop.top/covers/001852.png?v=1")).toBe(true);
        expect(isCoverURL("https://meta.salt.realtvop.top/covers/001852.png.bak")).toBe(false);
        expect(isCoverURL("https://meta.salt.realtvop.top/meta.next.json")).toBe(false);
        expect(isCoverURL("https://example.com/covers/001852.png")).toBe(false);
        expect(isCoverURL("blob:https://salt.realtvop.top/1")).toBe(false);
        expect(isCoverURL("")).toBe(false);
    });
});

const LXNS = "https://assets2.lxns.net/maimai";
const IMAGE_HOST = "https://collectionimg.maimai.realtvop.top";

describe("getCollectionImageURL", () => {
    it("uses LXNS for icons, plates and frames and the image host for the rest", () => {
        expect(getCollectionImageURL("icon", 101)).toBe(`${LXNS}/icon/101.png`);
        expect(getCollectionImageURL("Plate", 557001)).toBe(`${LXNS}/plate/557001.png`);
        expect(getCollectionImageURL("frame", 1)).toBe(`${LXNS}/frame/1.png`);
        expect(getCollectionImageURL("character", 101)).toBe(`${IMAGE_HOST}/character/000101.png`);
        expect(getCollectionImageURL("partner", 36)).toBe(`${IMAGE_HOST}/partner/000036.png`);
        expect(getCollectionImageURL("title", 1)).toBe("");
    });
});

describe("isQueuedImageURL", () => {
    it("accepts song covers and LXNS collection images", () => {
        expect(isLXNSCollectionImageURL(`${LXNS}/icon/101.png`)).toBe(true);
        expect(isQueuedImageURL(`${LXNS}/frame/1.png?v=1`)).toBe(true);
        expect(isQueuedImageURL("https://meta.salt.realtvop.top/covers/001852.png")).toBe(true);
        expect(isQueuedImageURL(`${IMAGE_HOST}/character/000101.png`)).toBe(false);
        expect(isQueuedImageURL(`${LXNS}/jacket/1852.png`)).toBe(false);
        expect(isQueuedImageURL(`${LXNS}/icon/101.png.bak`)).toBe(false);
        expect(isQueuedImageURL("not a url")).toBe(false);
    });
});
