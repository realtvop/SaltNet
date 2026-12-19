import { describe, expect, it } from "vitest";
import { generateAccountId, isCanonicalAccountId, normalizeAccountId } from "../src/account-id";

describe("sync account IDs", () => {
    it("generates canonical IDs with enough variation", () => {
        const ids = new Set(Array.from({ length: 512 }, () => generateAccountId()));

        expect(ids.size).toBe(512);
        for (const id of ids) expect(isCanonicalAccountId(id)).toBe(true);
    });

    it("normalizes lowercase and compact input", () => {
        expect(normalizeAccountId(" abcd1234 ")).toBe("ABCD-1234");
        expect(normalizeAccountId("abcd-1234")).toBe("ABCD-1234");
    });

    it("rejects malformed input", () => {
        expect(() => normalizeAccountId("ABC-1234")).toThrowError("同步账户 ID 格式无效");
        expect(() => normalizeAccountId("ABCD-12_4")).toThrowError("同步账户 ID 格式无效");
    });
});
