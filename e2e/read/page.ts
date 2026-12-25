import type { Page } from '@playwright/test';
import { snapshotOf } from './normalize';
import type { RawCell, RawSheet, Snapshot } from './types';
import { isQuiet, nextQuiet, type Quiet } from './settled';
import { namesOf } from './names';

type YDocLike = {
  store?: { clients: Map<number, unknown> };
  share: Map<string, unknown>;
  getMap(name: string): Map<string, unknown>;
};
export type PageGlobals = {
  __dsheetRef?: {
    current?: {
      getAllSheets(): Partial<RawSheet>[];
      getSheet(): Partial<RawSheet>;
      getRowHeight(rows: number[]): Record<number, number>;
      getSelection(): {
        row?: number[];
        column?: number[];
        row_focus?: number;
        column_focus?: number;
      }[];
      getColumnWidth(cols: number[]): Record<number, number>;
      getWorkbookContext(): { definedNames?: unknown[] };
    } | null;
  };
  ydocRef?: YDocLike & { current?: YDocLike };
};

export async function readRawSheets(page: Page): Promise<RawSheet[]> {
  return page.evaluate(() => {
    const handle = (window as unknown as PageGlobals).__dsheetRef?.current;
    if (!handle) throw new Error('editor handle missing');
    return handle.getAllSheets().map((s) => ({
      name: s.name ?? '',
      id: s.id ?? null,
      order: s.order ?? 0,
      hide: s.hide ?? 0,
      data: s.data ?? null,
      celldata: s.celldata ?? null,
      config: s.config ?? {},
      frozen: s.frozen ?? null,
      filter: s.filter ?? null,
      filter_select: s.filter_select ?? null,
      luckysheet_conditionformat_save: s.luckysheet_conditionformat_save ?? [],
      dataVerification: s.dataVerification ?? null,
      dataVerificationDefs: s.dataVerificationDefs ?? [],
      hyperlink: s.hyperlink ?? null,
    }));
  });
}

export function readActiveCell(
  page: Page,
  r: number,
  c: number,
): Promise<RawCell> {
  return page.evaluate(
    ([row, col]) => {
      const handle = (window as unknown as PageGlobals).__dsheetRef?.current;
      if (!handle) throw new Error('editor handle missing');
      return handle.getSheet().data?.[row]?.[col] ?? null;
    },
    [r, c] as const,
  );
}

export function readDefinedNames(page: Page): Promise<unknown[]> {
  return page.evaluate(() => {
    const handle = (window as unknown as PageGlobals).__dsheetRef?.current;
    const defs = handle?.getWorkbookContext?.().definedNames ?? [];
    return JSON.parse(JSON.stringify(defs)) as unknown[];
  });
}

export const readSnapshot = async (page: Page): Promise<Snapshot> => {
  const raws = await readRawSheets(page);
  return snapshotOf(raws, namesOf(await readDefinedNames(page), raws));
};

export function readFormat(page: Page): Promise<number> {
  return page.evaluate(() => {
    const g = window as unknown as PageGlobals;
    const y = g.ydocRef?.current ?? g.ydocRef;
    const id = new URLSearchParams(location.search).get('sheet');
    const name = `${id}/meta`;
    if (!y || !y.share.has(name)) return 1;
    const f = y.getMap(name).get('format');
    return typeof f === 'number' ? f : 1;
  });
}

export function readBuild(page: Page): Promise<{
  name: string;
  sha: string;
  dirty: boolean;
  ref?: string;
  patches?: string[];
}> {
  return page.evaluate(() => fetch('/e2e-build.json').then((r) => r.json()));
}

export function readWriters(page: Page): Promise<number[]> {
  return page.evaluate(() => {
    const g = window as unknown as PageGlobals;
    const y = g.ydocRef?.current ?? g.ydocRef;
    return [...(y?.store?.clients.keys() ?? [])];
  });
}

export async function readSettled(
  page: Page,
  quietMs = 600,
  timeoutMs = 15_000,
): Promise<Snapshot> {
  const until = Date.now() + timeoutMs;
  let quiet: Quiet | null = null;
  let snap = await readSnapshot(page);
  while (Date.now() < until) {
    quiet = nextQuiet(quiet, JSON.stringify(snap), Date.now());
    if (isQuiet(quiet, Date.now(), quietMs)) return snap;
    await page.waitForTimeout(200);
    snap = await readSnapshot(page);
  }
  return snap;
}

export async function readTabs(
  page: Page,
): Promise<{ id: string; name: string; hidden: boolean }[]> {
  return (await readRawSheets(page))
    .filter((s) => s.id)
    .sort((x, y) => x.order - y.order)
    .map((s) => ({ id: String(s.id), name: s.name, hidden: !!s.hide }));
}

export function readRowHeights(page: Page, count: number): Promise<number[]> {
  return page.evaluate((n) => {
    const handle = (window as unknown as PageGlobals).__dsheetRef?.current;
    if (!handle) throw new Error('editor handle missing');
    const rows = [...Array(n).keys()];
    const heights = handle.getRowHeight(rows);
    return rows.map((r) => heights[r]);
  }, count);
}

export function readColWidths(page: Page, count: number): Promise<number[]> {
  return page.evaluate((n) => {
    const handle = (window as unknown as PageGlobals).__dsheetRef?.current;
    if (!handle) throw new Error('editor handle missing');
    const cols = [...Array(n).keys()];
    const widths = handle.getColumnWidth(cols);
    return cols.map((c) => widths[c]);
  }, count);
}

export function readActiveHidden(
  page: Page,
): Promise<{ rows: number[]; cols: number[] }> {
  return page.evaluate(() => {
    const handle = (window as unknown as PageGlobals).__dsheetRef?.current;
    const cfg = handle?.getSheet().config ?? {};
    return {
      rows: Object.keys(cfg.rowhidden ?? {}).map(Number),
      cols: Object.keys(cfg.colhidden ?? {}).map(Number),
    };
  });
}

export function readFocus(
  page: Page,
): Promise<{ r: number; c: number } | null> {
  return page.evaluate(() => {
    const handle = (window as unknown as PageGlobals).__dsheetRef?.current;
    const sel = handle?.getSelection()?.at(-1);
    if (!sel) return null;
    return {
      r: sel.row_focus ?? sel.row?.[0] ?? -1,
      c: sel.column_focus ?? sel.column?.[0] ?? -1,
    };
  });
}

export function readSelection(
  page: Page,
): Promise<{ row: [number, number]; column: [number, number] } | null> {
  return page.evaluate(() => {
    const handle = (window as unknown as PageGlobals).__dsheetRef?.current;
    const sel = handle?.getSelection()?.at(-1);
    if (!sel?.row || !sel?.column) return null;
    return {
      row: [sel.row[0], sel.row[1] ?? sel.row[0]] as [number, number],
      column: [sel.column[0], sel.column[1] ?? sel.column[0]] as [
        number,
        number,
      ],
    };
  });
}
