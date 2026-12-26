import type { GameServer } from "./type";

const GAME_SERVER_NAMES: Record<GameServer, string> = {
    cn: "国服",
    intl: "国际服",
    jp: "日服",
};

export function getGameServerName(server: GameServer): string {
    return GAME_SERVER_NAMES[server];
}
