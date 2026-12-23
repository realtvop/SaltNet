import { NET_ORIGINS } from "../../shared/core/integrations/net/type";

const NET = NET_ORIGINS.intl;
const AUTH = "https://lng-tgk-aime-gw.am-all.net";
// The website drops connections without the User-Agent of a browser or a similar client.
const USER_AGENT =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36";
const MAX_REDIRECTS = 8;
const TIMEOUT_MS = 30_000;

/** Carries a message for the player, never anything they entered. */
export class RelayError extends Error {
    constructor(
        readonly status: number,
        message: string
    ) {
        super(message);
    }
}

const UNAVAILABLE = "NET 暂时无法使用，可能正在维护";

/** One visit to the website. It lives as long as the request and is never stored. */
export class NetSession {
    private readonly cookies = new Map<string, Map<string, string>>();

    constructor(private readonly fetcher: typeof fetch) {}

    async signIn(sid: string, password: string): Promise<void> {
        const page = await this.visit(`${NET}/maimai-mobile/`);
        await page.response.body?.cancel();
        if (page.url.origin !== AUTH) throw new RelayError(502, UNAVAILABLE);

        const result = await this.visit(`${AUTH}/common_auth/login/sid`, {
            method: "POST",
            body: new URLSearchParams({ retention: "0", sid, password }),
            headers: { Origin: AUTH, Referer: page.url.href },
        });
        await result.response.body?.cancel();
        // The login site shows its form again when it turns the player down.
        if (result.url.origin === AUTH) {
            throw result.response.status >= 500
                ? new RelayError(502, UNAVAILABLE)
                : new RelayError(401, "登录失败，请检查 SEGA ID 和密码");
        }
        this.checkPage(result);
    }

    async open(path: string): Promise<ReadableStream<Uint8Array>> {
        const page = await this.visit(`${NET}/maimai-mobile/${path}`);
        try {
            this.checkPage(page);
        } catch (error) {
            await page.response.body?.cancel();
            throw error;
        }
        return page.response.body!;
    }

    private checkPage({ url, response }: { url: URL; response: Response }): void {
        if (url.origin !== NET) throw new RelayError(502, "NET 的登录已失效，请重试");
        if (!response.ok || !response.body || url.pathname.includes("/error")) {
            throw new RelayError(502, UNAVAILABLE);
        }
    }

    /** Follows redirects by hand: cookies change on the way, and only two sites may see them. */
    private async visit(
        address: string,
        init: { method?: string; body?: URLSearchParams; headers?: Record<string, string> } = {}
    ): Promise<{ url: URL; response: Response }> {
        let url = new URL(address);
        let next: RequestInit = init;
        for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects += 1) {
            if (url.origin !== NET && url.origin !== AUTH) break;
            const response = await this.send(url, next);
            const location = response.headers.get("Location");
            if (response.status < 300 || response.status >= 400 || !location) {
                return { url, response };
            }
            await response.body?.cancel();
            url = new URL(location, url);
            next = {};
        }
        throw new RelayError(502, UNAVAILABLE);
    }

    private async send(url: URL, init: RequestInit): Promise<Response> {
        const jar = this.cookies.get(url.origin) ?? new Map<string, string>();
        this.cookies.set(url.origin, jar);
        const headers = new Headers(init.headers);
        headers.set("User-Agent", USER_AGENT);
        if (jar.size) {
            headers.set("Cookie", [...jar].map(([name, value]) => `${name}=${value}`).join("; "));
        }
        let response: Response;
        try {
            response = await this.fetcher(url.href, {
                ...init,
                headers,
                redirect: "manual",
                signal: AbortSignal.timeout(TIMEOUT_MS),
            });
        } catch {
            throw new RelayError(502, "连接 NET 失败，请稍后再试");
        }
        for (const cookie of response.headers.getSetCookie()) {
            const pair = cookie.split(";", 1)[0]!;
            const split = pair.indexOf("=");
            if (split > 0) jar.set(pair.slice(0, split).trim(), pair.slice(split + 1).trim());
        }
        return response;
    }
}
