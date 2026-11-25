import * as Y from 'yjs';

type Plain = Record<string, unknown>;

export type V1Cell = { r: number; c: number; v: unknown };

/** One v1 sheet as plain values, whatever mix of Yjs types and plain objects stored it. */
export type V1Sheet = {
  /** Position in the v1 sheet array. */
  index: number;
  raw: Plain;
  cells: V1Cell[];
  config: Plain;
  /** `r_c` keyed per-cell maps, with interned validation entries expanded. */
  dataVerification: Record<string, Plain>;
};

export type V1Workbook = {
  sheets: V1Sheet[];
  commentAnchors: Record<string, string>;
  definedNames: Record<string, Plain>;
};

export const v1CommentAnchorsName = (root: string) => `${root}:commentAnchors`;
export const v1DefinedNamesName = (root: string) => `${root}:definedNames`;

const toPlain = (value: unknown): unknown =>
  value instanceof Y.AbstractType ? value.toJSON() : value;

const isObject = (value: unknown): value is Plain =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const parseKey = (key: string): [number, number] | null => {
  const sep = key.lastIndexOf('_');
  if (sep <= 0) return null;
  const r = Number(key.slice(0, sep));
  const c = Number(key.slice(sep + 1));
  return Number.isInteger(r) && Number.isInteger(c) && r >= 0 && c >= 0
    ? [r, c]
    : null;
};

/** Row and column of a keyed entry: the value's own `r`/`c` first, as the v1 full read does. */
const cellPosition = (key: string, value: unknown): [number, number] | null => {
  if (
    isObject(value) &&
    Number.isInteger(value.r) &&
    Number.isInteger(value.c)
  ) {
    return [value.r as number, value.c as number];
  }
  return parseKey(key);
};

export function v1KeyPosition(key: string): [number, number] | null {
  return parseKey(key);
}

export function v1CellPosition(
  key: string,
  value: unknown,
): [number, number] | null {
  return cellPosition(key, value);
}

function readCells(celldata: unknown): V1Cell[] {
  const entries: Array<[string, unknown]> = Array.isArray(celldata)
    ? celldata.map((value, i) => [String(i), value])
    : isObject(celldata)
      ? Object.entries(celldata)
      : [];
  const byKey = new Map<string, V1Cell>();
  for (const [key, entry] of entries) {
    const pos = cellPosition(key, entry);
    if (!pos || !isObject(entry)) continue;
    byKey.set(`${pos[0]}_${pos[1]}`, { r: pos[0], c: pos[1], v: entry.v });
  }
  return [...byKey.values()].sort((a, b) => a.r - b.r || a.c - b.c);
}

function readValidation(raw: Plain): Record<string, Plain> {
  const map = isObject(raw.dataVerification) ? raw.dataVerification : {};
  const defs = Array.isArray(raw.dataVerificationDefs)
    ? raw.dataVerificationDefs
    : [];
  const out: Record<string, Plain> = {};
  for (const [key, entry] of Object.entries(map)) {
    const value = typeof entry === 'number' ? defs[entry] : entry;
    if (isObject(value)) out[key] = value;
  }
  return out;
}

/** One plain v1 sheet object (a stored one, or one an import parsed) as the migration reads it. */
export function readPlainV1Sheet(raw: Plain, index: number): V1Sheet {
  return {
    index,
    raw,
    cells: readCells(raw.celldata),
    config: isObject(raw.config) ? raw.config : {},
    dataVerification: readValidation(raw),
  };
}

/** The v1 workbook stored under `getArray(root)` and its two sibling maps, as plain values. */
export function readV1Workbook(doc: Y.Doc, root: string): V1Workbook {
  const sheets: V1Sheet[] = [];
  if (doc.share.has(root)) {
    doc.getArray<unknown>(root).forEach((item, index) => {
      const raw = toPlain(item);
      if (isObject(raw)) sheets.push(readPlainV1Sheet(raw, index));
    });
  }
  const readMap = (name: string): Plain =>
    doc.share.has(name) ? doc.getMap<unknown>(name).toJSON() : {};
  const anchors: Record<string, string> = {};
  for (const [alias, value] of Object.entries(
    readMap(v1CommentAnchorsName(root)),
  )) {
    if (typeof value === 'string' && value) anchors[alias] = value;
  }
  const names: Record<string, Plain> = {};
  for (const [id, value] of Object.entries(readMap(v1DefinedNamesName(root)))) {
    if (isObject(value)) names[id] = value;
  }
  return { sheets, commentAnchors: anchors, definedNames: names };
}
