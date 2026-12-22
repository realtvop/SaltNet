import type { SaltMetaMusicMetadataNextCompacted } from "./saltmeta";
import { describe, expect, it } from "vitest";
import { buildSaltMetaMusicList, getServerVersions } from "./fetch";

type Regions = [string, string, number, number | ["raw", string | number]][];

const VERSIONS = ["PRiSM PLUS", "CiRCLE", "CiRCLE PLUS", "MAGiCAL"];

function song(id: number, regions: Regions, typeIndex = 1) {
    return [id, `Song ${id}`, "A", 150, 4, false, [[typeIndex, 3, regions, "-", [1, 1, 1, 1, 1]]]];
}

const compacted = {
    version: 1,
    versions: VERSIONS.map(version => [version, version[0], "2026-01-01", null]),
    musics: [
        song(1, [
            ["jp", "12+", 12.7, 0],
            ["intl", "12", 12.4, 1],
            ["cn", "12", 12.5, ["raw", 2026]],
        ]),
        song(2, [
            ["jp", "13", 13.0, 2],
            ["intl", "13", 13.0, 2],
            ["cn", "13", 13.0, ["raw", 2027]],
        ]),
        song(3, [["jp", "14", 14.0, 3]]),
        song(4, [["cn", "10", 10.0, ["raw", 2025]]]),
        song(5, [["cn", "10", 10.0, 0]]),
        // A banquet chart must not decide which version a server is on.
        song(6, [["intl", "13?", 13.0, 3]], 2),
    ],
} as unknown as SaltMetaMusicMetadataNextCompacted;

function newSongs(server: "cn" | "intl" | "jp") {
    return Object.values(buildSaltMetaMusicList(compacted, { server }).music.musicList)
        .filter(music => music.info.isNew)
        .map(music => music.info.title);
}

describe("music lists by server", () => {
    it("uses each server's own version name, level, constant and songs", () => {
        const intl = buildSaltMetaMusicList(compacted, { server: "intl" });
        expect(intl.music.musicList[10001]!.info.from).toBe("CiRCLE");
        expect(intl.music.musicList[10001]!.charts[0]!.info).toMatchObject({
            level: "12",
            constant: 12.4,
        });
        expect(intl.music.musicList[10003]).toBeUndefined();

        const cn = buildSaltMetaMusicList(compacted);
        expect(cn.music.musicList[10001]!.info.from).toBe("舞萌DX 2026");
    });

    it("counts the newest two versions of the server as new", () => {
        expect(newSongs("jp")).toEqual(["Song 2", "Song 3"]);
        expect(newSongs("intl")).toEqual(["Song 1", "Song 2"]);
        expect(newSongs("cn")).toEqual(["Song 1", "Song 2"]);
    });

    it("tells the version each server is on", () => {
        expect(getServerVersions(compacted)).toEqual({
            cn: "舞萌DX 2027",
            intl: "CiRCLE PLUS",
            jp: "MAGiCAL",
        });
    });

    it("keeps what the other servers say only when asked to", () => {
        const plain = buildSaltMetaMusicList(compacted).music.musicList[10001]!;
        expect(plain.charts[0]!.info).not.toHaveProperty("servers");

        const withServers = buildSaltMetaMusicList(compacted, { withServers: true }).music;
        expect(withServers.musicList[10001]!.charts[0]!.info.servers).toEqual({
            cn: { version: "舞萌DX 2026", level: "12", constant: 12.5 },
            intl: { version: "CiRCLE", level: "12", constant: 12.4 },
            jp: { version: "PRiSM PLUS", level: "12+", constant: 12.7 },
        });
    });
});
