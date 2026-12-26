import type { DetailedData, User } from "@core/user/type";
import type { RuntimePaths } from "../../src/runtime/paths";
import type { RecordedRequest, Route } from "../mockHttp";
import { Buffer } from "node:buffer";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { isUtageGrade } from "@core/chart/difficulty";
import { ComboStatus, SyncStatus } from "@core/mai/types";
import { getGameMusicId } from "@core/music/saltmeta";
import { decodeUserDataBackup } from "@core/user/backup";
import { describe, expect, it } from "vitest";
import { chartKeyOf } from "../../src/catalog/songs";
import { createRegistry } from "../../src/commands";
import { readCredentials, stageCredentials } from "../../src/runtime/credentials";
import { acquireLock } from "../../src/store/locks";
import { openStore } from "../../src/store/store";
import { readRuns } from "../../src/sync/journal";
import { readScoreEvents, readUsers } from "../../src/users/repository";
import { splitCommandLine } from "../../src/util/shell";
import { commandIn, LXNS_URL, NOW, routes } from "../commandRun";
import { expectConforms } from "../dataSchema";
import { jsonResponse, redirectResponse, textResponse } from "../mockHttp";
import { parsePrintedCommand } from "../printedCommand";
import {
    allFixtureRecords,
    b50User,
    ratingOf,
    recordOf,
    scoreEvent,
    seedScoreUsers,
    user,
} from "../scoreUsers";
import { useTempHome } from "../tempHome";

const makeHome = useTempHome();
const registry = createRegistry();
const syncSchema = registry.find("sync")!.spec.dataSchema!;

const FAKE_DF_TOKEN = "FAKE-DF-TOKEN-0001";
const FAKE_LXNS_TOKEN = makeFakeJwt(1001, "Fake LXNS Player", NOW.getTime() / 1000 + 3600);
const DF_RECORDS_URL = "https://www.diving-fish.com/api/maimaidxprober/player/records";
const DF_QUERY_URL = "https://www.diving-fish.com/api/maimaidxprober/query/player";
const LXNS_PLAYER_URL = `${LXNS_URL}/api/v0/user/maimai/player`;
const LXNS_SCORES_URL = `${LXNS_URL}/api/v0/user/maimai/player/scores`;
const LXNS_TOKEN_URL = `${LXNS_URL}/api/v0/oauth/token`;
const SALTNET_API_URL = "https://api.test";
const SALTNET_DF_URL = `${SALTNET_API_URL}/updateUserFromDF`;
const SALTNET_QR_URL = `${SALTNET_API_URL}/getQRInfo`;
const SALTNET_UPDATE_URL = `${SALTNET_API_URL}/updateUser`;
const FAKE_QR = `SGWCMAID${"0".repeat(56)}FAKE0001`;

function makeFakeJwt(id: number, name: string, expSeconds: number): string {
    const header = Buffer.from(JSON.stringify({ alg: "none", typ: "JWT" })).toString("base64url");
    const payload = Buffer.from(JSON.stringify({ id, name, exp: expSeconds })).toString(
        "base64url"
    );
    return `${header}.${payload}.FAKE_SIG`;
}

function seedCredentials(
    paths: RuntimePaths,
    users: Record<
        string,
        {
            divingFishImportToken?: string | null;
            lxnsAuthorization?: {
                accessToken: string;
                tokenType: string;
                expiresAt?: number | null;
                refreshToken?: string;
                scope?: string;
            } | null;
            lxnsAccountId?: number | null;
            lxnsIssuedAt?: number | null;
        }
    >
): void {
    const staged = stageCredentials(paths, { version: 1, users });
    staged.commit();
}

function sampleUser(uid: string, name: string): User {
    const u = user(uid, name, {
        rating: 14000,
        updateTime: 1_000_000,
    });
    u.divingFish = { name: "df-player", importToken: null };
    u.lxns = { id: 1001, name: "lxns-player", auth: null };
    return u;
}

function readAllFiles(dir: string): { content: string; path: string }[] {
    const results: { content: string; path: string }[] = [];
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const fullPath = join(dir, entry.name);
        if (entry.isDirectory()) {
            results.push(...readAllFiles(fullPath));
        } else if (entry.isFile()) {
            results.push({ content: readFileSync(fullPath).toString("utf8"), path: fullPath });
        }
    }
    return results;
}

