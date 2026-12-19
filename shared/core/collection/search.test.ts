import { describe, expect, it } from "vitest";
import { createTextSearch, getNameSearchIndex } from "./search";

describe("createTextSearch", () => {
    it("matches names by pinyin, pinyin initials and traditional or simplified form", () => {
        expect(createTextSearch("qicai").matchesName("七彩区域")).toBe(true);
        expect(createTextSearch("qcqy").matchesName("七彩区域")).toBe(true);
        expect(createTextSearch("東方").matchesName("东方ダンマクカグラちほー")).toBe(true);
        expect(createTextSearch("xingyun").matchesName("七彩区域")).toBe(false);
    });

    it("matches kana names by romaji, also with long vowels shortened", () => {
        expect(createTextSearch("kinoshita").matchesName("キノシタ区域")).toBe(true);
        expect(createTextSearch("derakkuma").matchesName("でらっくま")).toBe(true);
        expect(createTextSearch("tokyo").matchesName("とうきょう")).toBe(true);
    });

    it("matches other texts as written only, ignoring case, spaces and punctuation", () => {
        const search = createTextSearch("full combo");
        expect(search.matchesText("达成 FULL COMBO！")).toBe(true);
        expect(createTextSearch("dacheng").matchesText("达成")).toBe(false);
    });

    it("matches a query of only punctuation as typed", () => {
        expect(createTextSearch("☆").matchesName("スターリースカイ☆パレード")).toBe(true);
        expect(createTextSearch("☆").matchesName("でらっくま")).toBe(false);
    });

    it("builds each name's index once", () => {
        expect(getNameSearchIndex("キノシタ区域")).toBe(getNameSearchIndex("キノシタ区域"));
    });
});
