import { ApiError } from "./api-error";
import type { AppEnv } from "./env";

export interface DeploymentPrincipal {
    kind: "deployment";
}

export type AuthPrincipal = DeploymentPrincipal;

async function hashToken(token: string): Promise<Uint8Array> {
    return new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)));
}

async function tokensMatch(left: string, right: string): Promise<boolean> {
    const [leftHash, rightHash] = await Promise.all([hashToken(left), hashToken(right)]);
    let difference = 0;
    for (let index = 0; index < leftHash.length; index += 1) {
        difference |= leftHash[index] ^ rightHash[index];
    }
    return difference === 0;
}

export async function authenticateRequest(request: Request, env: AppEnv): Promise<AuthPrincipal> {
    if (!env.ACCESS_TOKEN) {
        throw new ApiError(500, "server_misconfigured", "服务端尚未配置访问 Token");
    }

    const authorization = request.headers.get("Authorization");
    const match = authorization?.match(/^Bearer (.+)$/i);
    if (!match || !(await tokensMatch(match[1], env.ACCESS_TOKEN))) {
        throw new ApiError(401, "unauthorized", "访问 Token 无效");
    }

    return { kind: "deployment" };
}

export function authorizeSyncAccount(_principal: AuthPrincipal, _accountId: string): void {
    // V1 deployment principals can access every account in the self-hosted service.
    // Keep this boundary explicit so account keys or device credentials can be added later.
}
