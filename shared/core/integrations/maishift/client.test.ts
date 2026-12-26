import type { SavedMusicList } from "../../music/type";
import { describe, expect, it } from "vitest";
import { createNetSyncUpdate, matchNetScores } from "../net/match";
import { fetchMaishiftScores, normalizeMaishiftHandle } from "./client";

// Made-up player and scores in the shape of https://maimai.shiftpsh.com/api/v1/openapi.json.
const PROFILE = { handle: "tester", region: "intl", profile: { name: "Ｔｅｓｔ", rating: 293 } };

function record(change: object = {}) {
    return {
        chartId: 1,
        title: "Link",
        type: "STANDARD",
        difficulty: "MASTER",
        level: "13",
        internalLevel: 130,
        achievement: 1005000,
        combo: "ALL_PERFECT",
        sync: "FULL_SYNC_DX",
        dxScore: 1200,
        dxScoreMax: 1500,
        rating: 293,
        ratingAccurate: true,
        ...change,
    };
}

function read(records: unknown[], calls: { url: string; headers?: object }[] = []) {
    return fetchMaishiftScores({
        handle: "te/st",
        server: "intl",
        apiKey: "test-key",
        fetch: async (url, init) => {
            calls.push({ url, headers: init?.headers });
            const body = url.includes("/records")
                ? { syncedAt: "2026-12-20T00:00:00.000Z", records }
                : PROFILE;
            return new Response(JSON.stringify(body));
        },
    });
}

function fail(status: number, body: string) {
    return fetchMaishiftScores({
        handle: "tester",
        server: "intl",
        apiKey: "test-key",
        fetch: async () => new Response(body, { status }),
    });
}

describe("the handle a player types", () => {
    it("is read from plain text, with an @, and from a profile address", () => {
        expect(normalizeMaishiftHandle(" tester ")).toBe("tester");
        expect(normalizeMaishiftHandle("@tester")).toBe("tester");
        expect(
            normalizeMaishiftHandle("https://maimai.shiftpsh.com/en@intl/profile/te%20st/home")
        ).toBeNull();
        expect(
            normalizeMaishiftHandle("https://maimai.shiftpsh.com/en@intl/profile/tester/home?a=1")
        ).toBe("tester");
    });

    it("is refused when it cannot be one", () => {
        for (const input of ["", "@", "a b", "a/b", "x".repeat(33), "/profile/%E0%A4%A"]) {
            expect(normalizeMaishiftHandle(input)).toBeNull();
        }
    });
});

describe("reading a maishift profile", () => {
    it("asks for the player and the records of the server with the key in a header", async () => {
        const calls: { url: string; headers?: object }[] = [];
        const scores = await read([record()], calls);
        expect(calls).toEqual([
            {
                url: "https://maimai.shiftpsh.com/api/v1/profiles/te%2Fst?region=intl",
                headers: { "X-API-Key": "test-key" },
            },
            {
                url: "https://maimai.shiftpsh.com/api/v1/profiles/te%2Fst/records?region=intl",
                headers: { "X-API-Key": "test-key" },
            },
        ]);
        expect(scores).toEqual({
            collectedAt: Date.UTC(2026, 11, 20),
            player: { name: "Ｔｅｓｔ", rating: 293 },
            records: [
                {
                    title: "Link",
                    genre: null,
                    type: "SD",
                    difficulty: 3,
                    level: "13",
                    achievements: 100.5,
                    dxScore: 1200,
                    dxScoreMax: 1500,
                    fc: "ap",
                    fs: "fsd",
                },
            ],
        });
    });

    it("gives back the full-width space that is a title", async () => {
        const scores = await read([record({ title: "" }), record({ title: "　" })]);
        expect(scores.records.map(item => item.title)).toEqual(["　", "　"]);
    });

    it("fails as a whole when one record is not understood or there are none", async () => {
        await expect(read([record(), record({ combo: "NEW" })])).rejects.toThrow("无法识别");
        await expect(read([record({ achievement: 1010001 })])).rejects.toThrow("无法识别");
        await expect(read([])).rejects.toThrow("还没有成绩");
    });

    it("explains the errors of the API", async () => {
        const body = JSON.stringify({ error: { code: "not_public", message: "x" } });
        await expect(fail(403, body)).rejects.toMatchObject({
            code: "not_public",
            message: "这个 maishift 用户没有公开个人主页",
        });
        await expect(fail(502, "<html>")).rejects.toMatchObject({
            code: null,
            message: "maishift 请求失败（HTTP 502）",
        });
    });
});

describe("turning maishift scores into an update", () => {
    const chart = (id: number, genre: string, deluxeScoreMax: number) => ({
        id,
        info: { grade: 3, constant: 13, level: "13", deluxeScoreMax },
        music: { id, info: { id, title: "Link", type: "SD", genre, isNew: false } },
    });
    const music = {
        musicList: {},
        chartList: { 1: chart(1, "舞萌", 900), 2: chart(2, "niconico & VOCALOID", 1500) },
    } as unknown as SavedMusicList;

    it("tells songs of the same title apart by their highest DX score", async () => {
        const scores = await read([record(), record({ dxScoreMax: 1 })]);
        const matched = matchNetScores(scores, music);
        expect(matched.records.map(item => item.song_id)).toEqual([2]);
        expect(matched.unmatched).toHaveLength(1);
        expect(createNetSyncUpdate(scores, matched, undefined, "maishift")).toMatchObject({
            name: "Test",
            rating: 293,
            updateTime: Date.UTC(2026, 11, 20),
            scoreHistorySource: "maishift",
        });
    });
});
