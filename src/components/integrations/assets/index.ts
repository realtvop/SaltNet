/**
 * 统一的 ID 格式化函数
 * @param id - 原始 ID
 * @param length - 目标长度（默认 5）
 * @returns 格式化后的 ID 字符串
 */
export function padId(id: number, length: number = 6): string {
    return "0".repeat(Math.max(length - id.toString().length, 0)) + id;
}

const COVER_ORIGIN = "https://meta.salt.realtvop.top";
const COVER_URL = /^https:\/\/meta\.salt\.realtvop\.top\/covers\/\d{6}\.png(?:[?#]|$)/;

/**
 * 获取歌曲封面图片 URL
 * @param id - 歌曲 ID
 * @returns 封面图片 URL
 */
export function getCoverURL(id: number): string {
    return `${COVER_ORIGIN}/covers/${padId(id % 1e4)}.png`;
}

/**
 * 判断地址是否为 getCoverURL 返回的歌曲封面
 * @param url - 图片地址
 */
export function isCoverURL(url: string): boolean {
    return COVER_URL.test(url);
}

const COLLECTION_IMAGE_ORIGIN = "https://collectionimg.maimai.realtvop.top";
const LXNS_ASSET_ORIGIN = "https://assets2.lxns.net";
const LXNS_COLLECTION_PATH = /^\/maimai\/(?:icon|plate|frame)\/\d+\.png$/;

/**
 * 收藏品类型到路径的映射
 */
const COLLECTION_TYPE_PATH: Record<string, string> = {
    icon: "icon",
    plate: "plate",
    frame: "frame",
    character: "character",
    partner: "partner",
    map: "map",
};

/** 落雪提供图片的收藏品类型；旅行伙伴和搭档只在自己的图床上有 */
const LXNS_COLLECTION_TYPES = new Set(["icon", "plate", "frame"]);

/**
 * 获取收藏品图片 URL
 *
 * 头像、姓名框和背景用落雪的地址。Service worker 把它们存在原图床地址下，沿用已有缓存，
 * 并与歌曲封面共用请求队列，落雪失败时再请求原图床。
 * @param type - 收藏品类型（icon, plate, frame, character, partner），或地图区域横幅 map
 * @param id - 收藏品 ID
 * @returns 收藏品图片 URL，如果类型无效则返回空字符串
 */
export function getCollectionImageURL(type: string, id: number): string {
    const path = COLLECTION_TYPE_PATH[type.toLowerCase()];
    if (!path) return "";

    if (LXNS_COLLECTION_TYPES.has(path)) {
        return `${LXNS_ASSET_ORIGIN}/maimai/${path}/${id}.png`;
    }
    return `${COLLECTION_IMAGE_ORIGIN}/${path}/${padId(id, 6)}.png`;
}

/**
 * 判断地址是否为 getCollectionImageURL 返回的落雪收藏品图片
 * @param url - 图片地址
 */
export function isLXNSCollectionImageURL(url: string): boolean {
    const parsed = URL.canParse(url) ? new URL(url) : undefined;
    return parsed?.origin === LXNS_ASSET_ORIGIN && LXNS_COLLECTION_PATH.test(parsed.pathname);
}
