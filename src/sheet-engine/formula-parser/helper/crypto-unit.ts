/**
 * The crypto unit of a formula result. A unit is carried only when the result
 * is itself an amount: arithmetic over references, and the functions below.
 */

export type CryptoUnit = { denomination: string; decimals: number };

/** What one reference read: a unit, two units in one range, or a plain value. */
export type CryptoRead = CryptoUnit | 'mixed' | null;

const SHOWN_AMOUNT = /^\s*(-?\d[\d,]*(?:\.(\d+))?)\s+(ETH|SOL|BTC)\s*$/;

/** The amount a cell shows ("9.00 ETH"), or null for any other text. */
export function parseCryptoShown(
  shown: unknown,
): (CryptoUnit & { amount: number }) | null {
  if (typeof shown !== 'string') return null;
  const match = SHOWN_AMOUNT.exec(shown);
  if (!match) return null;
  return {
    amount: Number(match[1].replace(/,/g, '')),
    denomination: match[3],
    decimals: match[2]?.length ?? 0,
  };
}

/** A result never shows fewer, so a division does not round to zero. */
const MIN_DECIMALS = 2;

/** Functions that add their arguments up to another amount. */
const COMBINING = new Set(['SUM', 'AVERAGE', 'MIN', 'MAX']);
/** Functions whose result is their first argument, reshaped. */
const FIRST_ARGUMENT = new Set(['ABS', 'ROUND', 'ROUNDUP', 'ROUNDDOWN']);

const SHEET = String.raw`(?:(?:'(?:[^']|'')+'|[^\s'"!()+\-*/,;:&=<>^%]+)!)?`;
const CELL = String.raw`\$?[A-Za-z]+\$?\d+`;
const TOKENS: [kind: 'space' | 'ref' | 'number' | 'name' | 'op', RegExp][] = [
  ['space', /\s+/y],
  [
    'ref',
    new RegExp(
      `${SHEET}(?:${CELL}(?::${CELL})?|\\$?[A-Za-z]+:\\$?[A-Za-z]+|\\$?\\d+:\\$?\\d+)(?![\\w(!])`,
      'y',
    ),
  ],
  ['number', /(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/y],
  ['name', /[A-Za-z_\u0080-￿][\w.\u0080-￿]*/y],
  ['op', /[+\-*/(),;%]/y],
];

type Token = { kind: 'ref' | 'number' | 'name' | 'op'; text: string };

/** Null when the formula holds anything that cannot yield an amount. */
function tokenize(expression: string): Token[] | null {
  const tokens: Token[] = [];
  let at = 0;
  while (at < expression.length) {
    const found = TOKENS.find(([, pattern]) => {
      pattern.lastIndex = at;
      return pattern.test(expression);
    });
    if (!found) return null;
    const [kind, pattern] = found;
    if (kind !== 'space')
      tokens.push({ kind, text: expression.slice(at, pattern.lastIndex) });
    at = pattern.lastIndex;
  }
  return tokens;
}

const NO_AMOUNT = Symbol('no amount');

/** The unit of two amounts added together. */
function combine(a: CryptoUnit | null, b: CryptoUnit | null) {
  if (!a) return b;
  if (!b) return a;
  if (a.denomination !== b.denomination) throw NO_AMOUNT;
  return {
    denomination: a.denomination,
    decimals: Math.max(a.decimals, b.decimals),
  };
}

/**
 * `reads` holds what each reference or name read, in the order the parser
 * evaluated them, which is the order they appear in the formula.
 */
export function cryptoResultUnit(
  expression: string,
  reads: CryptoRead[],
): CryptoUnit | null {
  if (!reads.some(Boolean)) return null;
  const tokens = tokenize(expression);
  if (!tokens) return null;
  let at = 0;
  let used = 0;

  const accept = (...ops: string[]) => {
    const token = tokens[at];
    if (token?.kind !== 'op' || !ops.includes(token.text)) return null;
    at += 1;
    return token.text;
  };
  const expect = (op: string) => {
    if (!accept(op)) throw NO_AMOUNT;
  };
  const read = () => {
    if (used >= reads.length) throw NO_AMOUNT;
    const unit = reads[used++];
    if (unit === 'mixed') throw NO_AMOUNT;
    return unit;
  };

  const sum = (): CryptoUnit | null => {
    let unit = product();
    while (accept('+', '-')) unit = combine(unit, product());
    return unit;
  };

  const product = (): CryptoUnit | null => {
    let unit = factor();
    for (let op = accept('*', '/'); op; op = accept('*', '/')) {
      const other = factor();
      if (!other) continue;
      if (op === '*') {
        if (unit) throw NO_AMOUNT;
        unit = other;
      } else {
        // An amount over an amount of the same unit is a plain ratio.
        if (unit?.denomination !== other.denomination) throw NO_AMOUNT;
        unit = null;
      }
    }
    return unit;
  };

  const factor = (): CryptoUnit | null => {
    while (accept('+', '-'));
    const unit = primary();
    while (accept('%'));
    return unit;
  };

  const call = (name: string): CryptoUnit | null => {
    const combining = COMBINING.has(name);
    if (!combining && !FIRST_ARGUMENT.has(name)) throw NO_AMOUNT;
    let unit = sum();
    while (accept(',', ';')) {
      const next = sum();
      if (combining) unit = combine(unit, next);
    }
    expect(')');
    return unit;
  };

  const primary = (): CryptoUnit | null => {
    if (accept('(')) {
      const unit = sum();
      expect(')');
      return unit;
    }
    const token = tokens[at++];
    if (token?.kind === 'number') return null;
    if (token?.kind === 'ref') return read();
    if (token?.kind === 'name')
      return accept('(') ? call(token.text.toUpperCase()) : read();
    throw NO_AMOUNT;
  };

  try {
    const unit = sum();
    if (!unit || at !== tokens.length || used !== reads.length) return null;
    return {
      denomination: unit.denomination,
      decimals: Math.max(unit.decimals, MIN_DECIMALS),
    };
  } catch (error) {
    if (error === NO_AMOUNT) return null;
    throw error;
  }
}
