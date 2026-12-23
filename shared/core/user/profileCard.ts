import type { User } from "./type";
import { CollectionKind } from "../collection/type";

/** What the users page's profile card shows: the in-game name, rating and equipped collections. */
export interface ProfileCardData {
    name: string;
    rating: number;
    iconId: number;
    plateId: number;
    titleId: number;
    frameId: number;
}

/** The equipped kinds the card shows. */
export type ProfileCardKind =
    | CollectionKind.Icon
    | CollectionKind.Plate
    | CollectionKind.Title
    | CollectionKind.Frame;

export interface ProfileCardOptions {
    /**
     * A number in [0, 1) for each kind, used when that kind is equipped as random. Defaults to
     * one derived from the user and the time of their last sync, so the same data always shows
     * the same picks and only a new sync can change them.
     */
    random?: (kind: ProfileCardKind) => number;
    /** Whether a collection can be shown; a random pick only draws from those that can. */
    isKnown?: (kind: ProfileCardKind, id: number) => boolean;
}

/** Equipped ids that stand for a random pick instead of a collection. */
export const RANDOM_FROM_ALL = 2;
export const RANDOM_FROM_FAVORITES = 3;
/** What the game equips when a pick from the favorites has nothing to draw from. */
const DEFAULT_ID = 1;
/** An icon the game never picks at random. */
const UNPICKED_ICON = 10;

/** A number in [0, 1) that depends only on the text (32-bit FNV-1a). */
function hashToUnit(text: string): number {
    let hash = 2166136261;
    for (let index = 0; index < text.length; index++) {
        hash ^= text.charCodeAt(index);
        hash = Math.imul(hash, 16777619) >>> 0;
    }
    return hash / 2 ** 32;
}

function syncedDraw(user: User, kind: ProfileCardKind): number {
    const identity = user.uid ?? user.inGame.id ?? user.data.name ?? "";
    return hashToUnit(`${identity}:${user.data.updateTime ?? ""}:${kind}`);
}

function isCollectionId(value: unknown): value is number {
    return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

/**
 * The collection to show for an equipped id. Random ids draw one from the owned collections
 * of that kind, or from the favorites among them, the way the game does each time the player
 * logs in, but once per sync rather than once per login. Returns null when the lists a draw needs were never synced.
 */
function resolveEquipped(
    user: User,
    kind: ProfileCardKind,
    id: number,
    options: ProfileCardOptions
): number | null {
    if (id !== RANDOM_FROM_ALL && id !== RANDOM_FROM_FAVORITES) return id;

    const items = user.data.items?.[kind];
    if (!Array.isArray(items)) return null;
    const owned = new Set(items.map(item => item.itemId));

    let candidates: number[];
    if (id === RANDOM_FROM_ALL) {
        candidates = [...owned];
    } else {
        const favorites = user.data.favorites?.[kind];
        if (!Array.isArray(favorites)) return null;
        candidates = favorites.filter(favorite => owned.has(favorite));
    }

    const pool = candidates.filter(
        candidate =>
            isCollectionId(candidate) &&
            candidate !== RANDOM_FROM_ALL &&
            candidate !== RANDOM_FROM_FAVORITES &&
            !(kind === CollectionKind.Icon && candidate === UNPICKED_ICON) &&
            (options.isKnown?.(kind, candidate) ?? true)
    );
    if (!pool.length) return DEFAULT_ID;

    const random = options.random?.(kind) ?? syncedDraw(user, kind);
    return pool[Math.min(Math.floor(random * pool.length), pool.length - 1)];
}

/**
 * The profile card data of a user, or null when any piece is missing: a game sync stores the
 * equipped icon, plate, title and frame, and a user synced only from other sources has none.
 * Collections equipped as random are drawn as the game would draw them.
 */
export function getProfileCardData(
    user: User | undefined,
    options: ProfileCardOptions = {}
): ProfileCardData | null {
    const data = user?.data;
    const info = data?.info;
    const name = data?.name?.trim();
    if (!user || !name || typeof data?.rating !== "number" || !Number.isFinite(data.rating))
        return null;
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

    const icon = resolveEquipped(user, CollectionKind.Icon, iconId, options);
    const plate = resolveEquipped(user, CollectionKind.Plate, nameplateId, options);
    const title = resolveEquipped(user, CollectionKind.Title, trophyId, options);
    const frame = resolveEquipped(user, CollectionKind.Frame, frameId, options);
    if (icon === null || plate === null || title === null || frame === null) return null;

    return {
        name,
        rating: data.rating,
        iconId: icon,
        plateId: plate,
        titleId: title,
        frameId: frame,
    };
}
