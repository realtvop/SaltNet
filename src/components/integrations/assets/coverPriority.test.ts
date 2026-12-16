import type { VisibleCover } from "./coverPriority";
import { describe, expect, it } from "vitest";
import { orderVisibleCovers } from "./coverPriority";
import { isCoverURL } from "./index";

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
