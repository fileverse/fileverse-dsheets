import isEqual from 'lodash/isEqual';
import omit from 'lodash/omit';
import {
  newEntryId,
  type ChangeBatch,
  type Command,
  type Json,
  type MapChange,
  type TabId,
} from '../sheet-store';
import type { Context } from '../sheet-engine/core/context';
import type { Sheet } from '../sheet-engine/core/types';

type Plain = Record<string, unknown>;

/** The store's tab entries (images, frames, data blocks, live queries and others), kept from the load and from every batch. */
export class EntryBook {
  private readonly tabs = new Map<TabId, Map<string, Plain>>();

  load(tab: TabId, entries: Record<string, unknown> | undefined): void {
    this.tabs.set(
      tab,
      new Map(Object.entries(entries ?? {}) as Array<[string, Plain]>),
    );
  }

  /** Records a batch's entry changes; true when the change was one. */
  note(change: MapChange): boolean {
    if (change.type !== 'entries' || change.tab === null) return false;
    const entries = this.tabs.get(change.tab) ?? new Map<string, Plain>();
    this.tabs.set(change.tab, entries);
    for (const id of change.deleted) entries.delete(id);
    for (const [id, value] of Object.entries(change.set)) {
      if (value) entries.set(id, value as Plain);
      else entries.delete(id);
    }
    return true;
  }

  /** A tab's entries of one kind, by `seq` (none counts as 0), then entry ID in natural order. */
  of(tab: TabId, kind: string): Array<[string, Plain]> {
    const seq = (value: Plain) =>
      typeof value.seq === 'number' ? value.seq : 0;
    return [...(this.tabs.get(tab) ?? [])]
      .filter(([, value]) => value.kind === kind)
      .sort(
        ([a, x], [b, y]) =>
          seq(x) - seq(y) || a.localeCompare(b, 'en', { numeric: true }),
      );
  }
}

/** Engine sheet lists kept as tab entries, one entry per item, matched by the item's own `id`. */
const LISTS = { images: 'image', iframes: 'iframe' } as const;
type ListKey = keyof typeof LISTS;

export const MEDIA_KEYS: ReadonlySet<string> = new Set(Object.keys(LISTS));

const itemsOf = (sheet: Sheet, key: ListKey) =>
  ((sheet[key] ?? []) as Plain[]).filter((item) => item?.id != null);

/** Entry commands for the images and frames a recipe added, changed or removed on one sheet. */
export function mediaCommands(
  before: Sheet,
  after: Sheet,
  book: EntryBook,
): Command[] {
  const tab = after.id as TabId;
  const commands: Command[] = [];
  for (const key of Object.keys(LISTS) as ListKey[]) {
    if (before[key] === after[key]) continue;
    const kind = LISTS[key];
    const stored = book.of(tab, kind);
    const entryOf = new Map(stored.map(([id, value]) => [value.id, id]));
    const valueOf = new Map(stored);
    let last = Math.max(
      0,
      ...stored.map(([, value]) =>
        typeof value.seq === 'number' ? value.seq : 0,
      ),
    );
    const was = new Map(itemsOf(before, key).map((item) => [item.id, item]));
    const is = new Map(itemsOf(after, key).map((item) => [item.id, item]));
    const set = (id: string, value: Json) =>
      commands.push({ op: 'setEntry', tab, type: 'entries', id, value });
    for (const [itemId] of was) {
      const id = entryOf.get(itemId);
      if (!is.has(itemId) && id) set(id, null);
    }
    for (const [itemId, item] of is) {
      if (isEqual(was.get(itemId), item)) continue;
      const id = entryOf.get(itemId);
      const seq = id ? valueOf.get(id)!.seq : (last += 1);
      set(id ?? newEntryId(), {
        ...(JSON.parse(JSON.stringify(item)) as Plain),
        kind,
        ...(seq === undefined ? {} : { seq }),
      } as Json);
    }
  }
  return commands;
}

/**
 * Puts a tab's stored images and frames into its engine sheet in the store's
 * order (later ones drawn on top), and into the context's drawn lists when
 * the tab is shown.
 */
export function setMedia(
  ctx: Context | null,
  sheet: Sheet,
  book: EntryBook,
): void {
  const tab = sheet.id as TabId;
  for (const key of Object.keys(LISTS) as ListKey[]) {
    const next = book
      .of(tab, LISTS[key])
      .map(([, value]) => omit(value, ['kind', 'seq']));
    if (isEqual(next, sheet[key] ?? [])) continue;
    (sheet as Plain)[key] = next;
    if (ctx && tab === ctx.currentSheetId) {
      if (key === 'images') ctx.insertedImgs = next as never;
      else ctx.insertedIframes = next as never;
    }
  }
}

/** Tabs whose entries a batch changed. */
export const enteredTabs = (batch: ChangeBatch): TabId[] =>
  batch.maps
    .filter((change) => change.type === 'entries' && change.tab !== null)
    .map((change) => change.tab as TabId);
