import type { NetServer, NetSyncPayload } from "../../shared/core/integrations/net/type";
import { collectNetScores } from "../../shared/core/integrations/net/collect";
import {
    NET_IMPORT_QUERY,
    NET_READY_MESSAGE,
    NET_SCORES_MESSAGE,
} from "../../shared/core/integrations/net/handoff";
import { NET_ORIGINS } from "../../shared/core/integrations/net/type";

const HOST_ID = "saltnet-net-reader";
const PAUSE_MS = 500;

const STYLE = `
:host { all: initial; position: fixed; right: 16px; bottom: 16px; z-index: 2147483647; }
* { box-sizing: border-box; font: 16px/1.5 system-ui, sans-serif; }
.panel { width: 280px; padding: 16px; border-radius: 16px; background: #fff; color: #1b1b21;
    box-shadow: 0 4px 24px #0005; }
.head { display: flex; justify-content: space-between; align-items: center; }
.head b { font-weight: 700; }
p { margin: 8px 0; overflow-wrap: anywhere; }
progress { width: 100%; accent-color: #5a5db0; }
button { min-height: 40px; padding: 0 16px; border: 0; border-radius: 20px; background: #5a5db0;
    color: #fff; cursor: pointer; }
.close { padding: 0; width: 40px; background: none; color: inherit; }
.actions { display: flex; flex-direction: column; gap: 8px; }
.plain { background: #e3e1f4; color: #1b1b21; }
[hidden] { display: none !important; }
`;

function currentServer(): NetServer | null {
    const entry = Object.entries(NET_ORIGINS).find(([, origin]) => origin === location.origin);
    return entry ? (entry[0] as NetServer) : null;
}

async function fetchPage(path: string): Promise<string> {
    const response = await fetch(`/maimai-mobile/${path}`, { credentials: "same-origin" });
    if (!response.ok) throw new Error(`NET 返回了错误（${response.status}），请稍后再试`);
    return response.text();
}

function element<K extends keyof HTMLElementTagNameMap>(
    tag: K,
    props: Partial<HTMLElementTagNameMap[K]> = {},
    ...children: HTMLElement[]
): HTMLElementTagNameMap[K] {
    const made = Object.assign(document.createElement(tag), props);
    made.append(...children);
    return made;
}

/** Opens SaltNet and hands the scores over once it asks for them. */
function sendToSaltNet(saltnet: string, payload: NetSyncPayload): boolean {
    // The listener stays, so reloading the SaltNet page asks again. `opened` is set before any
    // message can arrive.
    let opened: Window | null = null;
    window.addEventListener("message", event => {
        if (event.origin !== saltnet || !opened || event.source !== opened) return;
        if (event.data?.type !== NET_READY_MESSAGE) return;
        opened.postMessage({ type: NET_SCORES_MESSAGE, payload }, saltnet);
    });
    opened = window.open(`${saltnet}/?${NET_IMPORT_QUERY}`, "_blank");
    return Boolean(opened);
}

/** Puts the reader on a NET page; `saltnet` is the origin of the SaltNet site to send to. */
export function mountReader(saltnet: string, start: "now" | "on click"): void {
    const server = currentServer();
    if (!server) {
        // Only a bookmark can run elsewhere.
        alert("请先打开 maimai DX NET 并登录，再点这个书签");
        return;
    }
    document.getElementById(HOST_ID)?.remove();

    const host = element("div", { id: HOST_ID });
    const root = host.attachShadow({ mode: "open" });
    const open = element("button", { textContent: "同步到 SaltNet" });
    const status = element("p");
    const progress = element("progress", { max: 1, value: 0 });
    const close = element("button", { className: "close", textContent: "✕", title: "关闭" });
    const send = element("button", { textContent: "发送到 SaltNet" });
    const copy = element("button", { textContent: "复制数据", className: "plain" });
    const retry = element("button", { textContent: "重试" });
    const panel = element(
        "div",
        { className: "panel" },
        element(
            "div",
            { className: "head" },
            element("b", { textContent: "同步到 SaltNet" }),
            close
        ),
        status,
        progress,
        element("div", { className: "actions" }, send, copy, retry)
    );
    root.append(element("style", { textContent: STYLE }), open, panel);
    document.body.append(host);

    let payload: NetSyncPayload | null = null;
    let reading = false;

    function show(state: "closed" | "reading" | "ready" | "failed"): void {
        open.hidden = state !== "closed";
        panel.hidden = state === "closed";
        progress.hidden = state !== "reading";
        send.hidden = copy.hidden = state !== "ready";
        retry.hidden = state !== "failed";
    }

    async function read(): Promise<void> {
        if (reading) return show("reading");
        reading = true;
        status.textContent = "正在读取成绩，请不要离开这个页面";
        progress.value = 0;
        show("reading");
        try {
            payload = await collectNetScores({
                server: server!,
                fetchPage,
                onProgress: (done, total) => {
                    progress.value = done / total;
                },
                pause: () => new Promise(resolve => setTimeout(resolve, PAUSE_MS)),
            });
            status.textContent = `${payload.player.name}，共 ${payload.records.length} 个成绩`;
            show("ready");
        } catch (error) {
            status.textContent = error instanceof Error ? error.message : "读取失败";
            show("failed");
        } finally {
            reading = false;
        }
    }

    open.addEventListener("click", () => void read());
    retry.addEventListener("click", () => void read());
    close.addEventListener("click", () => {
        if (start === "now") host.remove();
        else show("closed");
    });
    send.addEventListener("click", () => {
        if (payload && !sendToSaltNet(saltnet, payload)) {
            status.textContent = "SaltNet 窗口被拦截，请允许弹出窗口，或改用复制数据";
        }
    });
    copy.addEventListener("click", () => {
        navigator.clipboard.writeText(JSON.stringify(payload)).then(
            () => {
                status.textContent = "已复制，请到 SaltNet 粘贴导入";
            },
            () => {
                status.textContent = "复制失败，请允许访问剪贴板";
            }
        );
    });

    if (start === "now") void read();
    else show("closed");
}
