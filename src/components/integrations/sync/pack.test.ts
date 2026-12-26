import { describe, expect, it } from "vitest";
import { decodeBody, encodeBody } from "./pack";

describe("sync body packing", () => {
    it("restores every kind of value", () => {
        const values: unknown[] = [
            null,
            "p1 text",
            [],
            {},
            [{}, {}],
            { a: {}, b: {} },
            [{ a: 1 }],
            [null, { a: 1 }, { a: 2 }],
            [[{ a: 1 }, { a: 1 }], []],
            [
                { a: 1, b: null, c: { x: [1, 2] } },
                { a: 1, c: { x: [] }, d: "唯一" },
            ],
            [{ a: { "=": 1 } }, { a: { "=": 2 } }],
            [
                { "?": [0], v: [1] },
                { "?": [1], v: [2] },
            ],
            { "10-3": { fc: "", n: 0 }, "9-3": { fc: "ap" }, x: { n: false } },
        ];
        for (const value of values) expect(decodeBody(encodeBody(value))).toEqual(value);
    });

    it("does not depend on key order", () => {
        expect(encodeBody([{ a: 1, b: 2 }, { a: 3 }])).toBe(encodeBody([{ b: 2, a: 1 }, { a: 3 }]));
        expect(encodeBody({ x: { a: 1 }, y: { b: 1 } })).toBe(
            encodeBody({ y: { b: 1 }, x: { a: 1 } })
        );
    });

    it("reads the plain JSON written by earlier versions", () => {
        const value = { uid: "user-a", list: [{ a: 1 }, { a: 1 }] };
        expect(decodeBody(JSON.stringify(value))).toEqual(value);
    });

    it("refuses data that already uses the table marker", () => {
        expect(() => encodeBody({ "~": 1 })).toThrow("保留字段");
    });
});
