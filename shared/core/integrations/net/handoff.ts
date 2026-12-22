import { NET_ORIGINS } from "./type";

/** The query that makes SaltNet ask the page that opened it for scores. */
export const NET_IMPORT_QUERY = "net_import";

export const NET_READY_MESSAGE = "saltnet:net-ready";
export const NET_SCORES_MESSAGE = "saltnet:net-scores";

export function isNetOrigin(origin: string): boolean {
    return Object.values(NET_ORIGINS).includes(origin);
}
