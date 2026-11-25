import type {
  CellContent,
  ChangeBatch,
  StoredFormula,
  TabChunk,
  TabId,
} from '../sheet-store';

export type IndexedFormula = {
  tab: TabId;
  row: string;
  col: string;
  fx: StoredFormula;
};

const keyOf = (tab: TabId, row: string, col: string) => `${tab}|${row}:${col}`;

/** The store's formulas, by cell and by the tabs they refer to. */
export class FormulaIndex {
  private cells = new Map<string, IndexedFormula>();
  private byTab = new Map<TabId, Set<string>>();

  load(tab: TabId, chunks: TabChunk[]): void {
    for (const chunk of chunks)
      for (const cell of chunk.cells)
        this.set(tab, cell.row, cell.col, cell.content ?? null);
  }

  note(batch: ChangeBatch): void {
    for (const change of batch.maps) {
      if (change.type !== 'cells' || change.tab === null) continue;
      const tab = change.tab;
      const write = (key: string, content: CellContent | null) => {
        const [row, col] = key.split(':');
        this.set(tab, row, col, content);
      };
      for (const [key, value] of Object.entries(change.set))
        write(key, value as CellContent | null);
      for (const key of change.deleted) write(key, null);
    }
  }

  /** True when the stored cell `row:col` on `tab` holds a formula. */
  has(tab: TabId, key: string): boolean {
    return this.cells.has(`${tab}|${key}`);
  }

  /** Formulas that refer to any of `tabs`, including formulas on them. */
  referencing(tabs: TabId[]): IndexedFormula[] {
    const keys = new Set<string>();
    for (const tab of tabs)
      for (const key of this.byTab.get(tab) ?? []) keys.add(key);
    return [...keys].map((key) => this.cells.get(key)!);
  }

  private set(
    tab: TabId,
    row: string,
    col: string,
    content: CellContent | null,
  ): void {
    const key = keyOf(tab, row, col);
    const old = this.cells.get(key);
    if (old) for (const t of tabsOf(old)) this.byTab.get(t)?.delete(key);
    this.cells.delete(key);
    if (!content?.fx) return;
    const entry = { tab, row, col, fx: content.fx };
    this.cells.set(key, entry);
    for (const t of tabsOf(entry)) {
      const set = this.byTab.get(t) ?? new Set<string>();
      set.add(key);
      this.byTab.set(t, set);
    }
  }
}

function tabsOf(entry: IndexedFormula): Set<TabId> {
  const tabs = new Set<TabId>([entry.tab]);
  for (const ref of entry.fx.refs)
    if (ref.t !== 'ref-error' && ref.tab) tabs.add(ref.tab);
  return tabs;
}
