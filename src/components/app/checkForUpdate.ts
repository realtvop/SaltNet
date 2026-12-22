import { snackbar } from "mdui";
import { useShared } from "./shared";

declare global {
    interface Window {
        spec: {
            currentVersionBuildTime: string;
            currentVersionContentHash?: string;
        };
    }
}

export function checkForUpdate() {
    fetch(`/latest.json?t=${Date.now()}`)
        .then(r => r.text())
        .then(t => JSON.parse(t))
        .then(l => {
            if (l.buildTime && l.assets && isNewBuild(l)) {
                if ("serviceWorker" in navigator && navigator.serviceWorker.controller) {
                    navigator.serviceWorker.controller.postMessage({
                        action: "update",
                        assets: l.assets,
                    });
                    showSnackBar("正在更新");
                } else showSnackBar("更新失败");
            }
        });
    // .catch(e => showSnackBar("更新检查失败"));
}

// Downloads every app file again, even when the build is unchanged. The worker replaces its cache
// only after all downloads pass their checks; images, fonts and user data are not touched. The
// result arrives through the broadcast channels below.
export async function forceUpdate() {
    // A page opened with a hard reload has no controller, but the worker is still registered.
    const registration = await navigator.serviceWorker?.getRegistration().catch(() => undefined);
    if (!registration?.active) {
        showSnackBar("更新失败");
        return;
    }
    registration.active.postMessage({ action: "update", force: true, assets: [] });
    showSnackBar("正在更新");
}

const broadcast = new BroadcastChannel("updateFinish");
broadcast.onmessage = () => {
    useShared().isUpdated = true;

    snackbar({
        message: "更新成功，刷新生效",
        placement: "bottom",
        autoCloseDelay: 2000,
        action: "立即刷新",
        onActionClick: () => {
            window.location.reload();
        },
    });
};

// The build time only moves with code, so a build that changes images, fonts or bundled data alone
// is told apart by its content hash. latest.json files without one compare by build time only.
function isNewBuild(latest: Record<string, unknown>) {
    const hash = latest.contentHash;
    const timeChanged = latest.buildTime !== window.spec.currentVersionBuildTime;
    const hashChanged = typeof hash === "string" && hash !== window.spec.currentVersionContentHash;
    return timeChanged || hashChanged;
}

// Only workers that download changed files alone report failures.
new BroadcastChannel("updateFailed").onmessage = () => {
    showSnackBar("更新失败，下次打开时重试");
};

function showSnackBar(message: string) {
    return snackbar({
        message,
        placement: "bottom",
        autoCloseDelay: 1000,
    });
}
