/**
 * Edits recorded inside React state updaters, sent once each, in call order.
 * A slot is reserved when the edit is requested; the updater fills it, and a
 * second run of the same updater (StrictMode, or React re-running it) only
 * overwrites it. `flush` runs after commit and stops at the first slot whose
 * updater has not run yet. An edit that changes nothing does not count as
 * pending: React drops an update that changes no state without rendering, so
 * its flush can wait until the next render.
 */
export class EditQueue<T> {
  private slots: Array<{ value: T | undefined; n: number }> = [];
  private reserved = 0;
  private marked = 0;

  constructor(
    private send: (value: T) => void,
    private isEmpty: (value: T) => boolean = () => false,
  ) {}

  reserve(): (value: T) => void {
    this.reserved += 1;
    const slot: { value: T | undefined; n: number } = {
      value: undefined,
      n: this.reserved,
    };
    this.slots.push(slot);
    return (value) => {
      slot.value = value;
    };
  }

  flush(): void {
    while (this.slots.length > 0 && this.slots[0].value !== undefined) {
      const { value } = this.slots.shift()!;
      this.send(value as T);
    }
  }

  /** Marks the slots reserved so far, as the Workbook that reserved them unmounts. */
  mark(): void {
    this.marked = this.reserved;
  }

  /**
   * Drops the marked slots whose updater never ran, since their Workbook
   * unmounted first, and sends the filled edits up to the first slot still
   * waiting. Slots reserved after the mark keep waiting.
   */
  abandonUnfilled(): void {
    this.slots = this.slots.filter(
      ({ value, n }) => value !== undefined || n > this.marked,
    );
    this.flush();
  }

  get pending(): number {
    return this.slots.filter(
      ({ value }) => value === undefined || !this.isEmpty(value),
    ).length;
  }
}
