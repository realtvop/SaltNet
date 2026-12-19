import type { User } from "@core/user/type";
import { beforeEach, expect, it, vi } from "vitest";
import { updateUserWithWorker } from "@/components/data/user/update/updateUser";

const mocks = vi.hoisted(() => ({
    post: vi.fn(),
    save: vi.fn(),
    sync: vi.fn(),
    receive: vi.fn(),
}));
vi.mock("@/components/data/user/update/updateUser.worker.ts?worker&inline", () => ({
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
vi.mock("@/components/app/router", () => ({}));
vi.mock("mdui", () => ({ snackbar: vi.fn() }));
vi.mock("@core/sync/apply", () => ({
    applySyncUpdate: () => ({ candidates: [], source: "inGame" }),
}));
vi.mock("@/components/data/user/scoreHistory", () => ({ enqueueScoreHistoryBatch: mocks.save }));
vi.mock("@/stores/sync", () => ({ useSyncStore: () => ({ requestSync: mocks.sync }) }));

beforeEach(() => vi.clearAllMocks());

function update() {
    updateUserWithWorker({ uid: "test" } as User);
    return mocks.post.mock.lastCall![0].requestId;
}

it("requests immediate sync only after score history is saved", async () => {
    let finish!: (saved: boolean) => void;
    const saved = new Promise<boolean>(resolve => {
        finish = resolve;
    });
    mocks.save.mockReturnValueOnce(saved);
    mocks.receive({ data: { type: "updateUserResult", requestId: update(), result: {} } });
    expect(mocks.sync).not.toHaveBeenCalled();
    finish(true);
    await saved;
    expect(mocks.sync).toHaveBeenCalledExactlyOnceWith(0);
});

it("skips immediate sync for stale, failed or unsaved updates", async () => {
    const stale = update();
    const latest = update();
    mocks.receive({ data: { type: "updateUserResult", requestId: stale, result: {} } });
    mocks.receive({ data: { type: "updateUserResult", requestId: latest, result: null } });
    expect(mocks.save).not.toHaveBeenCalled();
    mocks.save.mockResolvedValueOnce(false);
    mocks.receive({ data: { type: "updateUserResult", requestId: update(), result: {} } });
    await Promise.resolve();
    expect(mocks.sync).not.toHaveBeenCalled();
});
