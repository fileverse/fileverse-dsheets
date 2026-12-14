import type { Axis, AxisPoint, RefToken, StoredFormula, TabId } from '../types';
import { isGridPart, scanReferences, type RefPart, type RefSpan } from './scan';
import { sheetNameNeedsQuotes } from './tab-name';

/** Positions and names the converter needs, as the caller sees them now. */
export type FormulaResolver = {
  tabIdByName(name: string): TabId | null;
  tabNameById(id: TabId): string | null;
  tabNames(): string[];
  idAt(tab: TabId, axis: Axis, index: number): string | null;
  /** Display position of a row or column ID, or -1 when it is not shown. */
  indexOf(tab: TabId, axis: Axis, id: string): number;
};

const REF_ERROR = '#REF!';

export const columnIndex = (letters: string): number => {
  let result = 0;
  const upper = letters.toUpperCase();
  for (let i = 0; i < upper.length; i += 1)
    result = result * 26 + (upper.charCodeAt(i) - 64);
  return result - 1;
};

export const columnLetters = (index: number): string => {
  let n = index + 1;
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
};

export const quoteTabName = (name: string) =>
  sheetNameNeedsQuotes(name) ? `'${name.replace(/'/g, "''")}'` : name;

const dollar = (flag: boolean | 1 | undefined) => (flag ? '$' : '');

function canonicalPart(part: RefPart): string {
  const col = part.letters
    ? `${dollar(part.colAbs)}${part.letters.toUpperCase()}`
    : '';
  const row = part.digits
    ? `${dollar(part.rowAbs)}${parseInt(part.digits, 10)}`
    : '';
  return col + row;
}

/** The text a correct conversion of `span` must render back to. */
function canonicalSpan(span: RefSpan): string {
  const prefix = span.sheet === null ? '' : `${quoteTabName(span.sheet)}!`;
  return (
    prefix + canonicalPart(span.a) + (span.b ? `:${canonicalPart(span.b)}` : '')
  );
}

type Shape = 'cell' | 'range' | 'rows' | 'cols';

function shapeOf(span: RefSpan): Shape | null {
  const full = (p: RefPart) => p.letters !== '' && p.digits !== '';
  const colOnly = (p: RefPart) => p.letters !== '' && p.digits === '';
  const rowOnly = (p: RefPart) => p.letters === '' && p.digits !== '';
  if (span.bSheet !== null) return null;
  if (!isGridPart(span.a) || (span.b && !isGridPart(span.b))) return null;
  if (!span.b) return full(span.a) ? 'cell' : null;
  if (full(span.a) && full(span.b)) return 'range';
  if (colOnly(span.a) && colOnly(span.b)) return 'cols';
  if (rowOnly(span.a) && rowOnly(span.b)) return 'rows';
  return null;
}

function tokenFor(
  span: RefSpan,
  formulaTab: TabId,
  resolver: FormulaResolver,
): RefToken | null {
  const shape = shapeOf(span);
  if (!shape) return null;
  let target = formulaTab;
  if (span.sheet !== null) {
    const id = resolver.tabIdByName(span.sheet);
    if (id === null) return null;
    target = id;
  }
  const point = (axis: Axis, index: number): AxisPoint => {
    if (index < 0) return index;
    return resolver.idAt(target, axis, index) ?? index;
  };
  const row = (p: RefPart) => point('rows', parseInt(p.digits, 10) - 1);
  const col = (p: RefPart) => point('cols', columnIndex(p.letters));
  const tab = span.sheet !== null ? { tab: target } : {};
  const flag = (on: boolean) => (on ? (1 as const) : undefined);
  const b = span.b!;
  let token: RefToken;
  switch (shape) {
    case 'cell':
      token = {
        t: 'cell',
        ...tab,
        r: row(span.a),
        c: col(span.a),
        ar: flag(span.a.rowAbs),
        ac: flag(span.a.colAbs),
      };
      break;
    case 'range':
      token = {
        t: 'range',
        ...tab,
        r1: row(span.a),
        c1: col(span.a),
        r2: row(b),
        c2: col(b),
        ar1: flag(span.a.rowAbs),
        ac1: flag(span.a.colAbs),
        ar2: flag(b.rowAbs),
        ac2: flag(b.colAbs),
      };
      break;
    case 'rows':
      token = {
        t: 'rows',
        ...tab,
        r1: row(span.a),
        r2: row(b),
        ar1: flag(span.a.rowAbs),
        ar2: flag(b.rowAbs),
      };
      break;
    case 'cols':
      token = {
        t: 'cols',
        ...tab,
        c1: col(span.a),
        c2: col(b),
        ac1: flag(span.a.colAbs),
        ac2: flag(b.colAbs),
      };
      break;
  }
  return JSON.parse(JSON.stringify(token)) as RefToken;
}

