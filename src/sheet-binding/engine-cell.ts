import isEqual from 'lodash/isEqual';
import {
  V1_STYLE_KEYS,
  toA1,
  toStoredFormula,
  type CellContent,
  type CellResult,
  type FormulaResolver,
  type Json,
  type TabId,
} from '../sheet-store';

type Plain = Record<string, unknown>;

const STYLE_KEYS: ReadonlySet<string> = new Set(V1_STYLE_KEYS);
/** Cell keys the engine derives from other store data (merges, links, comments, errors). */
export const DERIVED_KEYS: ReadonlySet<string> = new Set([
  'mc',
  'hl',
  'ps',
  'error',
]);

/** An engine cell split the way the store keeps it, with formulas still as A1 text in `f`. */
export type EngineParts = {
  content: Plain | null;
  result: CellResult | null;
  format: Record<string, Json>;
};

const hasValue = (content: Plain) =>
  (content.v != null && content.v !== '') ||
  (typeof content.m === 'string' && content.m.length > 0);

export const isFormula = (content: Plain | null): boolean =>
  typeof content?.f === 'string' && content.f.length > 0;

const typeOf = (content: Plain | null) => (content?.ct as Plain | undefined)?.t;

/** A formula as the engine keeps it (A1 text in `f`) or as the store keeps it (tokens in `fx`). */
const anyFormula = (content: Plain | null): boolean =>
  isFormula(content) || content?.fx != null;

/**
 * The content without what an evaluation fills in its number format: the type
 * letter (`ct.t`), and the General format it gives a cell that has none.
 */
const withoutEvaluated = (content: Plain | null): Plain | null => {
  if (!content?.ct) return content;
  const { ct, ...rest } = content;
  const format = { ...(ct as Plain) };
  delete format.t;
  if (format.fa === 'General' || format.fa === '') delete format.fa;
  return Object.keys(format).length > 0 ? { ...rest, ct: format } : rest;
};

/**
 * Two contents are the same edit. A formula's type letter (`ct.t`) is set by
 * each evaluation, like its result, and an evaluation gives a formula without
 * a number format the General one, so neither counts when both are formulas.
 */
export const sameContent = (a: Plain | null, b: Plain | null): boolean =>
  anyFormula(a) && anyFormula(b)
    ? isEqual(withoutEvaluated(a), withoutEvaluated(b))
    : isEqual(a, b);

/** `incoming` formula content with the type letter the engine's own evaluation gave the cell. */
export function keepType(
  incoming: Plain | null,
  current: Plain | null,
): Plain | null {
  const t = typeOf(current);
  if (!isFormula(incoming) || !isFormula(current) || t === undefined)
    return incoming;
  return { ...incoming!, ct: { ...(incoming!.ct as Plain), t } };
}

const isThenable = (value: unknown) =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as { then?: unknown }).then === 'function';

/**
 * The result of a formula whose value waits on a fetch (a promise): what the
 * cell shows, as the value too, since the store compares results by value.
 * Nothing while it shows the promise itself.
 */
function pendingResult(content: Plain): CellResult {
  const shown = content.m;
  if (shown == null || shown === String(content.v)) return { v: null };
  return { v: shown as string | number, m: shown as string | number };
}

export function engineParts(cell: unknown): EngineParts {
  if (cell == null || cell === '')
    return { content: null, result: null, format: {} };
  if (typeof cell !== 'object')
    return { content: { v: cell }, result: null, format: {} };
  const content: Plain = {};
  const format: Record<string, Json> = {};
  for (const [key, value] of Object.entries(cell as Plain)) {
    if (value === undefined || value === null || DERIVED_KEYS.has(key))
      continue;
    if (STYLE_KEYS.has(key)) format[key] = value as Json;
    else content[key] = value;
  }
  if (isFormula(content)) {
    let result: CellResult;
    if (isThenable(content.v)) result = pendingResult(content);
    else {
      result = { v: (content.v ?? null) as CellResult['v'] };
      if (content.m != null) result.m = content.m as string | number;
    }
    delete content.v;
    delete content.m;
    return { content, result, format };
  }
  delete content.f;
  const meaningful =
    Object.keys(content).some((k) => k !== 'v' && k !== 'm') ||
    hasValue(content);
  return { content: meaningful ? content : null, result: null, format };
}

/** Two engine cells hold the same content and format; a formula's result and what its evaluation fills do not count. */
export function sameStoredParts(a: unknown, b: unknown): boolean {
  const left = engineParts(a);
  const right = engineParts(b);
  return (
    isEqual(left.format, right.format) &&
    sameContent(left.content, right.content)
  );
}

export function joinParts({
  content,
  result,
  format,
}: EngineParts): Plain | null {
  if (!content && Object.keys(format).length === 0) return null;
  const cell: Plain = { ...format, ...content };
  if (isFormula(content) && result) {
    cell.v = result.v;
    if (result.m !== undefined) cell.m = result.m;
  }
  return cell;
}

/** Engine content as the store keeps it: a formula becomes tokens when it round-trips, else stays as text. */
export function toStoreContent(
  content: Plain,
  tab: TabId,
  resolver: FormulaResolver,
): CellContent {
  if (!isFormula(content)) return content as CellContent;
  const fx = toStoredFormula(content.f as string, tab, resolver);
  if (!fx) return content as CellContent;
  const rest = { ...content };
  delete rest.f;
  return { ...rest, fx } as CellContent;
}

export function toEngineContent(
  content: CellContent,
  tab: TabId,
  resolver: FormulaResolver,
): Plain {
  if (!content.fx) return { ...content };
  const { fx, ...rest } = content;
  return { ...rest, f: toA1(fx, tab, resolver) };
}

/**
 * `joined` with the derived keys of the engine cell it replaces, or null when
 * both are empty. An evaluation error belongs to the old content, so it is
 * kept only when the content stays the same.
 */
export function withDerived(
  current: unknown,
  joined: Plain | null,
  contentChanged: boolean,
): Plain | null {
  const derived: Plain = {};
  if (current && typeof current === 'object')
    for (const key of DERIVED_KEYS) {
      const value = (current as Plain)[key];
      if (value != null && !(key === 'error' && contentChanged))
        derived[key] = value;
    }
  if (!joined && Object.keys(derived).length === 0) return null;
  return { ...derived, ...joined };
}
