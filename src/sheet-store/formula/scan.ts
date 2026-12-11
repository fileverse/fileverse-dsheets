/** One reference in formula text, with its position in the text. */
export type RefPart = {
  colAbs: boolean;
  letters: string;
  rowAbs: boolean;
  digits: string;
};
export type RefSpan = {
  start: number;
  end: number;
  sheet: string | null;
  a: RefPart;
  b: RefPart | null;
  /** The second part of a range named a tab of its own. */
  bSheet: string | null;
};

const SIMPLE_PREFIX = /^[A-Za-z0-9_À-ʯ]+!/;
const QUOTED_PREFIX = /^'(?:[^']|'')*'!/;
const REF_PART = /^(\$?)([A-Za-z]*)(\$?)([0-9]*)/;
const FUNCTION_NAME = /^[A-Za-z][A-Za-z_0-9.]*(?=\()/;
const IDENTIFIER = /^[A-Za-z_][A-Za-z_0-9]*/;
const NUMBER = /^[0-9]*\.?[0-9]+/;
const ERROR_TOKEN = /^#[A-Z0-9/]+(?:!|\?)?/;
export const SIMPLE_NAME = /^[A-Za-z0-9_À-ʯ]+$/;
const MAX_ROW = 1048576;

/**
 * Whether a part fits the grid: columns up to XFD and rows up to 1,048,576,
 * as in Excel. `Rate2` and `Total2024` are names, not cells.
 */
export function isGridPart(part: RefPart): boolean {
  const letters = part.letters.toUpperCase();
  const colFits =
    letters.length < 3 || (letters.length === 3 && letters <= 'XFD');
  return (
    colFits && (part.digits === '' || parseInt(part.digits, 10) <= MAX_ROW)
  );
}

const WORD_CHAR = /[\p{L}\p{M}\p{N}_$.]/u;

const isBoundary = (s: string, i: number) =>
  i === 0 || !WORD_CHAR.test(s[i - 1]);

function matchPrefix(
  s: string,
  i: number,
  oddNames: string[],
): { name: string; length: number } | null {
  const rest = s.slice(i, i + 256);
  const quoted = QUOTED_PREFIX.exec(rest);
  if (quoted)
    return {
      name: quoted[0].slice(1, -2).replace(/''/g, "'"),
      length: quoted[0].length,
    };
  for (const name of oddNames) {
    if (s.startsWith(`${name}!`, i)) return { name, length: name.length + 1 };
  }
  const simple = SIMPLE_PREFIX.exec(rest);
  if (simple) return { name: simple[0].slice(0, -1), length: simple[0].length };
  return null;
}

function matchRef(
  s: string,
  i: number,
  oddNames: string[],
): { sheet: string | null; part: RefPart; end: number } | null {
  let sheet: string | null = null;
  let j = i;
  const prefix = matchPrefix(s, i, oddNames);
  if (prefix) {
    sheet = prefix.name;
    j += prefix.length;
  }
  const m = REF_PART.exec(s.slice(j, j + 64));
  if (!m || (m[2] === '' && m[4] === '')) return null;
  return {
    sheet,
    part: {
      colAbs: m[1] === '$',
      letters: m[2],
      rowAbs: m[3] === '$',
      digits: m[4],
    },
    end: j + m[0].length,
  };
}

/** Position of the `]` that closes the `[` at `open`, counting nested pairs; `open` itself when none does. */
function closingBracket(s: string, open: number): number {
  let depth = 0;
  for (let j = open; j < s.length; j += 1) {
    if (s[j] === '[') depth += 1;
    else if (s[j] === ']') {
      depth -= 1;
      if (depth === 0) return j;
    }
  }
  return open;
}

/**
 * Every cell, range, whole-row and whole-column reference in `text`, by the
 * same rules the engine's dependency reader uses: string literals, error
 * tokens and structured references are skipped, function names that look
 * like cells (`LOG10(`) are not references, and a bare identifier is a name.
 * `tabNames` lets unquoted tab names with split characters (`Q1-2026!A1`) match.
 */
export function scanReferences(text: string, tabNames: string[]): RefSpan[] {
  const s = text.replace(/[“”]/g, '"').replace(/[‘’]/g, "'");
  const oddNames = tabNames
    .filter((n) => !!n && !SIMPLE_NAME.test(n))
    .sort((x, y) => y.length - x.length);
  const spans: RefSpan[] = [];
  let i = s.startsWith('=') ? 1 : 0;
  while (i < s.length) {
    const ch = s[i];
    if (ch === '"') {
      i += 1;
      while (i < s.length && s[i] !== '"') i += 1;
      i += 1;
      continue;
    }
    if (ch === '#') {
      const e = ERROR_TOKEN.exec(s.slice(i, i + 32));
      i += e ? e[0].length : 1;
      continue;
    }
    if (ch === '[') {
      i = closingBracket(s, i) + 1;
      continue;
    }
    const startsToken =
      (/[A-Za-z0-9_$.'À-ʯ]/.test(ch) ||
        oddNames.some((name) => s.startsWith(name, i))) &&
      (ch === "'" || isBoundary(s, i));
    if (!startsToken) {
      i += 1;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      const numRef = matchRef(s, i, oddNames);
      const isRowRange =
        numRef != null &&
        !numRef.part.letters &&
        /^\s*:/.test(s.slice(numRef.end, numRef.end + 8));
      if (!isRowRange && numRef?.sheet == null) {
        const n = NUMBER.exec(s.slice(i, i + 40));
        i += n ? n[0].length : 1;
        continue;
      }
    }
    const prefix = matchPrefix(s, i, oddNames);
    if (!prefix && ch === "'") {
      const close = s.indexOf("'", i + 1);
      i = close === -1 ? s.length : close + 1;
      continue;
    }
    if (!prefix) {
      const fn = FUNCTION_NAME.exec(s.slice(i, i + 64));
      if (fn) {
        i += fn[0].length;
        continue;
      }
      const ident = IDENTIFIER.exec(s.slice(i, i + 64));
      if (ident && !/^[A-Za-z]+[0-9]*$/.test(ident[0])) {
        i += ident[0].length;
        continue;
      }
    }
    const ref = matchRef(s, i, oddNames);
    if (!ref) {
      i += 1;
      continue;
    }
    if (ref.sheet === null && !isGridPart(ref.part)) {
      i = ref.end;
      continue;
    }
    const after = /^\s*:\s*/.exec(s.slice(ref.end, ref.end + 64));
    if (after) {
      const second = matchRef(s, ref.end + after[0].length, oddNames);
      if (second) {
        spans.push({
          start: i,
          end: second.end,
          sheet: ref.sheet,
          a: ref.part,
          b: second.part,
          bSheet: second.sheet,
        });
        i = second.end;
        continue;
      }
    }
    const isCell =
      ref.part.letters !== '' &&
      ref.part.digits !== '' &&
      parseInt(ref.part.digits, 10) >= 1;
    if (isCell || ref.sheet !== null) {
      spans.push({
        start: i,
        end: ref.end,
        sheet: ref.sheet,
        a: ref.part,
        b: null,
        bSheet: null,
      });
    }
    i = ref.end;
  }
  return spans;
}
