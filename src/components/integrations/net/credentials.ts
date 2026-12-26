import localForage from "localforage";
import { ref } from "vue";
import { getUserServer, type User } from "@core/user/type";

export interface SegaIdCredentials {
    sid: string;
    password: string;
}

const STORAGE_KEY = "segaIdCredentials";

/** Whether this build can sign in to NET for the player. */
export const isSegaIdEnabled = Boolean(import.meta.env.VITE_NET_RELAY_URL);

/**
 * The SEGA IDs saved on this device by user uid, in plain text. They are kept out of the users,
 * which are synced between devices and exported in backups.
 */
const credentials = ref<Record<string, SegaIdCredentials>>({});

export const segaIdsLoaded = localForage
    .getItem<Record<string, SegaIdCredentials>>(STORAGE_KEY)
    .then(stored => {
        if (stored) credentials.value = stored;
    })
    .catch((error: unknown) => {
        console.error("Failed to load the saved SEGA IDs:", error);
    });

let write: Promise<unknown> = Promise.resolve();

function persist(): Promise<unknown> {
    const snapshot = JSON.parse(JSON.stringify(credentials.value));
    write = write
        .catch(() => undefined)
        .then(() => localForage.setItem<Record<string, SegaIdCredentials>>(STORAGE_KEY, snapshot));
    return write;
}

export function getSegaId(user: User | null | undefined): SegaIdCredentials | null {
    return (user?.uid && credentials.value[user.uid]) || null;
}

export function usesSegaId(user: User): boolean {
    return isSegaIdEnabled && getUserServer(user) === "intl" && getSegaId(user) !== null;
}

/** Saves the SEGA ID of a user, or forgets it when null. */
export async function setSegaId(userUid: string, value: SegaIdCredentials | null): Promise<void> {
    await segaIdsLoaded;
    if (value) credentials.value[userUid] = value;
    else if (credentials.value[userUid]) delete credentials.value[userUid];
    else return;
    await persist();
}

/** Forgets the SEGA IDs of users that are gone, however they were removed. */
export async function keepSegaIdsOf(users: User[]): Promise<void> {
    const uids = new Set(users.map(user => user.uid));
    await segaIdsLoaded;
    const gone = Object.keys(credentials.value).filter(uid => !uids.has(uid));
    if (!gone.length) return;
    for (const uid of gone) delete credentials.value[uid];
    await persist();
}
