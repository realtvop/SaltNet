import {
    createMusicSearchIndex,
    createMusicSearchQuery,
    normalizeMusicSearchText,
} from "../music/search";

const nameIndexes = new Map<string, string[]>();
const plainIndexes = new Map<string, string[]>();

/**
 * Every normalized text a name can be found by, as song titles are: the name, its
 * simplified-Chinese form, its pinyin and pinyin initials, and its romaji. Cached by name, since
 * the lists are filtered again at each keystroke.
 */
export function getNameSearchIndex(name: string): string[] {
    let index = nameIndexes.get(name);
    if (!index) {
        index = createMusicSearchIndex([name]);
        nameIndexes.set(name, index);
    }
    return index;
}

/** A longer text, such as a description, normalized only: without pinyin or romaji. */
function getPlainSearchIndex(text: string): string[] {
    let index = plainIndexes.get(text);
    if (!index) {
        index = text ? [normalizeMusicSearchText(text)] : [];
        plainIndexes.set(text, index);
    }
    return index;
}

export interface TextSearch {
    /** Whether one of the names matches, by its text, pinyin or romaji. */
    matchesName: (...names: readonly (string | undefined)[]) => boolean;
    /** Whether one of the texts contains the query, ignoring case, spaces and punctuation. */
    matchesText: (...texts: readonly (string | undefined)[]) => boolean;
}

/**
 * A matcher for one query. A query of only spaces and punctuation, which normalizes to nothing,
 * is matched as it was typed, ignoring case.
 */
export function createTextSearch(query: string): TextSearch {
    const variants = createMusicSearchQuery(query);
    const contains = (index: readonly string[]) =>
        index.some(text => variants.some(variant => text.includes(variant)));

    if (!variants.length) {
        const needle = query.trim().toLowerCase();
        const raw = (...texts: readonly (string | undefined)[]) =>
            texts.some(text => !!text && text.toLowerCase().includes(needle));
        return { matchesName: raw, matchesText: raw };
    }

    return {
        matchesName: (...names) => names.some(name => !!name && contains(getNameSearchIndex(name))),
        matchesText: (...texts) =>
            texts.some(text => !!text && contains(getPlainSearchIndex(text))),
    };
}
