import type { NetServer, NetSyncPayload } from "./type";
import { parseNetGameVersion, parseNetPlayer, parseNetRecords } from "./parse";

const HOME_PAGE = "home/";
const VERSION_PAGE = "record/musicVersion/";
const SCORE_PAGES = [0, 1, 2, 3, 4].map(
    difficulty => `record/musicGenre/search/?genre=99&diff=${difficulty}`
);

/** Every page a reading takes, in order. */
export const NET_PAGES: readonly string[] = [HOME_PAGE, VERSION_PAGE, ...SCORE_PAGES];

export interface NetCollectOptions {
    server: NetServer;
    /** Gets a page below `/maimai-mobile/` with the session of the player. */
    fetchPage: (path: string) => Promise<string>;
    onProgress?: (done: number, total: number) => void;
    /** Runs between two pages. */
    pause?: () => Promise<void>;
    now?: () => number;
}

/**
 * Reads a player's scores. Any page that fails fails the whole run: an import replaces the scores
 * of the user, so a missing page would delete them. The website changes the session cookie with
 * every page, so pages are read one at a time.
 */
export async function collectNetScores(options: NetCollectOptions): Promise<NetSyncPayload> {
    const total = NET_PAGES.length;
    let done = 0;
    async function read<T>(path: string, parse: (html: string) => T): Promise<T> {
        if (done) await options.pause?.();
        const result = parse(await options.fetchPage(path));
        done += 1;
        options.onProgress?.(done, total);
        return result;
    }

    const player = await read(HOME_PAGE, parseNetPlayer);
    const gameVersion = await read(VERSION_PAGE, parseNetGameVersion);
    const records: NetSyncPayload["records"] = [];
    for (const [difficulty, path] of SCORE_PAGES.entries()) {
        records.push(...(await read(path, html => parseNetRecords(html, difficulty))));
    }
    return {
        schema: 1,
        server: options.server,
        collectedAt: (options.now ?? Date.now)(),
        gameVersion,
        player,
        records,
    };
}
