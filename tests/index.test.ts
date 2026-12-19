import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

describe("worker", () => {
    it("reports service health", async () => {
        const response = await exports.default.fetch("https://sync.example/health");

        expect(response.status).toBe(200);
        expect(response.headers.get("content-type")).toBe("application/json; charset=utf-8");
        expect(response.headers.get("cache-control")).toBe("no-store");
        await expect(response.json()).resolves.toEqual({
            service: "saltnet-sync",
            status: "ok",
            apiVersion: 1,
        });
    });

    it("returns a JSON 404 for unknown routes", async () => {
        const response = await exports.default.fetch("https://sync.example/unknown");

        expect(response.status).toBe(404);
        await expect(response.json()).resolves.toEqual({
            error: "not_found",
            message: "接口不存在",
        });
    });

    it("answers CORS preflight without authentication", async () => {
        const response = await exports.default.fetch("https://sync.example/v1/accounts", {
            method: "OPTIONS",
        });

        expect(response.status).toBe(204);
        expect(response.headers.get("access-control-allow-origin")).toBe("*");
        expect(response.headers.get("access-control-allow-headers")).toContain("Authorization");
    });
});
