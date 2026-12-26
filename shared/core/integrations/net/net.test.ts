import type { SavedMusicList } from "../../music/type";
import type { NetSyncPayload } from "./type";
import { describe, expect, it } from "vitest";
import { collectNetScores } from "./collect";
import { createNetSyncUpdate, matchNetScores } from "./match";
import { parseNetGameVersion, parseNetPlayer, parseNetRecords } from "./parse";
import { parseNetSyncPayload } from "./payload";

// Made-up players and scores in the markup of the website.
const HOME = `<div class="name_block f_l f_16">Ｔｅｓｔ</div>
    <div class="rating_block">12345</div>`;
const VERSIONS = `<select name="genre"><option value="99" >All</option></select>
    <select name="version" class="w_300 m_10">
        <option value="25" >CiRCLE</option><option value="26" >CiRCLE PLUS</option>
    </select>`;

function heading(genre: string): string {
    return `<div class="screw_block m_15 f_15 p_s">${genre}</div>`;
}

function song(title: string, kind: string, score = "", level = "13+"): string {
    return `<div class="w_450 m_15 p_r f_0" ><div class="music_master_score_back pointer p_3">
        <img src="/img/diff_master.png" class="h_20 f_l"><div class="clearfix"></div>
        <div class="music_lv_block f_r t_c f_14">${level}</div>
        <div class="music_name_block t_l f_13 break">${title}</div>${score}
        </div><img src="/img/music_${kind}.png" class="music_kind_icon "/></div>`;
}

function score(achievements: string, dx: string, icons: string[]): string {
    return `<div class="music_score_block w_112 t_r f_l f_12">${achievements}%</div>
        <div class="music_score_block w_190 t_r f_l f_12"><img src="/img/deluxscore.png"/>
            ${dx}
        </div>${icons.map(icon => `<img src="/img/music_icon_${icon}.png?ver=1.65"/>`).join("")}`;
}

const MASTER =
    heading("niconico＆VOCALOID™") +
    song("Link", "standard", score("100.5000", "1,200 / 1,500", ["fdx", "ap", "sssp"])) +
    song("A &amp; &lt;B&gt;", "dx", score("99.0000", "900 / 1,500", ["back", "fc", "ss"])) +
    heading("maimai") +
    song("Link", "standard", score("97.0000", "800 / 1,500", ["sync", "back", "s"])) +
    song("Not played", "dx");

describe("reading the NET pages", () => {
    it("reads the player and the newest version", () => {
        expect(parseNetPlayer(HOME)).toEqual({ name: "Ｔｅｓｔ", rating: 12345 });
        expect(parseNetGameVersion(VERSIONS)).toBe("CiRCLE PLUS");
    });

    it("reads played charts with their genre", () => {
        expect(parseNetRecords(MASTER, 3)).toEqual([
            {
                title: "Link",
                genre: "niconico＆VOCALOID™",
                type: "SD",
                difficulty: 3,
                level: "13+",
                achievements: 100.5,
                dxScore: 1200,
                dxScoreMax: 1500,
                fc: "ap",
                fs: "fsd",
            },
            expect.objectContaining({ title: "A & <B>", type: "DX", fc: "fc", fs: "" }),
            expect.objectContaining({ title: "Link", genre: "maimai", fc: "", fs: "sync" }),
        ]);
    });

    it("keeps a title that is only a space", () => {
        const [record] = parseNetRecords(
            heading("maimai") + song("　", "dx", score("90.0000", "1 / 3", [])),
            3
        );
        expect(record!.title).toBe("　");
    });

    it("refuses pages it does not understand", () => {
        expect(() => parseNetPlayer("<title>Login</title>")).toThrow("请先登录 NET");
        expect(() => parseNetGameVersion(HOME)).toThrow();
        expect(() => parseNetRecords("<title>Error</title>", 0)).toThrow("成绩页是空的");
        expect(() =>
            parseNetRecords(song("X", "dx", score("90.0000", "1 / 3", ["new"])), 0)
        ).toThrow("无法识别成绩图标");
    });
});

function site(pages: Record<string, string> = {}) {
    return async (path: string) => {
        const page = pages[path];
        if (page !== undefined) return page;
        if (path === "home/") return HOME;
        if (path === "record/musicVersion/") return VERSIONS;
        return path.endsWith("diff=3") ? MASTER : heading("maimai") + song("Not played", "dx");
    };
}

