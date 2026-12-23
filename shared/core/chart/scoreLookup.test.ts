import { describe, expect, it } from "vitest";
import type { DivingFishFullRecord } from "../integrations/diving-fish/type";
import type { Chart } from "../music/type";
import { getCatalogMusicId, getGameMusicId } from "../music/saltmeta";
import { convertDetailed } from "../user/type";
import { createDetailedScoreLookup } from "./scoreLookup";

function record(songId: number, levelIndex: number): DivingFishFullRecord {
    return {
        song_id: songId,
        type: "DX",
        level_index: levelIndex,
        level: "14+?",
        ds: 14.7,
        achievements: songId / 10000,
    } as DivingFishFullRecord;
}

function banquetChart(gameId: number): Chart {
    const id = getCatalogMusicId(gameId, "DX");
    const music = { id, charts: [] as Chart[] };
    const chart = {
        id: id * 100 + 10,
        info: { grade: 10, level: "14+?", constant: 0 },
        music,
    } as unknown as Chart;
    music.charts.push(chart);
    return chart;
}

describe("banquet scores", () => {
    // The game's own ids are 10000 apart, the same as the offset the catalog adds.
    const gameIds = [100227, 110227, 120227, 100018];

    // The game reports level 10; LXNS and Diving Fish number the only chart 0.
    it.each([0, 10])("finds each song's own record (level_index %i)", levelIndex => {
        const lookup = createDetailedScoreLookup(
            convertDetailed(gameIds.map(id => record(id, levelIndex)))
        );
        for (const id of gameIds) {
            expect(lookup?.findScoreForChart(banquetChart(id))?.song_id).toBe(id);
        }
    });

    it("does not borrow the record of the song 10000 above", () => {
        const lookup = createDetailedScoreLookup(convertDetailed([record(110227, 0)]));
        expect(lookup?.findScoreForChart(banquetChart(100227))).toBeUndefined();
    });
});

describe("music ids", () => {
    it.each([
        [146, "SD", 146],
        [1590, "DX", 11590],
        [11590, "DX", 11590],
        [100018, "DX", 110018],
        [100018, "utage", 110018],
    ])("maps game id %i (%s) to catalog id %i", (gameId, type, catalogId) => {
        expect(getCatalogMusicId(gameId, type)).toBe(catalogId);
    });

    it("maps catalog ids back", () => {
        expect([146, 11590, 110018].map(getGameMusicId)).toEqual([146, 11590, 100018]);
    });
});
