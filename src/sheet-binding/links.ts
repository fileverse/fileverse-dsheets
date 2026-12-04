import { current, isDraft } from 'immer';
import isEqual from 'lodash/isEqual';
import omit from 'lodash/omit';
import type {
  ChangeBatch,
  ChunkCell,
  Command,
  Json,
  TabId,
} from '../sheet-store';
import type { Context } from '../sheet-engine/core/context';
import type { Sheet } from '../sheet-engine/core/types';
import { PositionIndex } from './position-index';

type Plain = Record<string, unknown>;

/**
 * `setLinks` for the cells whose link a recipe changed, by row and column ID.
 * When the recipe shifted rows or columns nothing is sent: the store keeps a
 * link with its cell's IDs, as the engine moves it with its cell.
 */
export function linkCommands(
  before: Sheet,
  after: Sheet,
  shifted: boolean,
): Command[] {
  const was = (before.hyperlink ?? {}) as Plain;
  const is = (after.hyperlink ?? {}) as Plain;
  if (was === is || shifted) return [];
  const rows = after.rowIds ?? [];
  const cols = after.colIds ?? [];
  const links: Array<{ row: string; col: string; link: Json }> = [];
  for (const key of new Set([...Object.keys(was), ...Object.keys(is)])) {
    if (isEqual(was[key], is[key])) continue;
    const [r, c] = key.split('_').map(Number);
    if (!rows[r] || !cols[c]) continue;
    links.push({
      row: rows[r],
      col: cols[c],
      link: (is[key] ?? null) as Json,
    });
  }
  return links.length > 0
    ? [{ op: 'setLinks', tab: after.id as TabId, links }]
    : [];
}

type LinkWrite = { r: number; c: number; link: unknown };

/**
 * Puts cells' links in their sheet's `hyperlink` map (null removes one),
 * copying the map once, and marks each cell (`hl`) or removes its mark.
 */
export function setCellLinks(sheet: Sheet, writes: LinkWrite[]): void {
  const raw = (sheet.hyperlink ?? {}) as Plain;
  const map = isDraft(raw) ? (current(raw) as Plain) : raw;
  let next: Plain | null = null;
  for (const { r, c, link } of writes) {
    const key = `${r}_${c}`;
    if (isEqual((next ?? map)[key], link ?? undefined)) continue;
    next ??= { ...map };
    if (link == null) delete next[key];
    else next[key] = link;
  }
  if (next) sheet.hyperlink = next as Sheet['hyperlink'];
  for (const { r, c, link } of writes) {
    const row = sheet.data?.[r];
    if (!row) continue;
    const cell = row[c] as Plain | null;
    if (link != null) {
      const hl = { r, c, id: sheet.id };
      if (!isEqual(cell?.hl, hl)) row[c] = { ...cell, hl } as never;
    } else if (cell?.hl) {
      const rest = omit(cell, 'hl');
      row[c] = (Object.keys(rest).length > 0 ? rest : null) as never;
    }
  }
}

/** Puts a cell's link in its sheet's `hyperlink` map and marks the cell (`hl`), or removes both. */
export function setCellLink(
  sheet: Sheet,
  r: number,
  c: number,
  link: unknown,
): void {
  setCellLinks(sheet, [{ r, c, link }]);
}

/** Writes a batch's link changes into the engine at the positions its sheets' ID lists give. */
export function applyLinkChanges(ctx: Context, batch: ChangeBatch): void {
  const index = PositionIndex.fromSheets(ctx.luckysheetfile);
  for (const change of batch.maps) {
    if (change.type !== 'links' || change.tab === null) continue;
    const tab = change.tab;
    const sheet = ctx.luckysheetfile.find((s) => s.id === tab);
    if (!sheet) continue;
    const writes: LinkWrite[] = [];
    const write = (key: string, link: unknown) => {
      const [row, col] = key.split(':');
      const r = index.indexOf(tab, 'rows', row);
      const c = index.indexOf(tab, 'cols', col);
      if (r >= 0 && c >= 0) writes.push({ r, c, link });
    };
    for (const [key, link] of Object.entries(change.set)) write(key, link);
    for (const key of change.deleted) write(key, null);
    setCellLinks(sheet, writes);
  }
}

/** Puts the links of cells read from the store into a sheet, at the positions the index gives. */
export function setChunkLinks(
  sheet: Sheet,
  cells: Iterable<ChunkCell>,
  index: PositionIndex,
): void {
  const tab = sheet.id as TabId;
  const writes: LinkWrite[] = [];
  for (const cell of cells) {
    const r = index.indexOf(tab, 'rows', cell.row);
    const c = index.indexOf(tab, 'cols', cell.col);
    if (r >= 0 && c >= 0) writes.push({ r, c, link: cell.link ?? null });
  }
  setCellLinks(sheet, writes);
}