describe("collecting the scores of a player", () => {
    it("reads one page at a time and reports progress", async () => {
        let active = 0;
        const progress: number[] = [];
        const fetchPage = site();
        const payload = await collectNetScores({
            server: "intl",
            now: () => 1000,
            onProgress: done => progress.push(done),
            fetchPage: async path => {
                active += 1;
                expect(active).toBe(1);
                await Promise.resolve();
                active -= 1;
                return fetchPage(path);
            },
        });
        expect(progress).toEqual([1, 2, 3, 4, 5, 6, 7]);
        expect(payload).toMatchObject({ server: "intl", collectedAt: 1000 });
        expect(payload.records).toHaveLength(3);
        expect(parseNetSyncPayload(JSON.stringify(payload))).toEqual(payload);
    });

    it("gives nothing when one page fails", async () => {
        await expect(
            collectNetScores({
                server: "intl",
                fetchPage: site({ "record/musicGenre/search/?genre=99&diff=4": "" }),
            })
        ).rejects.toThrow("成绩页是空的");
    });
});

const PAYLOAD: NetSyncPayload = {
    schema: 1,
    server: "intl",
    collectedAt: 2000,
    gameVersion: "CiRCLE PLUS",
    player: { name: "Ｔｅｓｔ", rating: 293 },
    records: parseNetRecords(MASTER, 3),
};

describe("checking received data", () => {
    it("refuses anything that is not a complete reading", () => {
        const bad = (change: object) => () => parseNetSyncPayload({ ...PAYLOAD, ...change });
        expect(() => parseNetSyncPayload("hello")).toThrow("不是从 NET 复制");
        expect(() => parseNetSyncPayload(null)).toThrow("不是从 NET 复制");
        expect(bad({ schema: 2 })).toThrow("版本不受支持");
        expect(bad({ server: "cn" })).toThrow("不完整");
        expect(bad({ server: "toString" })).toThrow("不完整");
        expect(bad({ records: [{ ...PAYLOAD.records[0], achievements: 102 }] })).toThrow("不完整");
        expect(bad({ records: [{ ...PAYLOAD.records[0], fc: "x" }] })).toThrow("不完整");
    });
});

function musicList(): SavedMusicList {
    const chart = (id: number, title: string, type: string, genre: string, isNew: boolean) => ({
        id,
        info: { grade: 3, constant: 13, level: "13" },
        music: { id, info: { id, title, type, genre, isNew } },
    });
    return {
        musicList: {},
        chartList: {
            1: chart(1, "Link", "SD", "niconico & VOCALOID", false),
            2: chart(2, "Link", "SD", "舞萌", true),
            3: chart(10003, "a & <b>", "DX", "舞萌", false),
        },
    } as unknown as SavedMusicList;
}

describe("matching scores to charts", () => {
    const matched = matchNetScores(PAYLOAD, musicList());

    it("tells songs of the same title apart by genre and reports the rest", () => {
        expect(matched.b50.sd.map(record => record.song_id)).toEqual([1]);
        expect(matched.b50.dx.map(record => record.song_id)).toEqual([2]);
        // Titles are case sensitive: two songs differ in nothing else.
        expect(matched.unmatched.map(record => record.title)).toEqual(["A & <B>"]);
    });

    it("rates by the chart data and adds up the B50", () => {
        expect(matched.b50.sd[0]).toMatchObject({ ra: 293, ds: 13, level: "13", rate: "sssp" });
        expect(matched.rating).toBe(matched.b50.sd[0]!.ra + matched.b50.dx[0]!.ra);
    });

    it("takes the total of the matched scores, or the official rating when some are missing", () => {
        const complete = { ...matched, unmatched: [] };
        expect(createNetSyncUpdate(PAYLOAD, complete, undefined).rating).toBe(matched.rating);
        expect(matched.rating).not.toBe(PAYLOAD.player.rating);
        expect(createNetSyncUpdate(PAYLOAD, matched, undefined).rating).toBe(293);
    });

    it("becomes an update", () => {
        const update = createNetSyncUpdate(PAYLOAD, matched, undefined);
        expect(update).toMatchObject({
            name: "Test",
            rating: 293,
            updateTime: 2000,
            scoreHistorySource: "net",
        });
        expect(Object.values(update.detailed!)).toHaveLength(2);
    });
});
