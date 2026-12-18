import type { User } from "./type";

/** What the users page's profile card shows: the in-game name, rating and equipped collections. */
export interface ProfileCardData {
    name: string;
    rating: number;
    iconId: number;
    plateId: number;
    titleId: number;
    frameId: number;
}

function isCollectionId(value: unknown): value is number {
    return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

/**
 * The profile card data of a user, or null when any piece is missing: a game sync stores the
 * equipped icon, plate, title and frame, and a user synced only from other sources has none.
 */
export function getProfileCardData(user: User | undefined): ProfileCardData | null {
    const data = user?.data;
    const info = data?.info;
    const name = data?.name?.trim();
    if (!name || typeof data?.rating !== "number" || !Number.isFinite(data.rating)) return null;
    if (!info) return null;

    const { iconId, nameplateId, trophyId, frameId } = info;
    if (
        !isCollectionId(iconId) ||
        !isCollectionId(nameplateId) ||
        !isCollectionId(trophyId) ||
        !isCollectionId(frameId)
    ) {
        return null;
    }

    return {
        name,
        rating: data.rating,
        iconId,
        plateId: nameplateId,
        titleId: trophyId,
        frameId,
    };
}
