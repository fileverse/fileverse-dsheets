import type {
  OrderChange,
  RefToken,
  StoredFormula,
  TabId,
} from '../sheet-store';
import type { IndexedFormula } from './formula-index';

/**
 * Functions whose result can change though the cells a formula reads do not:
 * they use positions, hidden rows, formula text or the time. INDEX is listed
 * because the engine's recalculation pass can leave it out when a cell it
 * reads is computed again, so computing the formula itself brings it up to
 * date.
 * ROWS and COLUMNS are listed because the engine's own delete can leave them
 * an error on a single cell, which computing them again clears.
 */
const POSITIONAL =
  /(^|[^A-Za-z0-9_.])(ROW|ROWS|COLUMN|COLUMNS|INDEX|INDIRECT|OFFSET|CELL|INFO|FORMULATEXT|SHEET|SHEETS|SUBTOTAL|AGGREGATE|RAND|RANDBETWEEN|RANDARRAY|NOW|TODAY)\s*\(/i;

/**
 * Whether a formula's text between its references holds only functions,
 * constants and operators. A defined name, or anything else naming cells the
 * references do not, makes it false.
 */
function readsOnlyReferences({ s }: StoredFormula): boolean {
  const text = s
    .map((part) => (typeof part === 'string' ? part : ' '))
    .join('')
    .replace(/"(?:[^"]|"")*"/g, ' ');
  if (POSITIONAL.test(text)) return false;
  return !/[\p{L}_]/u.test(
    text.replace(/[\p{L}_][\p{L}\p{N}_.]*\s*\(|\b(TRUE|FALSE)\b/giu, ' '),
  );
}

/** One axis of a tab before and after a change. */
class AxisChange {
  private was: Map<string, number>;
  private now: Map<string, number>;
  /** For each old position, the last one up to which its neighbours stay together. */
  private runEnd: number[];

  constructor({ previous, order }: OrderChange) {
    this.was = new Map(previous.map((id, i) => [id, i]));
    this.now = new Map(order.map((id, i) => [id, i]));
    this.runEnd = new Array(previous.length);
    for (let i = previous.length - 1; i >= 0; i -= 1) {
      const next = this.now.get(previous[i + 1]);
      const here = this.now.get(previous[i]);
      this.runEnd[i] =
        here !== undefined && next === here + 1 ? this.runEnd[i + 1] : i;
    }
  }

  /** The IDs from `a` to `b` are the same, in the same order, as before. */
  same(a: string | number, b: string | number = a): boolean {
    const from = this.was.get(a as string);
    const to = this.was.get(b as string);
    if (from === undefined || to === undefined) return false;
    if (a === b) return this.now.has(a as string);
    return this.runEnd[Math.min(from, to)] >= Math.max(from, to);
  }

  /** The whole axis is unchanged. */
  whole(): boolean {
    return (
      this.was.size === this.now.size &&
      [...this.was].every(([id, i]) => this.now.get(id) === i)
    );
  }
}

/**
 * Tests whether a formula reads exactly the same cells after a batch's row and
 * column changes as before them, so its result cannot have changed.
 */
export function readsSameCells(
  orders: OrderChange[],
): (formula: Pick<IndexedFormula, 'tab' | 'fx'>) => boolean {
  const changes = new Map<string, AxisChange>();
  for (const order of orders)
    if (order.tab !== null && order.type !== 'tabOrder')
      changes.set(`${order.tab}|${order.type}`, new AxisChange(order));
  const wholeAxes = new Map<AxisChange, boolean>();
  const whole = (change: AxisChange | undefined) => {
    if (!change) return true;
    if (!wholeAxes.has(change)) wholeAxes.set(change, change.whole());
    return wholeAxes.get(change)!;
  };

  const sameRef = (ref: RefToken, own: TabId) => {
    if (ref.t === 'ref-error') return true;
    const tab = ref.tab ?? own;
    const rows = changes.get(`${tab}|rows`);
    const cols = changes.get(`${tab}|cols`);
    switch (ref.t) {
      case 'cell':
        return (rows?.same(ref.r) ?? true) && (cols?.same(ref.c) ?? true);
      case 'range':
        return (
          (rows?.same(ref.r1, ref.r2) ?? true) &&
          (cols?.same(ref.c1, ref.c2) ?? true)
        );
      case 'rows':
        return (rows?.same(ref.r1, ref.r2) ?? true) && whole(cols);
      case 'cols':
        return (cols?.same(ref.c1, ref.c2) ?? true) && whole(rows);
      default:
        return false;
    }
  };

  return ({ tab, fx }) =>
    readsOnlyReferences(fx) && fx.refs.every((ref) => sameRef(ref, tab));
}
