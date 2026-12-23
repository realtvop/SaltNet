import { describe, expect, it } from "vitest";
import { NET_PAGES } from "../../shared/core/integrations/net/collect";
import { readRelayParts } from "../../shared/core/integrations/net/relay";
import { NET_ORIGINS } from "../../shared/core/integrations/net/type";
import { handleRequest } from "../src/index";

const NET = NET_ORIGINS.intl;
const AUTH = "https://lng-tgk-aime-gw.am-all.net";
const SALTNET = "https://saltnet.example";
const PASSWORD = "test & password";

/** A made-up website that, like the real one, changes the session cookie with every page. */
function createSite(options: { broken?: string; closed?: boolean; redirect?: string } = {}) {
    let session = 0;
    const requests: { url: string; cookie: string }[] = [];
    const redirect = (location: string, cookies: string[] = []) =>
        new Response(null, {
            status: 302,
            headers: [["Location", location], ...cookies.map(c => ["Set-Cookie", c])] as [
                string,
                string,
            ][],
        });
    const fetcher = (async (input: string, init: RequestInit = {}) => {
        const url = new URL(input);
        const cookie = new Headers(init.headers).get("Cookie") ?? "";
        requests.push({ url: input, cookie });
        if (!new Headers(init.headers).get("User-Agent")?.includes(" Chrome/")) {
            throw new TypeError("connection closed");
        }
        if (url.origin === AUTH) {
            if (init.method !== "POST") {
                return new Response("form", { headers: { "Set-Cookie": "JSESSIONID=a; Path=/" } });
            }
            const form = new URLSearchParams(String(init.body));
            if (cookie !== "JSESSIONID=a" || form.get("password") !== PASSWORD) {
                return redirect("/common_auth/login?error=1");
            }
            return redirect(options.redirect ?? `${NET}/maimai-mobile/?ssid=once`);
        }
        const next = () => `userId=${(session += 1)}; path=/; HttpOnly`;
        if (url.searchParams.get("ssid") === "once") {
            return redirect(`${NET}/maimai-mobile/home/`, [next()]);
        }
        if (!session || cookie !== `userId=${session}`)
            return redirect(`${AUTH}/common_auth/login`);
        const path = url.pathname.replace("/maimai-mobile/", "") + url.search;
        if (options.closed) return redirect(`${NET}/maimai-mobile/error/`, [next()]);
        return new Response(`<p>${path}</p>`, {
            status: path === options.broken ? 503 : 200,
            headers: { "Set-Cookie": next() },
        });
    }) as typeof fetch;
    return { fetcher, requests };
}

function call(fetcher: typeof fetch, body: unknown, init: RequestInit = {}, allow = true) {
    const request = new Request("https://relay.example/v1/scores", {
        method: "POST",
        headers: { Origin: SALTNET },
        body: JSON.stringify(body),
        ...init,
    });
    const env = {
        ALLOWED_ORIGINS: `https://other.example,${SALTNET}`,
        LIMITER: { limit: async () => ({ success: allow }) },
    };
    return handleRequest(request, env, fetcher, 0);
}

async function readParts(response: Response) {
    const parts = [];
    for await (const part of readRelayParts(response.body!)) parts.push(part);
    return parts;
}

describe("the NET relay", () => {
    it("signs in and passes on every page in order", async () => {
        const { fetcher, requests } = createSite();
        const response = await call(fetcher, { sid: "test-player", password: PASSWORD });
        expect(response.status).toBe(200);
        expect(response.headers.get("Access-Control-Allow-Origin")).toBe(SALTNET);
        expect(response.headers.get("Cache-Control")).toBe("no-store");
        expect(await readParts(response)).toEqual(
            NET_PAGES.map(path => ({ head: `page ${path}`, body: `<p>${path}</p>` }))
        );
        // Each site only sees its own cookies.
        for (const { url, cookie } of requests) {
            expect(cookie).not.toContain(url.startsWith(AUTH) ? "userId" : "JSESSIONID");
        }
    });

    it("reports a wrong password without repeating it", async () => {
        const response = await call(createSite().fetcher, { sid: "test-player", password: "no" });
        expect(response.status).toBe(401);
        expect(await response.json()).toEqual({ error: "登录失败，请检查 SEGA ID 和密码" });
    });

    it("reports a website that is closed or breaks off", async () => {
        const closed = await call(createSite({ closed: true }).fetcher, {
            sid: "test-player",
            password: PASSWORD,
        });
        expect(closed.status).toBe(502);

        const broken = await call(createSite({ broken: NET_PAGES[1] }).fetcher, {
            sid: "test-player",
            password: PASSWORD,
        });
        const parts = await readParts(broken);
        expect(parts).toHaveLength(2);
        expect(parts[1]!.head).toMatch(/^error NET 暂时无法使用/);
    });

    it("never follows a redirect to another site", async () => {
        const { fetcher, requests } = createSite({ redirect: "https://elsewhere.example/" });
        const response = await call(fetcher, { sid: "test-player", password: PASSWORD });
        expect(response.status).toBe(502);
        expect(requests.some(({ url }) => url.includes("elsewhere"))).toBe(false);
    });

    it("turns away other sites, too many requests and bad input", async () => {
        const { fetcher, requests } = createSite();
        const body = { sid: "test-player", password: PASSWORD };
        const foreign = await call(fetcher, body, { headers: { Origin: "https://evil.example" } });
        expect(foreign.status).toBe(403);
        expect(foreign.headers.get("Access-Control-Allow-Origin")).not.toBe(SALTNET);
        expect((await call(fetcher, body, {}, false)).status).toBe(429);
        expect((await call(fetcher, { sid: "test-player" })).status).toBe(400);
        expect((await call(fetcher, { sid: "a", password: "b".repeat(3000) })).status).toBe(400);
        expect(requests).toHaveLength(0);
    });

    it("answers the preflight", async () => {
        const response = await call(createSite().fetcher, null, { method: "OPTIONS", body: null });
        expect(response.status).toBe(204);
        expect(response.headers.get("Access-Control-Allow-Headers")).toBe("Content-Type");
    });
});
