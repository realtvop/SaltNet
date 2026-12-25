import type { ComboStatus, SyncStatus } from "../../mai/types";
import type { GameServer } from "../../music/type";

/** The servers with an official maimai DX NET website that can be read. */
export type NetServer = Exclude<GameServer, "cn">;

export const NET_ORIGINS: Record<NetServer, string> = {
    intl: "https://maimaidx-eng.com",
    jp: "https://maimaidx.jp",
};

export interface NetRecord {
    title: string;
    /** The heading the song is listed under, in the language of the page; null when not known. */
    genre: string | null;
    type: "SD" | "DX";
    /** 0 to 4, BASIC to Re:MASTER. */
    difficulty: number;
    level: string;
    achievements: number;
    dxScore: number;
    dxScoreMax: number;
    fc: ComboStatus;
    fs: SyncStatus;
}

/** What the website says, untouched: matching and rating belong to the app that receives it. */
export interface NetSyncPayload {
    schema: 1;
    server: NetServer;
    collectedAt: number;
    /** The newest version the website lists, such as `CiRCLE PLUS`. */
    gameVersion: string;
    player: { name: string; rating: number };
    /** Played charts only. */
    records: NetRecord[];
}

/** The part of a payload that becomes the scores of a user. */
export type NetScores = Pick<NetSyncPayload, "collectedAt" | "player" | "records">;
