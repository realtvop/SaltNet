/**
 * Lossless compact JSON for synced data. Lists and maps of similar objects are stored by column,
 * so field names appear once and similar values sit together, which also compresses better.
 *
 * A table is `{"~": rows, "c": {field: column}}`, where `rows` is the length of a list or the keys
 * of a map. A column is a list of values, a nested table, `{"=": value}` when every row has the
 * same primitive, or `{"?": [rows without the field], "v": column}`.
 */
const PREFIX = "p1";
const TABLE = "~";
const MIN_ROWS = 2;

type JsonObject = Record<string, unknown>;

function isObject(value: unknown): value is JsonObject {
    return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function mapObject(value: JsonObject, map: (item: unknown) => unknown): JsonObject {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, map(item)]));
}

/** JSON with sorted object keys, so equal data always produces the same text. */
export function stableStringify(value: unknown): string {
    return JSON.stringify(value, (_key, item: unknown) =>
        isObject(item)
            ? Object.fromEntries(
                  Object.entries(item).sort(([left], [right]) => (left < right ? -1 : 1))
              )
            : item
    );
}

function packColumn(rows: JsonObject[], field: string): unknown {
    const missing: number[] = [];
    const values: unknown[] = [];
    rows.forEach((row, index) => {
        if (row[field] === undefined) missing.push(index);
        else values.push(row[field]);
    });
    const [first] = values;
    const constant =
        (first === null || typeof first !== "object") && values.every(value => value === first);
    const column = constant ? { "=": first } : packValue(values);
    return missing.length ? { "?": missing, v: column } : column;
}

function packTable(shape: number | string[], rows: JsonObject[]): JsonObject {
    const fields = [
        ...new Set(rows.flatMap(row => Object.keys(row).filter(field => row[field] !== undefined))),
    ];
    return {
        [TABLE]: shape,
        c: Object.fromEntries(fields.map(field => [field, packColumn(rows, field)])),
    };
}

function packValue(value: unknown): unknown {
    if (Array.isArray(value)) {
        return value.length >= MIN_ROWS && value.every(isObject)
            ? packTable(value.length, value)
            : value.map(packValue);
    }
    if (!isObject(value)) return value;
    if (TABLE in value) throw new Error("数据包含保留字段");
    const keys = Object.keys(value).sort();
    const rows = keys.map(key => value[key]);
    return keys.length >= MIN_ROWS && rows.every(isObject)
        ? packTable(keys, rows)
        : mapObject(value, packValue);
}

function unpackColumn(column: unknown, count: number): { missing: Set<number>; values: unknown[] } {
    if (isObject(column) && Array.isArray(column["?"])) {
        const missing = new Set(column["?"] as number[]);
        return { missing, values: unpackColumn(column.v, count - missing.size).values };
    }
    const values =
        isObject(column) && "=" in column
            ? Array.from({ length: count }, () => column["="])
            : unpackValue(column);
    if (!Array.isArray(values) || values.length !== count) throw new Error("云端同步数据格式无效");
    return { missing: new Set(), values };
}

function unpackTable({ [TABLE]: shape, c }: JsonObject): unknown {
    const count = Array.isArray(shape) ? shape.length : Number(shape);
    const rows: [string, unknown][][] = Array.from({ length: count }, () => []);
    for (const [field, column] of Object.entries(c as JsonObject)) {
        const { missing, values } = unpackColumn(column, count);
        let next = 0;
        for (let index = 0; index < count; index += 1) {
            if (!missing.has(index)) rows[index].push([field, values[next++]]);
        }
    }
    const objects = rows.map(row => Object.fromEntries(row));
    return Array.isArray(shape)
        ? Object.fromEntries(shape.map((key: string, index) => [key, objects[index]]))
        : objects;
}

function unpackValue(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(unpackValue);
    if (!isObject(value)) return value;
    return TABLE in value ? unpackTable(value) : mapObject(value, unpackValue);
}

export function encodeBody(value: unknown): string {
    return PREFIX + stableStringify(packValue(value));
}

/** Also reads the plain JSON written before packing. */
export function decodeBody(body: string): unknown {
    return body.startsWith(PREFIX)
        ? unpackValue(JSON.parse(body.slice(PREFIX.length)))
        : JSON.parse(body);
}
