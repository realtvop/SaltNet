import type { NetSyncPayload } from "@core/integrations/net/type";
import {
    isNetOrigin,
    NET_IMPORT_QUERY,
    NET_READY_MESSAGE,
    NET_SCORES_MESSAGE,
} from "@core/integrations/net/handoff";
import { parseNetSyncPayload } from "@core/integrations/net/payload";
import { snackbar } from "mdui";
import { ref, shallowRef } from "vue";

/** State of the one import dialog, which `App.vue` holds. */
export const netImportOpen = ref(false);
export const netImportPayload = shallowRef<NetSyncPayload | null>(null);
/** The user whose update opened the dialog, chosen as the target when set. */
export const netImportUserUid = ref<string | null>(null);

export function openNetImport(userUid: string | null = null): void {
    netImportUserUid.value = userUid;
    netImportPayload.value = null;
    netImportOpen.value = true;
}

export function showNetScores(input: unknown): void {
    netImportPayload.value = parseNetSyncPayload(input);
    netImportOpen.value = true;
}

let requested = false;

// Run before creating the router, whose history otherwise retains the query.
export function captureNetImportRequest(): void {
    const url = new URL(window.location.href);
    if (!url.searchParams.has(NET_IMPORT_QUERY)) return;
    requested = true;
    url.searchParams.delete(NET_IMPORT_QUERY);
    window.history.replaceState(window.history.state, "", url);
}

/** Asks the NET page that opened this one for its scores. Users must be loaded by then. */
export function receiveNetScores(): void {
    if (!requested) return;
    requested = false;
    const opener = window.opener as Window | null;
    if (!opener) {
        openNetImport();
        return;
    }
    function receive(event: MessageEvent): void {
        if (event.source !== opener || !isNetOrigin(event.origin)) return;
        if (event.data?.type !== NET_SCORES_MESSAGE) return;
        window.removeEventListener("message", receive);
        try {
            showNetScores(event.data.payload);
        } catch (error) {
            snackbar({
                message: error instanceof Error ? error.message : "成绩数据无效",
                autoCloseDelay: 3000,
            });
        }
    }
    window.addEventListener("message", receive);
    // The opener can be either website, and the message says nothing but that this page is ready.
    opener.postMessage({ type: NET_READY_MESSAGE }, "*");
}
