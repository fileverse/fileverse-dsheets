// A typed percentage, read the way Google Sheets reads it (docs/parity run 042,
// entry.percentage.*, TEC-3504).
//
//   50%      0.5      "50%"      0%
//   0.5%     0.005    "0.50%"    0.00%   decimals typed: at least two shown
//   -0%      0        "0%"       0%
//   (10%)    -0.1     "-10%"     0%      parentheses are a minus
//   1e2%     1        "1.00E+00" 0.00E+00 an exponent is a scientific number
//   50 %     text, not a percentage: no space is allowed before the sign

export type TypedPercent = {
  /** The stored number: 50% is 0.5. */
  v: number;
  /** The shown text. */
  m: string;
  /** The number format. */
  fa: string;
};

const NUMBER = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i;

const scientific = (v: number): string => {
  const [mantissa, exp] = v.toExponential(2).split('e');
  const sign = exp.startsWith('-') ? '-' : '+';
  return `${mantissa}E${sign}${exp.replace(/^[+-]/, '').padStart(2, '0')}`;
};

export function parseTypedPercent(text: string): TypedPercent | null {
  let s = text.trim();
  if (!s.endsWith('%') && !s.endsWith('%)')) return null;
  let negate = false;
  const paren = /^\((.*)\)$/.exec(s);
  if (paren) {
    negate = true;
    [, s] = paren;
  }
  if (!s.endsWith('%')) return null;
  const typed = s.slice(0, -1);
  if (!NUMBER.test(typed)) return null;

  let n = Number(typed);
  if (negate) n = -n;
  if (!Number.isFinite(n)) return null;
  // -0 is 0.
  if (n === 0) n = 0;
  const v = Number((n / 100).toPrecision(15));

  if (/e/i.test(typed)) {
    return { v, m: scientific(v), fa: '0.00E+00' };
  }
  const dot = typed.indexOf('.');
  if (dot === -1) return { v, m: `${n}%`, fa: '0%' };
  const digits = Math.max(2, typed.length - dot - 1);
  return { v, m: `${n.toFixed(digits)}%`, fa: `0.${'0'.repeat(digits)}%` };
}

/** `50 %`: digits, a space, then the sign. Google keeps it as text. */
export const isSpacedPercentText = (text: string): boolean =>
  /^[+-]?[\d.,]+\s+%$/.test(text.trim());

/** What the editor shows for a percent cell: 0.005 is 0.5%, not 0.50%. */
export const percentEditorText = (v: number): string =>
  `${Number((v * 100).toPrecision(12))}%`;
