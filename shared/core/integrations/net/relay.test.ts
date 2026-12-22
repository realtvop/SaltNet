import type { RelayFetch } from "./relay";
import { describe, expect, it } from "vitest";
import { NET_PAGES } from "./collect";
import { fetchNetScores, readRelayParts } from "./relay";

// Made-up pages without scores.
const PAGES = NET_PAGES.map((path, index) => {
    if (index === 0) {
        return `<div class="name_block f_l f_16">Ｔｅｓｔ</div>
            <div class="rating_block">0</div>`;
    }
    if (index === 1) {
        return `<select name="version">
            <option value="26">CiRCLE PLUS</option></select>`;
    }
    return `<div class="screw_block m_15 f_15 p_s">maimai</div>
        <div class="w_450 m_15 p_r f_0" ><div class="music_master_score_back">
        <div class="music_lv_block f_r t_c f_14">1</div>
        <div class="music_name_block t_l f_13 break">Not played ${path}</div></div>
        <img src="/img/music_dx.png" class="music_kind_icon "/></div>`;
});

/** Sends the text in small pieces, which split lines and characters anywhere. */
function stream(text: string, size: number): ReadableStream<Uint8Array> {
    const bytes = new TextEncoder().encode(text);
    let position = 0;
    return new ReadableStream({
        pull(controller) {
            if (position >= bytes.length) controller.close();
            else controller.enqueue(bytes.slice(position, (position += size)));
        },
    });
}

function answer(text: string, status = 200): RelayFetch {
    return async () => ({
        ok: status === 200,
        status,
        body: stream(text, 7),
        json: async () => JSON.parse(text),
    });
}

function read(fetch: RelayFetch, onProgress?: (done: number, total: number) => void) {
    return fetchNetScores({
        url: "https://relay.example",
        server: "intl",
        credentials: { sid: "test-player", password: "test-password" },
        fetch,
        onProgress,
    });
}

const COMPLETE = `b1\n${NET_PAGES.map((path, i) => `page ${path}\n${PAGES[i]}\nb1\n`).join("")}`;

describe("reading through the relay", () => {
    it.each([1, 5, 10_000])("splits parts that arrive %i bytes at a time", async size => {
        const parts = [];
        const text = "b1\npage a\n<p>歌\nb</p>\nb1\nerror 失败\nb1\nunfinished";
        for await (const part of readRelayParts(stream(text, size))) parts.push(part);
        expect(parts).toEqual([
            { head: "page a", body: "<p>歌\nb</p>" },
            { head: "error 失败", body: "" },
        ]);
    });

    it("collects the scores and reports progress", async () => {
        const progress: number[] = [];
        const payload = await read(answer(COMPLETE), done => progress.push(done));
        expect(payload).toMatchObject({
            server: "intl",
            gameVersion: "CiRCLE PLUS",
            player: { name: "Ｔｅｓｔ", rating: 0 },
        });
        expect(progress).toEqual([1, 2, 3, 4, 5, 6, 7]);
    });

    it("shows the reason the relay gives", async () => {
        await expect(read(answer(JSON.stringify({ error: "登录失败" }), 401))).rejects.toThrow(
            "登录失败"
        );
        await expect(read(answer("b1\nerror NET 正在维护\nb1\n"))).rejects.toThrow("NET 正在维护");
    });

    it("gives nothing when the answer breaks off", async () => {
        await expect(read(answer(COMPLETE.slice(0, -10)))).rejects.toThrow("读取中断");
        await expect(
            read(async () => {
                throw new TypeError("offline");
            })
        ).rejects.toThrow("无法连接登录服务器");
    });
});
