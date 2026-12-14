import { newColId, newRowId } from '../sheet-store';
import type { AxisIdPool } from '../sheet-engine/core/utils/axis-ids';

/**
 * New row and column IDs for one state update. React may run an updater
 * more than once; each run starts with `rewind`, so it takes the same IDs.
 */
export class IdPool implements AxisIdPool {
  private made = { rows: [] as string[], cols: [] as string[] };
  private used = { rows: 0, cols: 0 };

  rewind(): void {
    this.used = { rows: 0, cols: 0 };
  }

  take(axis: 'rows' | 'cols', count: number): string[] {
    const made = this.made[axis];
    const from = this.used[axis];
    while (made.length < from + count)
      made.push(axis === 'rows' ? newRowId() : newColId());
    this.used[axis] = from + count;
    return made.slice(from, from + count);
  }
}
