import { ApiError } from "./api-error";

const CORS_HEADERS = {
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    "Access-Control-Allow-Methods": "GET, POST, PUT, OPTIONS",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Max-Age": "86400",
} as const;

const JSON_HEADERS = {
    ...CORS_HEADERS,
    "Cache-Control": "no-store",
    "Content-Type": "application/json; charset=utf-8",
} as const;

export function jsonResponse(body: unknown, status = 200, headers?: HeadersInit): Response {
    return Response.json(body, {
        status,
        headers: { ...JSON_HEADERS, ...Object.fromEntries(new Headers(headers)) },
    });
}

export function ndjsonResponse(body: string): Response {
    return new Response(body, {
        headers: { ...JSON_HEADERS, "Content-Type": "text/plain; charset=utf-8" },
    });
}

export function preflightResponse(): Response {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export function apiErrorResponse(error: ApiError): Response {
    return jsonResponse(
        {
            error: error.code,
            message: error.message,
            ...(error.details ?? {}),
        },
        error.status
    );
}