/** A1 text of one token, or `#REF!` when its tab, row or column is gone. */
export function renderToken(
  token: RefToken,
  formulaTab: TabId,
  resolver: FormulaResolver,
): string {
  if (token.t === 'ref-error') return REF_ERROR;
  const target = token.tab ?? formulaTab;
  let prefix = '';
  if (token.tab !== undefined) {
    const name = resolver.tabNameById(token.tab);
    if (name === null) return REF_ERROR;
    prefix = `${quoteTabName(name)}!`;
  }
  const index = (axis: Axis, p: AxisPoint) =>
    typeof p === 'number' ? p : resolver.indexOf(target, axis, p);
  const rowText = (p: AxisPoint, abs?: 1) => {
    const i = index('rows', p);
    return i < 0 ? null : `${dollar(abs)}${i + 1}`;
  };
  const colText = (p: AxisPoint, abs?: 1) => {
    const i = index('cols', p);
    return i < 0 ? null : `${dollar(abs)}${columnLetters(i)}`;
  };
  const join = (...parts: Array<string | null>) =>
    parts.some((p) => p === null) ? null : parts.join('');
  let body: string | null;
  switch (token.t) {
    case 'cell':
      body = join(colText(token.c, token.ac), rowText(token.r, token.ar));
      break;
    case 'range':
      body = join(
        colText(token.c1, token.ac1),
        rowText(token.r1, token.ar1),
        ':',
        colText(token.c2, token.ac2),
        rowText(token.r2, token.ar2),
      );
      break;
    case 'rows':
      body = join(
        rowText(token.r1, token.ar1),
        ':',
        rowText(token.r2, token.ar2),
      );
      break;
    case 'cols':
      body = join(
        colText(token.c1, token.ac1),
        ':',
        colText(token.c2, token.ac2),
      );
      break;
  }
  return body === null ? REF_ERROR : prefix + body;
}

/**
 * Formula text as tokens, or null when it must be stored as A1 text: an
 * unknown tab, a reference shape the store does not model, or a token that
 * does not render back to the reference it came from.
 */
export function toStoredFormula(
  text: string,
  formulaTab: TabId,
  resolver: FormulaResolver,
): StoredFormula | null {
  const spans = scanReferences(text, resolver.tabNames());
  const s: Array<string | number> = [];
  const refs: RefToken[] = [];
  let at = 0;
  for (const span of spans) {
    const token = tokenFor(span, formulaTab, resolver);
    if (
      !token ||
      renderToken(token, formulaTab, resolver) !== canonicalSpan(span)
    )
      return null;
    if (span.start > at) s.push(text.slice(at, span.start));
    s.push(refs.length);
    refs.push(token);
    at = span.end;
  }
  if (at < text.length) s.push(text.slice(at));
  return { s, refs };
}

export function toA1(
  stored: StoredFormula,
  formulaTab: TabId,
  resolver: FormulaResolver,
): string {
  return stored.s
    .map((part) =>
      typeof part === 'number'
        ? renderToken(stored.refs[part], formulaTab, resolver)
        : part,
    )
    .join('');
}

/** Resolver over plain order lists, for tests, migration and readers. */
export function resolverFromOrders(
  tabs: Array<{ id: TabId; name: string; rows: string[]; cols: string[] }>,
): FormulaResolver {
  const byId = new Map(
    tabs.map((t) => [
      t.id,
      {
        ...t,
        rowIndex: new Map(t.rows.map((id, i) => [id, i])),
        colIndex: new Map(t.cols.map((id, i) => [id, i])),
      },
    ]),
  );
  return {
    tabIdByName: (name) => tabs.find((t) => t.name === name)?.id ?? null,
    tabNameById: (id) => byId.get(id)?.name ?? null,
    tabNames: () => tabs.map((t) => t.name),
    idAt: (tab, axis, index) => {
      const t = byId.get(tab);
      return (axis === 'rows' ? t?.rows : t?.cols)?.[index] ?? null;
    },
    indexOf: (tab, axis, id) => {
      const t = byId.get(tab);
      return (axis === 'rows' ? t?.rowIndex : t?.colIndex)?.get(id) ?? -1;
    },
  };
}
