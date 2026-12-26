import type { SyncUpdate } from "@core/sync/type";
import type { User } from "@core/user/type";
import { ComboStatus } from "@core/mai/types";
import { beforeEach, expect, it, vi } from "vitest";
import { cancelPendingUserUpdates, updateUserWithWorker } from "./updateUser";

const mocks = vi.hoisted(() => ({
    post: vi.fn(),
    music: vi.fn(),
    apply: vi.fn(),
    receive: (_event: unknown) => {},
}));
vi.mock("./updateUser.worker.ts?worker&inline", () => ({
    default: class {
        postMessage = mocks.post;
        get onmessage() {
            return mocks.receive;
        }

        set onmessage(handler: typeof mocks.receive) {
            mocks.receive = handler;
        }
    },
}));
vi.mock("./applyUpdate", () => ({ applyUserUpdate: mocks.apply }));
vi.mock("@/components/app/router", () => ({}));
vi.mock("@/components/app/shared", () => ({ useShared: vi.fn() }));
vi.mock("@/components/data/music", () => ({ getMusicInfoAsync: mocks.music }));
vi.mock("mdui", () => ({ snackbar: vi.fn() }));

const MUSIC = {
    chartList: {
        1: {
            id: 1,
            info: { grade: 3, constant: 13 },
            music: { id: 1, info: { isNew: false } },
        },
    },
};
const RESULT = {
    rating: 15000,
    detailed: {
        "1-3": {
            song_id: 1,
            level_index: 3,
            type: "SD",
            achievements: 100.5,
            fc: ComboStatus.AllPerfect,
            ra: 292,
        },
    },
} as unknown as SyncUpdate;

beforeEach(() => vi.clearAllMocks());

async function receive(result: unknown): Promise<void> {
    updateUserWithWorker({ uid: "test" } as User);
    await vi.waitFor(() => expect(mocks.post).toHaveBeenCalledOnce());
    const { requestId } = mocks.post.mock.lastCall![0];
    mocks.receive({ data: { type: "updateUserResult", requestId, result } });
}

it("rates the scores of an update by the CN chart data", async () => {
    mocks.music.mockResolvedValue(MUSIC);
    await receive(RESULT);
    await vi.waitFor(() => expect(mocks.apply).toHaveBeenCalledOnce());
    expect(mocks.music).toHaveBeenCalledWith("cn");
    expect(mocks.apply.mock.lastCall![2]).toMatchObject({
        rating: 293,
        b50: { sd: [{ ra: 293 }], dx: [] },
    });
});

it("still saves the scores when the chart data cannot be read", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.music.mockRejectedValue(new Error("no chart data"));
    await receive(RESULT);
    await vi.waitFor(() => expect(mocks.apply).toHaveBeenCalledOnce());
    expect(mocks.apply.mock.lastCall![2]).toBe(RESULT);
    expect(error).toHaveBeenCalled();
    error.mockRestore();
});

it("drops an update cancelled while the chart data loads", async () => {
    let loaded!: (music: unknown) => void;
    mocks.music.mockReturnValue(new Promise(resolve => (loaded = resolve)));
    await receive(RESULT);
    cancelPendingUserUpdates("test");
    loaded(MUSIC);
    await new Promise(resolve => setTimeout(resolve));
    expect(mocks.apply).not.toHaveBeenCalled();
});
