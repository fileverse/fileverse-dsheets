import type { Page } from '@playwright/test';
import { snapshotOf } from './normalize';
import type { RawCell, RawSheet, Snapshot } from './types';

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

export const readSnapshot = async (page: Page): Promise<Snapshot> =>
  snapshotOf(await readRawSheets(page));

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
