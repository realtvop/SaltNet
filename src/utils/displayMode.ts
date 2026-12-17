/**
 * Whether SaltNet runs as an installed app (home screen, dock or desktop app) instead of a
 * browser tab. A redirect from the system browser does not reliably return to an installed app,
 * and on some platforms lands in a browser whose storage the app cannot read.
 */
export function isInstalledApp(): boolean {
    if (typeof window === "undefined") return false;
    // iOS and iPadOS home screen apps; iPadOS Safari reports a desktop user agent.
    if ((navigator as { standalone?: boolean }).standalone === true) return true;
    return window.matchMedia?.("(display-mode: standalone)").matches ?? false;
}