describe("saltnet sync", () => {
    it.each([
        ["sync", ["--source", "df-token"]],
        ["user", ["bind", "0", "df-token", "-"]],
    ] as const)("refuses a cross-origin Diving Fish records redirect in %s", async (cmd, args) => {
        const paths = makeHome();
        const player = sampleUser("fake-redirect-df", "Fake DF Player");
        await seedScoreUsers(paths, [player]);
        const oldToken = "FAKE-EXISTING-IMPORT-TOKEN";
        seedCredentials(paths, { [player.uid!]: { divingFishImportToken: oldToken } });
        const target = "https://redirect-target.test/records";
        const result = await commandIn(paths, cmd, [...args], {
            stdin: FAKE_DF_TOKEN,
            network: {
                [DF_RECORDS_URL]: redirectResponse(target, 302),
                [target]: jsonResponse({ records: [], nickname: "Fake Response", rating: 0 }),
            },
        });
        expect(result.requests.map(request => request.url)).toEqual([DF_RECORDS_URL]);
        expect(result.json.error).toMatchObject({ code: "UPSTREAM_ERROR", retryable: false });
        expect(result.json.error.message).toContain("302");
        expect(readCredentials(paths).users[player.uid!].divingFishImportToken).toBe(oldToken);
        const store = openStore(paths);
        try {
            expect(readUsers(store)[0].data).toEqual(player.data);
            expect(readScoreEvents(store)).toEqual([]);
        } finally {
            store.close();
        }
    });

    it.each([
        { endpoint: LXNS_TOKEN_URL, status: 307 },
        { endpoint: LXNS_PLAYER_URL, status: 302 },
    ])(
        "rejects LXNS HTTP $status at $endpoint without following it",
        async ({ endpoint, status }) => {
            const paths = makeHome();
            const player = sampleUser("fake-redirect-lxns", "Fake LXNS Player");
            await seedScoreUsers(paths, [player]);
            const credentials = {
                lxnsAccountId: 1001,
                lxnsAuthorization: {
                    accessToken: FAKE_LXNS_TOKEN,
                    tokenType: "Bearer",
                    expiresAt: NOW.getTime() + (status === 307 ? -1 : 3_600_000),
                    refreshToken: "FAKE-LXNS-REDIRECT-REFRESH",
                },
            };
            seedCredentials(paths, { [player.uid!]: credentials });
            const before = readFileSync(paths.credentials);
            const target = "https://redirect-target.test/lxns";
            const result = await commandIn(paths, "sync", ["--source", "lxns"], {
                network: {
                    [endpoint]: redirectResponse(target, status),
                    [target]: jsonResponse({ success: true, data: { name: "Fake Redirect" } }),
                },
            });
            expect(result.requests.map(request => request.url)).toEqual([endpoint]);
            expect(result.json.error).toMatchObject({ code: "UPSTREAM_ERROR", retryable: false });
            expect(result.json.error.message).toContain(String(status));
            expect(readFileSync(paths.credentials)).toEqual(before);
            const store = openStore(paths);
            try {
                expect(readUsers(store)[0].data).toEqual(player.data);
                expect(readScoreEvents(store)).toEqual([]);
            } finally {
                store.close();
            }
        }
    );

    it.each([
        ["another account", makeFakeJwt(1002, "Wrong Fake Player", NOW.getTime() / 1000 + 3600)],
        ["an undecodable token", "FAKE-NOT-A-JWT"],
    ])("requires reauthorization for a stored LXNS token for %s", async (_label, accessToken) => {
        const paths = makeHome();
        const player = sampleUser("fake-lxns-identity", "Fake LXNS Player");
        await seedScoreUsers(paths, [player]);
        seedCredentials(paths, {
            [player.uid!]: {
                divingFishImportToken: FAKE_DF_TOKEN,
                lxnsAccountId: 1001,
                lxnsAuthorization: {
                    accessToken,
                    tokenType: "Bearer",
                    expiresAt: NOW.getTime() + 3_600_000,
                },
            },
        });
        const result = await commandIn(paths, "sync", ["--source", "lxns"], {
            network: {
                [LXNS_PLAYER_URL]: jsonResponse({
                    success: true,
                    data: { name: "Fake", rating: 0 },
                }),
                [LXNS_SCORES_URL]: jsonResponse({ success: true, data: [] }),
            },
        });
        expect(result.requests).toEqual([]);
        expect(result.json.error).toMatchObject({
            code: "LXNS_REAUTH_REQUIRED",
            fix: expect.stringContaining("saltnet user bind 0 lxns"),
        });
        expect(readCredentials(paths).users[player.uid!]).toEqual({
            divingFishImportToken: FAKE_DF_TOKEN,
        });
    });

    it("reports a definite Diving Fish rejection after a transient backend failure", async () => {
        const paths = makeHome();
        const player = sampleUser("fake-rejected-name", "Fake DF Player");
        await seedScoreUsers(paths, [player]);
        const result = await commandIn(paths, "sync", ["--source", "df-name"], {
            network: {
                [SALTNET_DF_URL]: textResponse("Busy", 503),
                [DF_QUERY_URL]: textResponse("Private scores", 403),
            },
            env: { SALTNET_API_URL, SALTNET_API_FALLBACK_URL: SALTNET_API_URL },
        });
        expect(result.json.error).toMatchObject({
            code: "NOT_BOUND",
            message: expect.stringContaining("403"),
            fix: expect.stringContaining("saltnet user bind 0 df-name"),
        });
        const store = openStore(paths);
        try {
            expect(readRuns(store).items).toMatchObject([
                {
                    outcome: "failed",
                    errorCode: "NOT_BOUND",
                    errorMessage: result.json.error.message,
                },
            ]);
        } finally {
            store.close();
        }
    });

    it("reports the scores written by public B50 even when detailed scores are preserved", async () => {
        const paths = makeHome();
        const { charts } = allFixtureRecords();
        const ordinary = charts.filter(chart => !isUtageGrade(chart.info.grade));
        const [newChart, existingChart] = ordinary;
        const existingKey = chartKeyOf(existingChart);
        const newKey = chartKeyOf(newChart);
        const previous = { ...recordOf(existingChart), achievements: 98, ra: 150 };
        const improved = { ...previous, achievements: 99, ra: 180 };
        const added = { ...recordOf(newChart), achievements: 95, ra: 20 };
        const player = sampleUser("fake-public-changes", "Fake DF Player");
        player.data.detailed = { [existingKey]: previous };
        await seedScoreUsers(paths, [player]);
        const result = await commandIn(paths, "sync", ["--source", "df-name"], {
            env: { SALTNET_API_URL, SALTNET_API_FALLBACK_URL: SALTNET_API_URL },
            network: {
                [SALTNET_DF_URL]: textResponse("Busy", 503),
                [DF_QUERY_URL]: jsonResponse({
                    charts: { sd: [added, improved], dx: [] },
                    nickname: "Fake DF Player",
                    rating: 200,
                }),
            },
        });
        expect(result.json.data.mode).toBe("public-b50");
        expect(result.json.data.changes).toMatchObject([
            {
                chartKey: existingKey,
                before: { achievements: 98, rating: 150 },
                score: { achievements: 99, rating: 180 },
            },
            { chartKey: newKey, before: null, score: { achievements: 95, rating: 20 } },
        ]);
        const store = openStore(paths);
        try {
            expect(readUsers(store)[0].data.detailed).toEqual(player.data.detailed);
        } finally {
            store.close();
        }
    });

    it("stores the first valid score event when the old score cannot be a baseline", async () => {
        const paths = makeHome();
        const chart = allFixtureRecords().charts.find(chart => !isUtageGrade(chart.info.grade))!;
        const key = chartKeyOf(chart);
        const incoming = { ...recordOf(chart), achievements: 99 };
        const player = sampleUser("fake-bad-baseline", "Fake DF Player");
        Object.assign(player.data, { detailed: { [key]: { ...incoming, dxScore: null } } });
        await seedScoreUsers(paths, [player]);
        seedCredentials(paths, { [player.uid!]: { divingFishImportToken: FAKE_DF_TOKEN } });
        const result = await commandIn(paths, "sync", ["--source", "df-token"], {
            network: {
                [DF_RECORDS_URL]: jsonResponse({
                    records: [incoming],
                    nickname: "Fake DF Player",
                    rating: 15000,
                }),
            },
        });
        expect(result.code).toBe(0);
        const first = {
            kind: "initial",
            changes: expect.arrayContaining([
                { field: "achievements", before: null, after: 99 },
                { field: "dxScore", before: null, after: incoming.dxScore },
            ]),
        };
        const chartResult = await commandIn(paths, "chart", [
            key,
            "--with",
            "history",
            "--offline",
        ]);
        expect(chartResult.json.data.score.dxScore).toBe(incoming.dxScore);
        expect(chartResult.json.data.history).toMatchObject([first]);
        const history = await commandIn(paths, "history", [key, "--offline"]);
        expect(history.json.data.items).toMatchObject([first]);
        const file = join(paths.home, "history-backup.json");
        const exported = await commandIn(paths, "export", [file]);
        expect(exported.code).toBe(0);
        const backup = decodeUserDataBackup(JSON.parse(readFileSync(file, "utf8")));
        expect(backup.events).toMatchObject([
            { kind: "initial", changedMask: 0, sequence: 0, state: { dxScore: incoming.dxScore } },
        ]);
    });

    it("counts only non-regressing score improvements and preserves all history", async () => {
        const paths = makeHome();
        const ordinary = allFixtureRecords().charts.filter(
            chart => !isUtageGrade(chart.info.grade)
        );
        const previous = ordinary.slice(0, 4).map((chart, index) => ({
            ...recordOf(chart, index),
            achievements: 98,
        }));
        const [improved, played, decreased, mixed] = previous;
        const records = [
            { ...improved, fc: ComboStatus.AllPerfect, fs: SyncStatus.FullSyncPlus },
            { ...played, play_count: 10 },
            { ...decreased, achievements: 97 },
            { ...mixed, achievements: 99, dxScore: mixed.dxScore - 1 },
        ];
        const player = sampleUser("fake-improvement-counts", "Fake DF Player");
        player.data.detailed = Object.fromEntries(
            previous.map((record, index) => [chartKeyOf(ordinary[index]), record])
        );
        await seedScoreUsers(paths, [player]);
        seedCredentials(paths, { [player.uid!]: { divingFishImportToken: FAKE_DF_TOKEN } });
        const result = await commandIn(paths, "sync", ["--source", "df-token"], {
            network: { [DF_RECORDS_URL]: jsonResponse({ records, nickname: "Fake", rating: 0 }) },
        });
        expect(result.code).toBe(0);
        expect(result.json.data.counts).toEqual({ charts: 4, added: 0, improved: 1 });
        const store = openStore(paths);
        try {
            expect(readRuns(store).items).toMatchObject([
                { outcome: "ok", summary: { improved: 1 } },
            ]);
            expect(readScoreEvents(store).filter(event => event.kind === "change")).toHaveLength(4);
        } finally {
            store.close();
        }
    });

    it("rejects --offline as USAGE without network requests", async () => {
        const paths = makeHome();
        const result = await commandIn(paths, "sync", ["--offline"]);
        expect(result.code).toBe(2);
        expect(result.json.error.code).toBe("USAGE");
        expect(result.requests).toHaveLength(0);
    });

    it("fails with NOT_BOUND when user has no bound credentials or names", async () => {
        const paths = makeHome();
        const u = user("user-unbound", "Unbound Player");
        await seedScoreUsers(paths, [u]);
        const result = await commandIn(paths, "sync", []);
        expect(result.code).toBe(4);
        expect(result.json.error.code).toBe("NOT_BOUND");
        expect(parsePrintedCommand(result.json.error.fix)).toMatchObject({
            command: "user bind",
            positionals: { user: "0", source: "ingame" },
            options: { qr: "-" },
        });
    });

    it("syncs from lxns successfully, updating user, events, and sync_runs", async () => {
        const paths = makeHome();
        const u1 = sampleUser("user-lxns", "LXNS Player");
        const u2 = sampleUser("user-other", "Other Player");
        const { charts } = allFixtureRecords();
        const targetChart = charts.find(c => c.music.id < 100_000 && c.info.grade < 5)!;
        const oldRecord = recordOf(targetChart, 0);
        oldRecord.achievements = 98.0;
        oldRecord.dxScore = 500;
        u1.data = {
            ...u1.data,
            detailed: { [`${targetChart.music.id}-${targetChart.info.grade}`]: oldRecord },
        };
        // LXNS answers 15234, but the rating is worked out from the scores.
        const rating = ratingOf({
            ...oldRecord,
            achievements: 100.5,
            fc: ComboStatus.FullCombo,
        });
        await seedScoreUsers(paths, [u1, u2]);

        seedCredentials(paths, {
            "user-lxns": {
                lxnsAccountId: 1001,
                lxnsAuthorization: {
                    accessToken: FAKE_LXNS_TOKEN,
                    tokenType: "Bearer",
                    expiresAt: NOW.getTime() + 3_600_000,
                },
            },
        });

        const network: Record<string, Route> = {
            ...routes(),
            [LXNS_PLAYER_URL]: jsonResponse({
                success: true,
                code: 200,
                data: { name: "LXNS New Name", rating: 15234, friend_code: 9999 },
            }),
            [LXNS_SCORES_URL]: jsonResponse({
                success: true,
                code: 200,
                data: [
                    {
                        id:
                            targetChart.music.id < 100_000
                                ? targetChart.music.id % 10_000
                                : targetChart.music.id,
                        song_name: targetChart.music.info.title,
                        level: targetChart.info.level,
                        level_index: targetChart.info.grade,
                        achievements: 100.5,
                        fc: "fc",
                        fs: "sync",
                        dx_score: 1200,
                        dx_rating: 300,
                        dx_star: 3,
                        rate: "sss",
                        type: targetChart.music.info.type === "SD" ? "standard" : "dx",
                        upload_time: "2026-11-12T00:00:00Z",
                    },
                ],
            }),
        };

        const result = await commandIn(paths, "sync", ["--source", "lxns"], { network });
        expect(result.code).toBe(0);
        expect(result.json.ok).toBe(true);
        expect(result.json.data.source).toBe("lxns");
        expect(result.json.data.mode).toBe("full");
        expect(result.json.data.rating.after).toBe(rating);
        // The newer record has higher achievements and DX score, but FS dropped to SYNC.
        expect(result.json.data.counts).toEqual({ charts: 1, added: 0, improved: 0 });
        expect(result.json.data.changes).toHaveLength(1);
        expect(result.json.data.changes[0].before).not.toBeNull();
        expect(result.json.data.changes[0].score.achievements).toBe(100.5);

        // Verify Schema
        expectConforms(syncSchema, result.json.data);

        // Verify stored user state
        const store = openStore(paths);
        try {
            const users = readUsers(store);
            const savedU1 = users.find(u => u.uid === "user-lxns")!;
            const savedU2 = users.find(u => u.uid === "user-other")!;

            expect(savedU1.divingFish?.importToken).toBeNull();
            expect(savedU1.lxns?.auth).toBeNull();
            expect(savedU1.data?.rating).toBe(rating);
            expect(savedU1.data?.name).toBe("LXNS New Name");

            // Untouched second user
            expect(savedU2.data?.rating).toBe(14000);

            // Rating history
            expect(savedU1.data?.ratingHistory).toBeDefined();
            expect(savedU1.data?.ratingHistory!.length).toBeGreaterThan(0);

            // Score events
            const events = readScoreEvents(store);
            const userEvents = events.filter(e => e.userUid === "user-lxns");
            expect(userEvents).toHaveLength(2);
            // Baseline event before first change of chart with no prior events
            expect(userEvents[0].kind).toBe("initial");
            expect(userEvents[0].state.achievements).toBe(98.0);
            // Update event
            expect(userEvents[1].kind).toBe("change");
            expect(userEvents[1].state.achievements).toBe(100.5);

            // Lock released
            const checkLock = acquireLock(store, "sync:user-lxns", { ttlMs: 60_000 });
            expect(checkLock.acquired).toBe(true);
            if (checkLock.acquired) {
                checkLock.lock.release();
            }

            // Journal row
            const runsResult = readRuns(store, { userUid: "user-lxns" });
            expect(runsResult.total).toBe(1);
            const run = runsResult.items[0];
            expect(run.outcome).toBe("ok");
            expect(run.source).toBe("lxns");
            expect(run.summary?.mode).toBe("full");
            expect(run.summary?.ratingAfter).toBe(rating);
            expect(run.summary?.improved).toBe(0);
        } finally {
            store.close();
        }

        // Token leak check
        expect(result.stdout).not.toContain(FAKE_LXNS_TOKEN);
        expect(result.stderr).not.toContain(FAKE_LXNS_TOKEN);
    });

    it("syncs from df-token successfully", async () => {
        const paths = makeHome();
        const u = sampleUser("user-df-token", "DF Token User");
        const { charts } = allFixtureRecords();
        const chart1 = charts[0];
        const rec = recordOf(chart1, 0);
        rec.achievements = 100.2;
        await seedScoreUsers(paths, [u]);

        seedCredentials(paths, {
            "user-df-token": {
                divingFishImportToken: FAKE_DF_TOKEN,
            },
        });

        const network: Record<string, Route> = {
            ...routes(),
            [DF_RECORDS_URL]: jsonResponse({
                message: "success",
                nickname: "DF Nickname",
                rating: 15000,
                records: [rec],
                username: "DF Nickname",
                additional_rating: 0,
                plate: null,
            }),
        };

        const result = await commandIn(paths, "sync", ["--source", "df-token"], { network });
        expect(result.code).toBe(0);
        expect(result.json.ok).toBe(true);
        expect(result.json.data.source).toBe("df-token");
        expect(result.json.data.mode).toBe("full");
        expectConforms(syncSchema, result.json.data);

        // Journal and token leak
        const store = openStore(paths);
        try {
            const runsResult = readRuns(store, { userUid: "user-df-token" });
            expect(runsResult.total).toBe(1);
            expect(runsResult.items[0].outcome).toBe("ok");
        } finally {
            store.close();
        }

        expect(result.stdout).not.toContain(FAKE_DF_TOKEN);
        expect(result.stderr).not.toContain(FAKE_DF_TOKEN);
    });

    it("syncs from df-name with backend answer (mode: full)", async () => {
        const paths = makeHome();
        const u = sampleUser("user-df-name", "DF Name User");
        const { charts } = allFixtureRecords();
        const rec = recordOf(charts.find(chart => !isUtageGrade(chart.info.grade))!, 0);
        await seedScoreUsers(paths, [u]);

        const network: Record<string, Route> = {
            ...routes(),
            [SALTNET_DF_URL]: jsonResponse({
                userId: 9876,
                userName: "SaltDFPlayer",
                iconId: 1,
                rating: 15400,
                userMusicList: [],
                divingFishData: [rec],
                b50: {
                    sd: [rec],
                    dx: [],
                },
                isLogin: false,
                items: [],
                characters: [],
                info: {},
            }),
        };

        const result = await commandIn(paths, "sync", ["--source", "df-name"], {
            network,
            env: { SALTNET_API_URL },
        });

        expect(result.code).toBe(0);
        expect(result.json.data.source).toBe("df-name");
        expect(result.json.data.mode).toBe("full");
        expect(result.json.data.rating.after).toBe(ratingOf(rec));
        expectConforms(syncSchema, result.json.data);
    });

    it("syncs from df-name fallback to public B50 when backend fails (mode: public-b50, PUBLIC_B50_ONLY warning)", async () => {
        const paths = makeHome();
        const u = sampleUser("user-df-public", "DF Public User");
        const { charts } = allFixtureRecords();
        const rec = recordOf(charts[0], 0);
        u.data = {
            ...u.data,
            detailed: { [`${charts[0].music.id}-${charts[0].info.grade}`]: rec },
        };
        await seedScoreUsers(paths, [u]);

        const network: Record<string, Route> = {
            ...routes(),
            [SALTNET_DF_URL]: textResponse("Server Error", 500),
            [DF_QUERY_URL]: jsonResponse({
                additional_rating: 500,
                charts: {
                    sd: [rec],
                    dx: [],
                },
                nickname: "DF Public Name",
                plate: "",
                rating: 14888,
                user_data: null,
                user_id: 5432,
                username: "df-player",
            }),
        };

        const result = await commandIn(paths, "sync", ["--source", "df-name"], {
            network,
            env: { SALTNET_API_URL },
        });

        expect(result.code).toBe(0);
        expect(result.json.data.source).toBe("df-name");
        expect(result.json.data.mode).toBe("public-b50");
        expect(result.json.warnings.some(w => w.code === "PUBLIC_B50_ONLY")).toBe(true);

        // Detailed records from before are kept
        const store = openStore(paths);
        try {
            const saved = readUsers(store).find(u => u.uid === "user-df-public")!;
            expect(saved.data?.detailed).toBeDefined();
            expect(Object.keys(saved.data?.detailed || {})).toHaveLength(1);
        } finally {
            store.close();
        }

        expectConforms(syncSchema, result.json.data);
    });

    it("syncs from ingame with --qr - (mode: full)", async () => {
        const paths = makeHome();
        const u = sampleUser("user-ingame", "InGame Player");
        u.inGame = { id: 99001001, enabled: true, useFastUpdate: false };
        await seedScoreUsers(paths, [u]);

        const { charts } = allFixtureRecords();
        const rec = recordOf(charts.find(chart => !isUtageGrade(chart.info.grade))!, 0);

        const network: Record<string, Route> = {
            ...routes(),
            [SALTNET_QR_URL]: jsonResponse({ errorID: 0, userID: 99001001 }),
            [SALTNET_UPDATE_URL]: jsonResponse({
                userId: 99001001,
                userName: "InGame User",
                rating: 15300,
                divingFishData: [rec],
                b50: { sd: [rec], dx: [] },
            }),
        };

        const result = await commandIn(paths, "sync", ["--source", "ingame", "--qr", "-"], {
            network,
            stdin: FAKE_QR,
            env: { SALTNET_API_URL },
        });

        expect(result.code).toBe(0);
        expect(result.json.ok).toBe(true);
        expect(result.json.data.source).toBe("ingame");
        expect(result.json.data.mode).toBe("full");
        expect(result.json.data.rating.after).toBe(ratingOf(rec));
        expectConforms(syncSchema, result.json.data);
    });

    it("refuses --source ingame without --qr - when user has no bound game id", async () => {
        const paths = makeHome();
        const u = sampleUser("user-no-gameid", "No Game ID Player");
        u.inGame = { id: null, enabled: true, useFastUpdate: false };
        await seedScoreUsers(paths, [u]);

        const result = await commandIn(paths, "sync", ["--source", "ingame"], {
            env: { SALTNET_API_URL },
        });

        expect(result.code).toBe(4);
        expect(result.json.error.code).toBe("QR_REQUIRED");
        expect(result.json.error.fix).toBe("saltnet sync --source ingame --qr -");
        expect(result.requests).toHaveLength(0);
    });

    it("keeps the selected user and --no-upload in the QR_REQUIRED fix", async () => {
        const paths = makeHome();
        const player = sampleUser("-fake needs qr", "Fake QR Player");
        await seedScoreUsers(paths, [sampleUser("fake-first", "Fake First"), player]);
        seedCredentials(paths, {
            [player.uid!]: {
                lxnsAccountId: 1001,
                lxnsAuthorization: { accessToken: FAKE_LXNS_TOKEN, tokenType: "Bearer" },
            },
        });
        const env = { SALTNET_API_URL };
        const result = await commandIn(
            paths,
            "sync",
            ["--source", "ingame", "--user", "1", "--no-upload"],
            { env }
        );
        expect(result.json.error.code).toBe("QR_REQUIRED");
        const fix = result.json.error.fix!;
        expect(parsePrintedCommand(fix)).toMatchObject({
            command: "sync",
            options: { user: player.uid, source: "ingame", qr: "-", upload: false },
        });
        const plan = await commandIn(
            paths,
            "sync",
            [...splitCommandLine(fix).slice(2), "--dry-run"],
            { env }
        );
        expect(plan.json.data.plans).toMatchObject([{ mode: "full", uploads: [], error: null }]);
        expect(plan.requests).toEqual([]);
    });

    it("rejects a fresh LXNS token with another account claim in both planning and execution", async () => {
        const paths = makeHome();
        const player = sampleUser("fake-lxns-other-claim", "Fake LXNS User");
        player.inGame = { id: 99001001, enabled: true, useFastUpdate: true };
        await seedScoreUsers(paths, [player]);
        const expiresAt = NOW.getTime() + 3_600_000;
        seedCredentials(paths, {
            [player.uid!]: {
                lxnsAccountId: 1001,
                lxnsAuthorization: {
                    accessToken: makeFakeJwt(1002, "Fake Other Account", expiresAt / 1000),
                    tokenType: "Bearer",
                    expiresAt,
                    refreshToken: "FAKE-OTHER-ACCOUNT-REFRESH",
                },
            },
        });
        const before = readFileSync(paths.credentials);
        const args = ["--source", "lxns"];
        const env = { SALTNET_API_URL };
        const preview = await commandIn(paths, "sync", [...args, "--dry-run"], { env });
        expect(preview.json.data.plans).toMatchObject([
            { source: "lxns", mode: null, uploads: [], error: { code: "LXNS_REAUTH_REQUIRED" } },
        ]);
        const error = preview.json.data.plans[0].error;
        expect(parsePrintedCommand(error.fix)).toMatchObject({
            command: "user bind",
            positionals: { user: "0", source: "lxns" },
        });
        expect(error.message).toContain("ingame");
        expect(preview.requests).toEqual([]);
        expect(readFileSync(paths.credentials)).toEqual(before);

        const execution = await commandIn(paths, "sync", args, { env });
        expect(execution.json.error).toMatchObject(error);
        expect(execution.requests).toEqual([]);
        expect(readCredentials(paths).users[player.uid!]?.lxnsAuthorization).toBeUndefined();
    });

    it("syncs from ingame fast update without QR code supplemented by DF import token (mode: fast)", async () => {
        const paths = makeHome();
        const u = sampleUser("user-ingame-fast", "Fast Player");
        u.inGame = { id: 99001001, enabled: true, useFastUpdate: true };
        const { charts } = allFixtureRecords();
        const rec = recordOf(charts.find(chart => !isUtageGrade(chart.info.grade))!, 0);
        await seedScoreUsers(paths, [u]);

        seedCredentials(paths, {
            "user-ingame-fast": {
                divingFishImportToken: FAKE_DF_TOKEN,
            },
        });

        const network: Record<string, Route> = {
            ...routes(),
            [SALTNET_UPDATE_URL]: jsonResponse({
                userId: 99001001,
                userName: "Fast User",
                rating: 15350,
                divingFishData: [rec],
                b50: { sd: [rec], dx: [] },
            }),
            [DF_RECORDS_URL]: jsonResponse({
                message: "success",
                nickname: "DF Supplement",
                rating: 15350,
                records: [rec],
                username: "DF Supplement",
                additional_rating: 0,
                plate: null,
            }),
        };

        const result = await commandIn(paths, "sync", ["--source", "ingame", "--no-upload"], {
            network,
            env: { SALTNET_API_URL, SALTNET_API_FALLBACK_URL: SALTNET_API_URL },
        });

        expect(result.code).toBe(0);
        expect(result.json.ok).toBe(true);
        expect(result.json.data.source).toBe("ingame");
        expect(result.json.data.mode).toBe("fast");
        expect(result.json.data.rating.after).toBe(ratingOf(rec));
        expectConforms(syncSchema, result.json.data);
    });

    it("fails fast in-game update when backend returns 500, leaving user data untouched", async () => {
        const paths = makeHome();
        const u = sampleUser("user-ingame-err", "Err Player");
        u.inGame = { id: 99001001, enabled: true, useFastUpdate: true };
        u.data.rating = 14000;
        await seedScoreUsers(paths, [u]);

        seedCredentials(paths, {
            "user-ingame-err": {
                divingFishImportToken: FAKE_DF_TOKEN,
            },
        });

        const network: Record<string, Route> = {
            ...routes(),
            [SALTNET_UPDATE_URL]: textResponse("Internal Error", 500),
        };

        const result = await commandIn(paths, "sync", ["--source", "ingame", "--no-upload"], {
            network,
            env: { SALTNET_API_URL, SALTNET_API_FALLBACK_URL: SALTNET_API_URL },
        });

        expect(result.code).toBe(5);
        expect(result.json.error.code).toBe("UPSTREAM_ERROR");

        const store = openStore(paths);
        try {
            const saved = readUsers(store).find(row => row.uid === "user-ingame-err")!;
            expect(saved.data.rating).toBe(14000);
        } finally {
            store.close();
        }
    });

    it.each([
        { source: "ingame" as const },
        { source: "lxns" as const },
        { source: "df-token" as const },
        { source: "df-name" as const },
    ])("chooses $source when --source auto is specified", async ({ source }) => {
        const paths = makeHome();
        const u = sampleUser("user-auto", "Auto Player");
        u.inGame = { id: null, enabled: false, useFastUpdate: false };
        u.lxns = { id: null, name: null, auth: null };
        u.divingFish = { name: null, importToken: null };

        const { charts } = allFixtureRecords();
        const rec = recordOf(charts[0], 0);
        const credentials: {
            divingFishImportToken?: string;
            lxnsAccountId?: number;
            lxnsAuthorization?: {
                accessToken: string;
                tokenType: string;
                expiresAt: number;
            };
        } = {};

        if (source === "ingame") {
            u.inGame = { id: 99001001, enabled: true, useFastUpdate: true };
        } else if (source === "lxns") {
            u.lxns = { id: 1001, name: "lxns-player", auth: null };
            credentials.lxnsAccountId = 1001;
            credentials.lxnsAuthorization = {
                accessToken: FAKE_LXNS_TOKEN,
                tokenType: "Bearer",
                expiresAt: NOW.getTime() + 3_600_000,
            };
        } else if (source === "df-token") {
            credentials.divingFishImportToken = FAKE_DF_TOKEN;
        } else if (source === "df-name") {
            u.divingFish = { name: "df-player", importToken: null };
        }

        await seedScoreUsers(paths, [u]);
        if (Object.keys(credentials).length > 0) {
            seedCredentials(paths, { "user-auto": credentials });
        }

        const network: Record<string, Route> = {
            ...routes(),
            [SALTNET_UPDATE_URL]: jsonResponse({
                userId: 99001001,
                userName: "Auto Game User",
                rating: 15100,
                divingFishData: [rec],
                b50: { sd: [rec], dx: [] },
            }),
            [LXNS_PLAYER_URL]: jsonResponse({
                success: true,
                code: 200,
                data: { name: "Auto LXNS", rating: 15100, friend_code: 9999 },
            }),
            [LXNS_SCORES_URL]: jsonResponse({
                success: true,
                code: 200,
                data: [],
            }),
            [DF_RECORDS_URL]: jsonResponse({
                message: "success",
                nickname: "Auto DF Token",
                rating: 15100,
                records: [rec],
                username: "Auto DF Token",
                additional_rating: 0,
                plate: null,
            }),
            [SALTNET_DF_URL]: jsonResponse({
                userId: 9876,
                userName: "Auto DF Name",
                iconId: 1,
                rating: 15100,
                userMusicList: [],
                divingFishData: [rec],
                b50: { sd: [rec], dx: [] },
                isLogin: false,
                items: [],
                characters: [],
                info: {},
            }),
        };

        const result = await commandIn(paths, "sync", ["--source", "auto", "--no-upload"], {
            network,
            env: { SALTNET_API_URL },
        });

        expect(result.code).toBe(0);
        expect(result.json.ok).toBe(true);
        expect(result.json.data.source).toBe(source);
    });

    it("produces empty changes on first sync (no scores before)", async () => {
        const paths = makeHome();
        const u = user("user-first-sync", "First Sync Player");
        u.divingFish = { name: "df-first", importToken: null };
        await seedScoreUsers(paths, [u]);

        seedCredentials(paths, {
            "user-first-sync": {
                divingFishImportToken: FAKE_DF_TOKEN,
            },
        });

        const { charts } = allFixtureRecords();
        const rec = recordOf(charts[0], 0);

        const network: Record<string, Route> = {
            ...routes(),
            [DF_RECORDS_URL]: jsonResponse({
                message: "success",
                nickname: "First User",
                rating: 14000,
                records: [rec],
                username: "First User",
                additional_rating: 0,
                plate: null,
            }),
        };

        const result = await commandIn(paths, "sync", ["--source", "df-token"], { network });
        expect(result.code).toBe(0);
        expect(result.json.data.counts.charts).toBe(1);
        expect(result.json.data.counts.added).toBe(1);
        expect(result.json.data.changes).toHaveLength(0);
        expect(result.json.data.changesTotal).toBe(0);
        expectConforms(syncSchema, result.json.data);
    });

    it("fails with NOT_BOUND on refused DF token, records failed run and leaves user untouched", async () => {
        const paths = makeHome();
        const u = sampleUser("user-bad-token", "Bad Token Player");
        await seedScoreUsers(paths, [u]);

        seedCredentials(paths, {
            "user-bad-token": {
                divingFishImportToken: "BAD-TOKEN",
            },
        });

        const network: Record<string, Route> = {
            ...routes(),
            [DF_RECORDS_URL]: textResponse(
                JSON.stringify({ message: "Invalid import token" }),
                400
            ),
        };

        const result = await commandIn(paths, "sync", ["--source", "df-token"], { network });
        expect(result.code).toBe(4);
        expect(result.json.error.code).toBe("NOT_BOUND");
        expect(parsePrintedCommand(result.json.error.fix)).toMatchObject({
            command: "user bind",
            positionals: { user: "0", source: "df-token", value: "-" },
        });
        expect(result.json.error.message).toContain("df-name");

        const store = openStore(paths);
        try {
            const runs = readRuns(store, { userUid: "user-bad-token" });
            expect(runs.total).toBe(1);
            expect(runs.items[0].outcome).toBe("failed");
            expect(runs.items[0].errorCode).toBe("NOT_BOUND");
        } finally {
            store.close();
        }
    });

    it("fails with NOT_BOUND on refused LXNS token (401)", async () => {
        const paths = makeHome();
        const u = sampleUser("user-bad-lxns", "Bad LXNS Player");
        await seedScoreUsers(paths, [u]);

        seedCredentials(paths, {
            "user-bad-lxns": {
                lxnsAccountId: 1001,
                lxnsAuthorization: {
                    accessToken: FAKE_LXNS_TOKEN,
                    tokenType: "Bearer",
                    expiresAt: NOW.getTime() + 3_600_000,
                },
            },
        });

        const network: Record<string, Route> = {
            ...routes(),
            [LXNS_PLAYER_URL]: jsonResponse(
                { success: false, code: 401, message: "Unauthorized" },
                401
            ),
        };

        const result = await commandIn(paths, "sync", ["--source", "lxns"], { network });
        expect(result.code).toBe(4);
        expect(result.json.error.code).toBe("NOT_BOUND");
        expect(parsePrintedCommand(result.json.error.fix)).toMatchObject({
            command: "user bind",
            positionals: { user: "0", source: "lxns" },
        });

        expect(result.json.error.message).toContain("df-name");
        const store = openStore(paths);
        try {
            const saved = readUsers(store).find(u => u.uid === "user-bad-lxns")!;
            expect(saved.data?.rating).toBe(14000);
            const events = readScoreEvents(store).filter(e => e.userUid === "user-bad-lxns");
            expect(events).toHaveLength(0);
            const runs = readRuns(store, { userUid: "user-bad-lxns" });
            expect(runs.total).toBe(1);
            expect(runs.items[0].outcome).toBe("failed");
            expect(runs.items[0].errorCode).toBe("NOT_BOUND");
        } finally {
            store.close();
        }
    });

    it("retries upstream 500 error once before failing as UPSTREAM_ERROR", async () => {
        const paths = makeHome();
        const u = sampleUser("user-retry", "Retry Player");
        await seedScoreUsers(paths, [u]);

        seedCredentials(paths, {
            "user-retry": {
                divingFishImportToken: FAKE_DF_TOKEN,
            },
        });

        const network: Record<string, Route> = {
            ...routes(),
            [DF_RECORDS_URL]: textResponse("Server Crash", 500),
        };

        const result = await commandIn(paths, "sync", ["--source", "df-token", "--no-upload"], {
            network,
        });
        expect(result.code).toBe(5);
        expect(result.json.error.code).toBe("UPSTREAM_ERROR");
        expect(result.json.error.retryable).toBe(true);
        expect(parsePrintedCommand(result.json.error.fix)).toMatchObject({
            command: "sync",
            options: { source: "df-name", upload: false },
        });

        const recordsReqs = result.requests.filter(r => r.url === DF_RECORDS_URL);
        expect(recordsReqs).toHaveLength(2);

        const store = openStore(paths);
        try {
            const saved = readUsers(store).find(u => u.uid === "user-retry")!;
            expect(saved.data?.rating).toBe(14000);
            const events = readScoreEvents(store).filter(e => e.userUid === "user-retry");
            expect(events).toHaveLength(0);
            const runs = readRuns(store, { userUid: "user-retry" });
            expect(runs.total).toBe(1);
            expect(runs.items[0].outcome).toBe("failed");
            expect(runs.items[0].errorCode).toBe("UPSTREAM_ERROR");
        } finally {
            store.close();
        }
    });

    it("fails with NETWORK on connection failure, retries once and leaves user untouched", async () => {
        const paths = makeHome();
        const u = sampleUser("user-net-fail", "Net Fail Player");
        await seedScoreUsers(paths, [u]);

        seedCredentials(paths, {
            "user-net-fail": {
                divingFishImportToken: FAKE_DF_TOKEN,
            },
        });

        const network: Record<string, Route> = {
            ...routes(),
            [DF_RECORDS_URL]: () => {
                const err = new TypeError("fetch failed");
                (err as unknown as { cause: { code: string } }).cause = { code: "ECONNREFUSED" };
                throw err;
            },
        };

        const result = await commandIn(paths, "sync", ["--source", "df-token"], { network });
        expect(result.code).toBe(5);
        expect(result.json.error.code).toBe("NETWORK");
        expect(result.json.error.retryable).toBe(true);
        expect(parsePrintedCommand(result.json.error.fix)).toMatchObject({
            command: "sync",
            options: { source: "df-name" },
        });

        const recordsReqs = result.requests.filter(r => r.url === DF_RECORDS_URL);
        expect(recordsReqs).toHaveLength(2);

        const store = openStore(paths);
        try {
            const saved = readUsers(store).find(u => u.uid === "user-net-fail")!;
            expect(saved.data?.rating).toBe(14000);
            const events = readScoreEvents(store).filter(e => e.userUid === "user-net-fail");
            expect(events).toHaveLength(0);
            const runs = readRuns(store, { userUid: "user-net-fail" });
            expect(runs.total).toBe(1);
            expect(runs.items[0].outcome).toBe("failed");
            expect(runs.items[0].errorCode).toBe("NETWORK");
        } finally {
            store.close();
        }
    });

    it("prints a single config command for a Diving Fish timeout with an alternative source", async () => {
        const paths = makeHome();
        const player = sampleUser("fake-df-timeout", "Fake Timeout Player");
        await seedScoreUsers(paths, [player]);
        seedCredentials(paths, { [player.uid!]: { divingFishImportToken: FAKE_DF_TOKEN } });
        const result = await commandIn(paths, "sync", ["--source", "df-token"], {
            network: {
                [DF_RECORDS_URL]: () => {
                    throw new DOMException("Fake deadline expired", "TimeoutError");
                },
            },
        });
        expect(result.requests.map(request => request.url)).toEqual([
            DF_RECORDS_URL,
            DF_RECORDS_URL,
        ]);
        expect(result.json.error).toMatchObject({
            code: "NETWORK",
            message: expect.stringContaining("超时"),
        });
        expect(parsePrintedCommand(result.json.error.fix)).toMatchObject({
            command: "config set",
            positionals: { key: "network.timeoutMs", value: "60000" },
        });
    });

    it("fails with LXNS_REAUTH_REQUIRED on expired LXNS token without making network requests", async () => {
        const paths = makeHome();
        const u = sampleUser("user-expired-lxns", "Expired LXNS Player");
        await seedScoreUsers(paths, [u]);

        seedCredentials(paths, {
            "user-expired-lxns": {
                lxnsAccountId: 1001,
                lxnsAuthorization: {
                    accessToken: FAKE_LXNS_TOKEN,
                    tokenType: "Bearer",
                    expiresAt: NOW.getTime() - 5000, // expired relative to NOW
                },
            },
        });

        const result = await commandIn(paths, "sync", ["--source", "lxns"]);
        expect(result.code).toBe(4);
        expect(result.json.error.code).toBe("LXNS_REAUTH_REQUIRED");
        expect(result.json.error.fix).toContain("saltnet user bind");
        // No request to LXNS
        expect(result.requests.some(r => r.url.includes("lxns"))).toBe(false);

        const store = openStore(paths);
        try {
            const runs = readRuns(store, { userUid: "user-expired-lxns" });
            expect(runs.total).toBe(1);
            expect(runs.items[0].outcome).toBe("failed");
            expect(runs.items[0].errorCode).toBe("LXNS_REAUTH_REQUIRED");
        } finally {
            store.close();
        }
    });

    it("refreshes expired access token with refresh token under sync lock before making score requests", async () => {
        const paths = makeHome();
        const u = sampleUser("user-refresh-lxns", "Refresh LXNS Player");
        const { charts } = allFixtureRecords();
        const targetChart = charts.find(c => c.music.id < 100_000 && c.info.grade < 5)!;
        const oldRecord = recordOf(targetChart, 0);
        oldRecord.achievements = 98.0;
        u.data = {
            ...u.data,
            detailed: { [`${targetChart.music.id}-${targetChart.info.grade}`]: oldRecord },
        };
        await seedScoreUsers(paths, [u]);

        const oldExp = Math.floor((NOW.getTime() - 10_000) / 1000);
        const newExp = Math.floor((NOW.getTime() + 3_600_000) / 1000);
        const expiredJwt = makeFakeJwt(1001, "lxns-player", oldExp);
        const newJwt = makeFakeJwt(1001, "lxns-player", newExp);
        const OLD_REFRESH_TOKEN = "FAKE-LXNS-REFRESH-0001";
        const NEW_REFRESH_TOKEN = "FAKE-LXNS-REFRESH-0002";

        seedCredentials(paths, {
            "user-refresh-lxns": {
                lxnsAccountId: 1001,
                lxnsAuthorization: {
                    accessToken: expiredJwt,
                    refreshToken: OLD_REFRESH_TOKEN,
                    tokenType: "Bearer",
                    expiresAt: NOW.getTime() - 10_000,
                },
                lxnsIssuedAt: NOW.getTime() - 500_000,
            },
        });

        const LXNS_TOKEN_URL = `${LXNS_URL}/api/v0/oauth/token`;
        const network: Record<string, Route> = {
            ...routes(),
            [LXNS_TOKEN_URL]: jsonResponse({
                access_token: newJwt,
                refresh_token: NEW_REFRESH_TOKEN,
                token_type: "Bearer",
                expires_in: 3600,
            }),
            [LXNS_PLAYER_URL]: jsonResponse({
                success: true,
                code: 200,
                data: { name: "LXNS Player", rating: 15000, friend_code: 1234 },
            }),
            [LXNS_SCORES_URL]: jsonResponse({
                success: true,
                code: 200,
                data: [
                    {
                        id:
                            targetChart.music.id < 100_000
                                ? targetChart.music.id % 10_000
                                : targetChart.music.id,
                        song_name: targetChart.music.info.title,
                        level: targetChart.info.level,
                        level_index: targetChart.info.grade,
                        achievements: 100.5,
                        fc: "fc",
                        fs: "sync",
                        dx_score: 1200,
                        dx_rating: 300,
                        dx_star: 3,
                        rate: "sss",
                        type: targetChart.music.info.type === "SD" ? "standard" : "dx",
                        upload_time: "2026-11-12T00:00:00Z",
                    },
                ],
            }),
        };

        const result = await commandIn(paths, "sync", ["--source", "lxns"], { network });
        expect(result.code).toBe(0);
        expect(result.json.ok).toBe(true);
        expect(result.json.data.source).toBe("lxns");

        // Verify request order and count
        const tokenReqs = result.requests.filter(r => r.url === LXNS_TOKEN_URL);
        expect(tokenReqs).toHaveLength(1);
        expect((tokenReqs[0] as RecordedRequest).init?.method).toBe("POST");

        const scoreReqs = result.requests.filter(r => r.url === LXNS_SCORES_URL);
        expect(scoreReqs).toHaveLength(1);

        // Every LXNS player request goes out after the refresh, with the new access token.
        const tokenAt = result.requests.findIndex(r => r.url === LXNS_TOKEN_URL);
        const playerRequests = result.requests.filter(
            r => r.url === LXNS_PLAYER_URL || r.url === LXNS_SCORES_URL
        );
        expect(playerRequests.length).toBeGreaterThan(0);
        for (const request of playerRequests) {
            expect(result.requests.indexOf(request)).toBeGreaterThan(tokenAt);
            expect(new Headers(request.init?.headers).get("authorization")).toBe(
                `Bearer ${newJwt}`
            );
        }

        // Verify credentials on disk
        const creds = readCredentials(paths);
        const userCred = creds.users["user-refresh-lxns"];
        const lxnsAuth = userCred.lxnsAuthorization as
            | { accessToken?: string; refreshToken?: string }
            | undefined;
        expect(lxnsAuth?.accessToken).toBe(newJwt);
        expect(lxnsAuth?.refreshToken).toBe(NEW_REFRESH_TOKEN);
        expect(userCred.lxnsIssuedAt).toBe(NOW.getTime());

        // Verify no token leak
        expect(result.stdout).not.toContain(expiredJwt);
        expect(result.stdout).not.toContain(newJwt);
        expect(result.stdout).not.toContain(OLD_REFRESH_TOKEN);
        expect(result.stdout).not.toContain(NEW_REFRESH_TOKEN);
        expect(result.stderr).not.toContain(expiredJwt);
        expect(result.stderr).not.toContain(newJwt);
        expect(result.stderr).not.toContain(OLD_REFRESH_TOKEN);
        expect(result.stderr).not.toContain(NEW_REFRESH_TOKEN);
    });

    it("treats mismatched lxnsAccountId as not bound", async () => {
        const paths = makeHome();
        const u = sampleUser("user-mismatch", "Mismatch Player");
        u.lxns = { id: 1001, name: "lxns", auth: null };
        u.divingFish = { name: null };
        await seedScoreUsers(paths, [u]);

        seedCredentials(paths, {
            "user-mismatch": {
                lxnsAccountId: 9999, // different account id!
                lxnsAuthorization: {
                    accessToken: FAKE_LXNS_TOKEN,
                    tokenType: "Bearer",
                    expiresAt: NOW.getTime() + 3_600_000,
                },
            },
        });

        const result = await commandIn(paths, "sync", ["--source", "lxns"]);
        expect(result.code).toBe(4);
        expect(result.json.error.code).toBe("NOT_BOUND");
    });

    it("fails with SYNC_IN_PROGRESS when sync lock is held", async () => {
        const paths = makeHome();
        const u = sampleUser("user-locked", "Locked Player");
        await seedScoreUsers(paths, [u]);

        seedCredentials(paths, {
            "user-locked": {
                divingFishImportToken: FAKE_DF_TOKEN,
            },
        });

        const store = openStore(paths);
        const lock = acquireLock(store, "sync:user-locked", {
            ttlMs: 60_000,
        });
        expect(lock).not.toBeNull();
        store.close();

        const result = await commandIn(paths, "sync", ["--source", "df-token"]);
        expect(result.code).toBe(7);
        expect(result.json.error.code).toBe("SYNC_IN_PROGRESS");
        expect(result.requests).toHaveLength(0);

        // No journal row written when lock acquisition fails
        const storeCheck = openStore(paths);
        try {
            const runs = readRuns(storeCheck, { userUid: "user-locked" });
            expect(runs.total).toBe(0);
        } finally {
            storeCheck.close();
        }
    });

    it("fails with NOT_FOUND and records failed run when user is removed in flight", async () => {
        const paths = makeHome();
        const u = sampleUser("user-removed", "Removed Player");
        const { charts } = allFixtureRecords();
        const rec = recordOf(charts[0], 0);
        await seedScoreUsers(paths, [u]);

        seedCredentials(paths, {
            "user-removed": {
                divingFishImportToken: FAKE_DF_TOKEN,
            },
        });

        const network: Record<string, Route> = {
            ...routes(),
            [DF_RECORDS_URL]: () => {
                // Delete user from store while network request is in flight
                const s = openStore(paths);
                s.db.prepare("DELETE FROM users WHERE uid = ?").run("user-removed");
                s.close();
                return jsonResponse({
                    message: "success",
                    nickname: "Removed Nick",
                    rating: 15000,
                    records: [rec],
                    username: "Removed Nick",
                    additional_rating: 0,
                    plate: null,
                });
            },
        };

        const result = await commandIn(paths, "sync", ["--source", "df-token"], { network });
        expect(result.code).toBe(3);
        expect(result.json.error.code).toBe("NOT_FOUND");

        const store = openStore(paths);
        try {
            const runs = readRuns(store, { userUid: "user-removed" });
            expect(runs.total).toBe(1);
            expect(runs.items[0].outcome).toBe("failed");
            expect(runs.items[0].errorCode).toBe("NOT_FOUND");
        } finally {
            store.close();
        }
    });

    it("replaces the stored records as the web app does, also a record core cannot read", async () => {
        const paths = makeHome();
        const u = sampleUser("user-null-type", "Null Type Player");
        const { charts } = allFixtureRecords();
        const chart1 = charts[0];
        const chart2 = charts[1];
        const rec1 = recordOf(chart1, 0);
        // Put invalid raw record
        const invalidRec = { ...recordOf(chart2, 1), type: null as unknown as "DX" };
        u.data = {
            ...u.data,
            detailed: {
                [`${chart1.music.id}-${chart1.info.grade}`]: rec1,
                [`${chart2.music.id}-${chart2.info.grade}`]: invalidRec,
            },
        };
        await seedScoreUsers(paths, [u]);

        seedCredentials(paths, {
            "user-null-type": {
                divingFishImportToken: FAKE_DF_TOKEN,
            },
        });

        const network: Record<string, Route> = {
            ...routes(),
            [DF_RECORDS_URL]: jsonResponse({
                message: "success",
                nickname: "Null Type Nickname",
                rating: 14500,
                records: [rec1],
                username: "Null Type Nickname",
                additional_rating: 0,
                plate: null,
            }),
        };

        const result = await commandIn(paths, "sync", ["--source", "df-token"], { network });
        expect(result.code).toBe(0);
        expect(result.json.ok).toBe(true);

        const store = openStore(paths);
        try {
            const saved = readUsers(store).find(u => u.uid === "user-null-type")!;
            // The record core cannot read did not stop the sync, and the update replaced it with
            // the rest of the stored records, as the web app replaces them.
            expect(Object.keys(saved.data?.detailed ?? {})).toEqual([
                `${chart1.music.id}-${chart1.info.grade}`,
            ]);
        } finally {
            store.close();
        }
    });

    it("ensures no token appears in outputs, logs, sync_runs, or database/disk files except credentials.json after successful and failed sync", async () => {
        const paths = makeHome();
        const SECRET_TOKEN = "SECRET-SUPER-TOKEN-999999";
        const u = sampleUser("user-secret", "Secret Player");
        await seedScoreUsers(paths, [u]);

        seedCredentials(paths, {
            "user-secret": {
                divingFishImportToken: SECRET_TOKEN,
            },
        });

        const { charts } = allFixtureRecords();
        const rec = recordOf(charts[0], 0);

        const network: Record<string, Route> = {
            ...routes(),
            [DF_RECORDS_URL]: jsonResponse({
                message: "success",
                nickname: "Secret User",
                rating: 15000,
                records: [rec],
                username: "Secret User",
                additional_rating: 0,
                plate: null,
            }),
        };

        // 1. Successful sync with --verbose
        const successRes = await commandIn(paths, "sync", ["--source", "df-token", "--verbose"], {
            network,
        });
        expect(successRes.code).toBe(0);
        expect(successRes.stdout).not.toContain(SECRET_TOKEN);
        expect(successRes.stderr).not.toContain(SECRET_TOKEN);

        // 2. Failed sync with --verbose
        const failNetwork: Record<string, Route> = {
            ...routes(),
            [DF_RECORDS_URL]: textResponse("Server Down", 500),
        };
        const failRes = await commandIn(paths, "sync", ["--source", "df-token", "--verbose"], {
            network: failNetwork,
        });
        expect(failRes.code).toBe(5);
        expect(failRes.stdout).not.toContain(SECRET_TOKEN);
        expect(failRes.stderr).not.toContain(SECRET_TOKEN);

        // 3. Inspect sync_runs
        const store = openStore(paths);
        try {
            const runs = readRuns(store, { userUid: "user-secret" });
            expect(JSON.stringify(runs)).not.toContain(SECRET_TOKEN);
        } finally {
            store.close();
        }

        // 4. Inspect all files on disk in data directory except credentials.json
        const allFiles = readAllFiles(paths.home);
        expect(allFiles.length).toBeGreaterThan(0);
        for (const file of allFiles) {
            if (file.path.endsWith("credentials.json")) continue;
            expect(file.content).not.toContain(SECRET_TOKEN);
        }
    });

    it("places a utage change through the stored record links, not by the record key", async () => {
        const paths = makeHome();
        const u = sampleUser("user-utage", "Utage Player");
        const { charts } = allFixtureRecords();
        const utage = charts.find(chart => isUtageGrade(chart.info.grade))!;
        // Diving Fish numbers a utage record's level from 0, not by the chart's grade, so its
        // record key is not the chart key.
        const songId = getGameMusicId(utage.music.id);
        const old = { ...recordOf(utage, 5), song_id: songId, level_index: 0 };
        u.data = { ...u.data, detailed: { [`${songId}-0`]: old } };
        await seedScoreUsers(paths, [u]);
        seedCredentials(paths, { "user-utage": { divingFishImportToken: FAKE_DF_TOKEN } });

        const improved = { ...old, achievements: 101 };
        const network: Record<string, Route> = {
            ...routes(),
            [DF_RECORDS_URL]: jsonResponse({
                message: "success",
                nickname: "Utage Nickname",
                rating: 15000,
                records: [improved],
                username: "Utage Nickname",
                additional_rating: 0,
                plate: null,
            }),
        };
        const result = await commandIn(paths, "sync", ["--source", "df-token"], { network });
        expect(result.code).toBe(0);
        expect(result.json.data.missing).toBe(0);
        expect(result.json.data.changesTotal).toBe(1);
        expect(result.json.data.changes[0].chartKey).toBe(`${utage.music.id}-${utage.info.grade}`);
        expect(result.json.data.changes[0].score.achievements).toBe(101);
    });

    it("names a user other than the default one in every command it prints", async () => {
        const paths = makeHome();
        const second = sampleUser("user-second", "Second");
        second.inGame.enabled = true;
        await seedScoreUsers(paths, [sampleUser("user-first", "First"), second]);
        seedCredentials(paths, {
            "user-second": {
                divingFishImportToken: FAKE_DF_TOKEN,
                lxnsAuthorization: {
                    accessToken: FAKE_LXNS_TOKEN,
                    tokenType: "Bearer",
                    expiresAt: NOW.getTime() - 5000,
                },
                lxnsAccountId: 1001,
            },
        });

        const ingame = await commandIn(paths, "sync", ["--user", "1", "--source", "ingame"], {
            env: { SALTNET_API_URL },
        });
        expect(ingame.json.error.code).toBe("QR_REQUIRED");
        expect(ingame.json.error.fix).toBe(
            "saltnet sync --user user-second --source ingame --qr -"
        );

        const lxns = await commandIn(paths, "sync", ["--user", "Second", "--source", "lxns"]);
        expect(lxns.json.error.code).toBe("LXNS_REAUTH_REQUIRED");
        expect(parsePrintedCommand(lxns.json.error.fix)).toMatchObject({
            command: "user bind",
            positionals: { user: "user-second", source: "lxns" },
        });
        expect(lxns.json.error.message).toContain("df-token");
    });

    it("prints commands that run as printed for a uid that starts with -", async () => {
        const paths = makeHome();
        const uid = "-second user";
        const second = sampleUser(uid, "Second");
        second.inGame.enabled = true;
        await seedScoreUsers(paths, [
            sampleUser("user-first", "First"),
            second,
            user("-unbound user", "Unbound"),
        ]);
        seedCredentials(paths, {
            [uid]: {
                divingFishImportToken: FAKE_DF_TOKEN,
                lxnsAuthorization: {
                    accessToken: FAKE_LXNS_TOKEN,
                    tokenType: "Bearer",
                    expiresAt: NOW.getTime() - 5000,
                },
                lxnsAccountId: 1001,
            },
        });

        const ingame = await commandIn(paths, "sync", ["--user", "1", "--source", "ingame"], {
            env: { SALTNET_API_URL },
        });
        expect(ingame.json.error.code).toBe("QR_REQUIRED");
        expect(parsePrintedCommand(ingame.json.error.fix)).toMatchObject({
            command: "sync",
            options: { user: uid, source: "ingame", qr: "-" },
        });

        const lxns = await commandIn(paths, "sync", ["--user", "1", "--source", "lxns"]);
        expect(lxns.json.error.code).toBe("LXNS_REAUTH_REQUIRED");
        expect(parsePrintedCommand(lxns.json.error.fix)).toMatchObject({
            command: "user bind",
            positionals: { user: uid, source: "lxns" },
        });
        expect(lxns.json.error.message).toContain("df-token");

        const unbound = await commandIn(paths, "sync", ["--user", "2"]);
        expect(unbound.json.error.code).toBe("NOT_BOUND");
        const user2 = "-unbound user";
        expect(parsePrintedCommand(unbound.json.error.fix)).toMatchObject({
            command: "user bind",
            positionals: { user: user2, source: "ingame" },
            options: { qr: "-" },
        });

        for (const [source, words] of [
            ["lxns", {}],
            ["df-token", { value: "-" }],
            ["df-name", { value: "<水鱼用户名>" }],
        ] as const) {
            const one = await commandIn(paths, "sync", ["--user", "2", "--source", source]);
            expect(one.json.error.code).toBe("NOT_BOUND");
            expect(parsePrintedCommand(one.json.error.fix)).toMatchObject({
                command: "user bind",
                positionals: { user: user2, source, ...words },
            });
        }
    });

    it("reports rating.before as null when stored rating is not a safe integer", async () => {
        const paths = makeHome();
        const u = sampleUser("user-float-rating", "Float Rating User");
        u.data = { ...u.data, rating: 14000.5 };
        const { charts } = allFixtureRecords();
        const rec = recordOf(charts.find(chart => !isUtageGrade(chart.info.grade))!, 0);
        await seedScoreUsers(paths, [u]);
        seedCredentials(paths, { "user-float-rating": { divingFishImportToken: FAKE_DF_TOKEN } });

        const network: Record<string, Route> = {
            ...routes(),
            [DF_RECORDS_URL]: jsonResponse({
                message: "success",
                nickname: "DF Nickname",
                rating: 15000,
                records: [rec],
                username: "DF Nickname",
                additional_rating: 0,
                plate: null,
            }),
        };

        const result = await commandIn(paths, "sync", ["--source", "df-token"], { network });
        expect(result.code).toBe(0);
        expect(result.json.data.rating.before).toBeNull();
        expect(result.json.data.rating.after).toBe(ratingOf(rec));
    });

    it("counts both halves of public B50 in counts.charts", async () => {
        const paths = makeHome();
        const u = sampleUser("user-b50-count", "B50 Count User");
        const { charts } = allFixtureRecords();
        const rec1 = recordOf(charts[0], 0);
        const rec2 = recordOf(charts[1], 1);
        const rec3 = recordOf(charts[2], 2);
        await seedScoreUsers(paths, [u]);

        const network: Record<string, Route> = {
            ...routes(),
            [SALTNET_DF_URL]: textResponse("Server Error", 500),
            [DF_QUERY_URL]: jsonResponse({
                additional_rating: 0,
                charts: {
                    sd: [rec1, rec2],
                    dx: [rec3],
                },
                nickname: "Public Player",
                plate: "",
                rating: 14000,
                user_data: null,
                user_id: 1111,
                username: "df-player",
            }),
        };

        const result = await commandIn(paths, "sync", ["--source", "df-name"], {
            network,
            env: { SALTNET_API_URL },
        });
        expect(result.code).toBe(0);
        expect(result.json.data.mode).toBe("public-b50");
        expect(result.json.data.counts.charts).toBe(3);
    });

    it("assigns the newest stored event generation to new sync events", async () => {
        const paths = makeHome();
        const u = sampleUser("user-gen", "Generation User");
        const { charts } = allFixtureRecords();
        const chart1 = charts[0];
        const oldRec = recordOf(chart1, 0);
        oldRec.achievements = 95.0;
        u.data = {
            ...u.data,
            detailed: { [`${chart1.music.id}-${chart1.info.grade}`]: oldRec },
        };

        const event1 = scoreEvent("e1", "user-gen", `${chart1.music.id}-${chart1.info.grade}`, 1);
        event1.generationId = "gen-old";
        event1.observedAt = 1000;

        const event2 = scoreEvent("e2", "user-gen", `${chart1.music.id}-${chart1.info.grade}`, 1);
        event2.generationId = "gen-new";
        event2.observedAt = 2000;

        await seedScoreUsers(paths, [u], [event1, event2]);
        seedCredentials(paths, { "user-gen": { divingFishImportToken: FAKE_DF_TOKEN } });

        const improved = { ...oldRec, achievements: 99.0 };
        const network: Record<string, Route> = {
            ...routes(),
            [DF_RECORDS_URL]: jsonResponse({
                message: "success",
                nickname: "Gen Nickname",
                rating: 15000,
                records: [improved],
                username: "Gen Nickname",
                additional_rating: 0,
                plate: null,
            }),
        };

        const result = await commandIn(paths, "sync", ["--source", "df-token"], { network });
        expect(result.code).toBe(0);
        expect(result.json.data.counts.improved).toBe(1);

        const store = openStore(paths);
        try {
            const allEvents = readScoreEvents(store, "user-gen");
            const newEvents = allEvents.filter(e => e.id !== "e1" && e.id !== "e2");
            expect(newEvents.length).toBeGreaterThan(0);
            for (const ev of newEvents) {
                expect(ev.generationId).toBe("gen-new");
            }
        } finally {
            store.close();
        }
    });

    it("neither hands core nor merges a stored record core cannot look up", async () => {
        const paths = makeHome();
        const u = sampleUser("user-bad-rec", "Bad Rec User");
        const { charts } = allFixtureRecords();
        const chart1 = charts[0];
        const key = `${chart1.music.id}-${chart1.info.grade}`;
        // Stored under the key of the record that comes in. Its song_id survives storage as JSON,
        // and turning it into text or a number throws, so core must not see it.
        const badRec = { ...recordOf(chart1, 0), song_id: { toString: 1 }, play_count: 42 };
        u.data = {
            ...u.data,
            detailed: { [key]: badRec as unknown as DetailedData[string] },
        };
        await seedScoreUsers(paths, [u]);
        seedCredentials(paths, { "user-bad-rec": { divingFishImportToken: FAKE_DF_TOKEN } });

        const network: Record<string, Route> = {
            ...routes(),
            [DF_RECORDS_URL]: jsonResponse({
                message: "success",
                nickname: "Player",
                rating: 15000,
                // Diving Fish sends no play count, so a merge would take the stored one.
                records: [{ ...recordOf(chart1, 0), play_count: undefined }],
                username: "Player",
                additional_rating: 0,
                plate: null,
            }),
        };

        const result = await commandIn(paths, "sync", ["--source", "df-token"], { network });
        expect(result.code).toBe(0);

        const store = openStore(paths);
        try {
            const saved = readUsers(store).find(stored => stored.uid === "user-bad-rec")!;
            expect(saved.data.detailed?.[key]?.song_id).toBe(recordOf(chart1, 0).song_id);
            expect(saved.data.detailed?.[key]?.play_count).toBeUndefined();
        } finally {
            store.close();
        }
    });

    it("does not suggest --source lxns again when LXNS itself failed", async () => {
        const paths = makeHome();
        const u = sampleUser("user-both-sources", "Both Sources User");
        await seedScoreUsers(paths, [u]);
        seedCredentials(paths, {
            "user-both-sources": {
                divingFishImportToken: FAKE_DF_TOKEN,
                lxnsAccountId: 1001,
                lxnsAuthorization: {
                    accessToken: FAKE_LXNS_TOKEN,
                    tokenType: "Bearer",
                    expiresAt: NOW.getTime() + 3_600_000,
                },
            },
        });

        const network: Record<string, Route> = {
            ...routes(),
            [LXNS_PLAYER_URL]: textResponse("Internal Error", 500),
        };

        const result = await commandIn(paths, "sync", ["--source", "lxns"], { network });
        expect(result.code).toBe(5);
        expect(parsePrintedCommand(result.json.error.fix)).toMatchObject({
            command: "sync",
            options: { source: "df-token" },
        });
        expect(result.json.error.message).not.toMatch(/已绑定来源[^。]*lxns/);
    });

    it("orders changes with equal rating differences by chart key ascending", async () => {
        const paths = makeHome();
        const u = sampleUser("user-equal-diff", "Equal Diff User");
        const { charts } = allFixtureRecords();
        const candidates = charts.filter(c => !isUtageGrade(c.info.grade));
        // Charts of one constant gain the same rating.
        const sameConstant = (a: (typeof charts)[number]) =>
            candidates.filter(b => b.info.constant === a.info.constant);
        const [chart1, chart2] = sameConstant(candidates.find(c => sameConstant(c).length > 1)!);
        const key1 = `${chart1.music.id}-${chart1.info.grade}`;
        const key2 = `${chart2.music.id}-${chart2.info.grade}`;
        const [smallerKey, largerKey, chartSmall, chartLarge] =
            key1 < key2 ? [key1, key2, chart1, chart2] : [key2, key1, chart2, chart1];

        const oldSmall = recordOf(chartSmall, 0);
        oldSmall.achievements = 90.0;
        const oldLarge = recordOf(chartLarge, 0);
        oldLarge.achievements = 90.0;

        u.data = {
            ...u.data,
            detailed: {
                [smallerKey]: oldSmall,
                [largerKey]: oldLarge,
            },
        };
        await seedScoreUsers(paths, [u]);
        seedCredentials(paths, { "user-equal-diff": { divingFishImportToken: FAKE_DF_TOKEN } });

        const newSmall = { ...oldSmall, achievements: 95.0 };
        const newLarge = { ...oldLarge, achievements: 95.0 };

        const network: Record<string, Route> = {
            ...routes(),
            [DF_RECORDS_URL]: jsonResponse({
                message: "success",
                nickname: "Player",
                rating: 15000,
                records: [newLarge, newSmall],
                username: "Player",
                additional_rating: 0,
                plate: null,
            }),
        };

        const result = await commandIn(paths, "sync", ["--source", "df-token"], { network });
        expect(result.code).toBe(0);
        expect(result.json.data.changes).toHaveLength(2);
        expect(result.json.data.changes[0].chartKey).toBe(smallerKey);
        expect(result.json.data.changes[1].chartKey).toBe(largerKey);
    });

    it("caps changes at 20 while changesTotal counts all changes", async () => {
        const paths = makeHome();
        const u = sampleUser("user-many-changes", "Many Changes User");
        const { charts } = allFixtureRecords();
        const ordinaryCharts = charts.filter(c => !isUtageGrade(c.info.grade)).slice(0, 25);
        expect(ordinaryCharts.length).toBe(25);

        const detailed: DetailedData = {};
        const improvedRecords: unknown[] = [];
        for (let i = 0; i < ordinaryCharts.length; i++) {
            const chart = ordinaryCharts[i];
            const key = `${chart.music.id}-${chart.info.grade}`;
            const oldRec = recordOf(chart, i);
            oldRec.achievements = 90.0;
            detailed[key] = oldRec;
            improvedRecords.push({ ...oldRec, achievements: 95.0 });
        }

        u.data = { ...u.data, detailed };
        await seedScoreUsers(paths, [u]);
        seedCredentials(paths, { "user-many-changes": { divingFishImportToken: FAKE_DF_TOKEN } });

        const network: Record<string, Route> = {
            ...routes(),
            [DF_RECORDS_URL]: jsonResponse({
                message: "success",
                nickname: "Player",
                rating: 15000,
                records: improvedRecords,
                username: "Player",
                additional_rating: 0,
                plate: null,
            }),
        };

        const result = await commandIn(paths, "sync", ["--source", "df-token"], { network });
        expect(result.code).toBe(0);
        expect(result.json.data.changesTotal).toBe(25);
        expect(result.json.data.changes).toHaveLength(20);
    });

    it("places changes of a public-b50 sync through b50 snapshot record links with missing 0", async () => {
        const paths = makeHome();
        const u = b50User("user-b50-snapshot-links", "B50 Only User");
        u.divingFish = { name: "df-player", importToken: null };
        const b50Sd = (u.data.b50 as unknown as { sd: { achievements: number }[] }).sd;
        expect(b50Sd.length).toBeGreaterThan(0);
        const targetRec = b50Sd[0];
        targetRec.achievements = 90.0;
        await seedScoreUsers(paths, [u]);

        const improvedRec = { ...targetRec, achievements: 99.0 };
        const network: Record<string, Route> = {
            ...routes(),
            [SALTNET_DF_URL]: textResponse("Server Error", 500),
            [DF_QUERY_URL]: jsonResponse({
                additional_rating: 0,
                charts: {
                    sd: [improvedRec, ...b50Sd.slice(1)],
                    dx: (u.data.b50 as unknown as { dx: unknown[] }).dx,
                },
                nickname: "B50 Player",
                plate: "",
                rating: 15000,
                user_data: null,
                user_id: 2222,
                username: "df-player",
            }),
        };

        const result = await commandIn(paths, "sync", ["--source", "df-name"], {
            network,
            env: { SALTNET_API_URL },
        });
        expect(result.code).toBe(0);
        expect(result.json.data.mode).toBe("public-b50");
        expect(result.json.data.missing).toBe(0);
        expect(result.json.data.changesTotal).toBe(1);
        expect(result.json.data.changes[0].score.achievements).toBe(99.0);
    });
});
