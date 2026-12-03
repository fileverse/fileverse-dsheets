import { a1 } from './normalize';

type Def = {
  name?: unknown;
  sheetId?: unknown;
  scope?: unknown;
  range?: { row?: number[]; column?: number[] };
};

export function namesOf(
  defs: unknown[],
  sheets: { id?: string | null; name: string }[],
): string[] {
  return defs
    .map((d) => {
      const def = d as Def;
      const tab = sheets.find((s) => s.id === def.sheetId)?.name ?? '?';
      const row = def.range?.row ?? [];
      const col = def.range?.column ?? [];
      const from = a1(row[0] ?? 0, col[0] ?? 0);
      const to = a1(row[1] ?? row[0] ?? 0, col[1] ?? col[0] ?? 0);
      const scope = def.scope === 'sheet' ? ' (sheet)' : '';
      return `${String(def.name)}=${tab}!${from === to ? from : `${from}:${to}`}${scope}`;
    })
    .sort();
}
