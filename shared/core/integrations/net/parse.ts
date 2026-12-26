import type { NetRecord } from "./type";
import { ComboStatus, SyncStatus } from "../../mai/types";

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: "\u0022", apos: "'" };

const COMBO_ICONS: Record<string, ComboStatus> = {
    fc: ComboStatus.FullCombo,
    fcp: ComboStatus.FullComboPlus,
    ap: ComboStatus.AllPerfect,
    app: ComboStatus.AllPerfectPlus,
};

const SYNC_ICONS: Record<string, SyncStatus> = {
    sync: SyncStatus.Sync,
    fs: SyncStatus.FullSync,
    fsp: SyncStatus.FullSyncPlus,
    fdx: SyncStatus.FullSyncDX,
    fdxp: SyncStatus.FullSyncDXPlus,
};

// The rank follows from the achievement, and `back` is an empty slot.
const OTHER_ICON = /^(?:back|d|c|b{1,3}|a{1,3}|s{1,3}p?)$/;

export class NetPageError extends Error {}

function decodeHtml(text: string): string {
    return text.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (whole, hex, decimal, name) => {
        if (hex) return String.fromCodePoint(Number.parseInt(hex, 16));
        if (decimal) return String.fromCodePoint(Number(decimal));
        return ENTITIES[name.toLowerCase()] ?? whole;
    });
}

/** The text of the first element with the class. Titles can be a lone space, so nothing is trimmed. */
function textOf(html: string, className: string): string | undefined {
    const match = new RegExp(`class="[^"]*\\b${className}\\b[^"]*"[^>]*>([^<]*)<`).exec(html);
    return match ? decodeHtml(match[1]!) : undefined;
}

function toNumber(text: string): number {
    return Number(text.replace(/,/g, ""));
}

export function parseNetPlayer(html: string): { name: string; rating: number } {
    const name = textOf(html, "name_block")?.trim();
    const rating = Number(textOf(html, "rating_block")?.trim() || Number.NaN);
    if (!name || !Number.isInteger(rating)) {
        throw new NetPageError("没有读到玩家信息，请先登录 NET");
    }
    return { name, rating };
}

/** The last option of the version list is the version the server is on. */
export function parseNetGameVersion(html: string): string {
    const select = /<select[^>]*name="version"[\s\S]*?<\/select>/.exec(html)?.[0] ?? "";
    const version = [...select.matchAll(/<option[^>]*>([^<]*)/g)].at(-1)?.[1]?.trim();
    if (!version) throw new NetPageError("没有读到游戏版本");
    return decodeHtml(version);
}

function parseRecord(html: string, genre: string, difficulty: number): NetRecord | null {
    const title = textOf(html, "music_name_block");
    const level = textOf(html, "music_lv_block")?.trim();
    const kind = /\/music_(dx|standard)\.png/.exec(html)?.[1];
    if (title === undefined || !level || !kind) throw new NetPageError("成绩页格式无法识别");

    const achievements = /class="music_score_block[^>]*>\s*([\d.]+)%/.exec(html)?.[1];
    if (achievements === undefined) return null;
    const dxScore = />\s*([\d,]+)\s*\/\s*([\d,]+)\s*</.exec(html);
    if (!dxScore) throw new NetPageError(`没有读到《${title}》的 DX 分数`);

    let fc = ComboStatus.None;
    let fs = SyncStatus.None;
    for (const [, icon] of html.matchAll(/\/music_icon_(\w+)\.png/g)) {
        if (COMBO_ICONS[icon!]) fc = COMBO_ICONS[icon!]!;
        else if (SYNC_ICONS[icon!]) fs = SYNC_ICONS[icon!]!;
        else if (!OTHER_ICON.test(icon!)) throw new NetPageError(`无法识别成绩图标 ${icon}`);
    }

    return {
        title,
        genre,
        type: kind === "dx" ? "DX" : "SD",
        difficulty,
        level,
        achievements: Number(achievements),
        dxScore: toNumber(dxScore[1]!),
        dxScoreMax: toNumber(dxScore[2]!),
        fc,
        fs,
    };
}

/** Played charts on the page that lists every song at one difficulty. */
export function parseNetRecords(html: string, difficulty: number): NetRecord[] {
    // Each piece starts at a genre heading or at a song and runs up to the next one.
    const pieces = html.split(/(?=<div class="screw_block\b)|(?=<div class="w_450 m_15\b)/);
    const records: NetRecord[] = [];
    let genre = "";
    let songs = 0;
    for (const piece of pieces) {
        const heading = textOf(piece, "screw_block");
        if (heading !== undefined) {
            genre = heading.trim();
        } else if (piece.includes("music_name_block")) {
            songs += 1;
            const record = parseRecord(piece, genre, difficulty);
            if (record) records.push(record);
        }
    }
    if (!songs) throw new NetPageError("成绩页是空的，请重新登录 NET 后再试");
    return records;
}
