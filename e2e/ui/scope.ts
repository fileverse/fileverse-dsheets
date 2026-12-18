export type Scope = 'cell' | 'range' | 'columns' | 'rows';
export type Span = { r1: number; r2: number; c1: number; c2: number };

const CELL = /^([A-Z]+)([1-9]\d*)$/;
const COLS = /^([A-Z]+):([A-Z]+)$/;
const ROWS = /^([1-9]\d*):([1-9]\d*)$/;

const colIndex = (letters: string) =>
  [...letters].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;

export function scopeOf(ref: string): Scope {
  if (CELL.test(ref)) return 'cell';
  if (COLS.test(ref)) return 'columns';
  if (ROWS.test(ref)) return 'rows';
  const [a, b, ...rest] = ref.split(':');
  if (b !== undefined && !rest.length && CELL.test(a) && CELL.test(b))
    return 'range';
  throw new Error(`Not an A1 reference: ${ref}`);
}

// Whole columns and rows have an open end, so a snapshot can be cut to them.
export function spanOf(ref: string): Span {
  const kind = scopeOf(ref);
  if (kind === 'columns') {
    const [a, b] = ref.split(':').map(colIndex);
    return { r1: 0, r2: Infinity, c1: Math.min(a, b), c2: Math.max(a, b) };
  }
  if (kind === 'rows') {
    const [a, b] = ref.split(':').map((n) => Number(n) - 1);
    return { r1: Math.min(a, b), r2: Math.max(a, b), c1: 0, c2: Infinity };
  }
  const [x, y = x] = ref.split(':').map((cell) => {
    const m = CELL.exec(cell)!;
    return { r: Number(m[2]) - 1, c: colIndex(m[1]) };
  });
  return {
    r1: Math.min(x.r, y.r),
    r2: Math.max(x.r, y.r),
    c1: Math.min(x.c, y.c),
    c2: Math.max(x.c, y.c),
  };
}
