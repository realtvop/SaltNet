import { afterEach, describe, expect, it, vi } from "vitest";
import { isInstalledApp } from "./displayMode";

function stubDisplay(standalone: boolean | undefined, displayModeStandalone: boolean) {
    vi.stubGlobal("navigator", { standalone });
    vi.stubGlobal("window", {
        matchMedia: (query: string) => ({
            matches: query === "(display-mode: standalone)" && displayModeStandalone,
        }),
    });
}

afterEach(() => vi.unstubAllGlobals());

describe("isInstalledApp", () => {
    it("recognizes an iOS home screen app", () => {
        stubDisplay(true, false);
        expect(isInstalledApp()).toBe(true);
    });

    it("recognizes an installed app by its display mode", () => {
        stubDisplay(undefined, true);
        expect(isInstalledApp()).toBe(true);
    });

    it("treats a browser tab as not installed", () => {
        stubDisplay(false, false);
        expect(isInstalledApp()).toBe(false);
    });
});
