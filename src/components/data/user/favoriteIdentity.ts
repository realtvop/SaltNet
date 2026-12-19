import type { FavoriteList } from "@core/user/type";

export function createFavoriteUid(): string {
    return (
        globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`
    );
}

export function ensureUniqueFavoriteUids(
    favorites: FavoriteList[],
    requireExisting = false
): FavoriteList[] {
    const seen = new Set<string>();
    return favorites.map(favorite => {
        const uid = typeof favorite.uid === "string" && favorite.uid.trim() ? favorite.uid : null;
        if (!uid && requireExisting) throw new Error("收藏夹缺少 uid");
        if (uid && seen.has(uid) && requireExisting) throw new Error("收藏夹包含重复 uid");
        let nextUid = uid && !seen.has(uid) ? uid : createFavoriteUid();
        while (seen.has(nextUid)) nextUid = createFavoriteUid();
        seen.add(nextUid);
        return { ...favorite, uid: nextUid };
    });
}
