import sortBy from 'lodash/sortBy';
import type { ChangeBatch, OrderChange, TabId } from '../sheet-store';
import type { Context } from '../sheet-engine/core/context';
import { cancelNormalSelected } from '../sheet-engine/core/modules/cell';

/** The step a batch made to the tab order, if it made one. */
export const tabOrderStep = (batch: ChangeBatch): OrderChange | undefined =>
  batch.orders.find((order) => order.type === 'tabOrder');

/** Tabs a tab order step added, whose sheets are read from the store. */
export const addedTabs = (step: OrderChange | undefined): TabId[] =>
  step ? step.order.filter((id) => !step.previous.includes(id)) : [];

/** Tabs a tab order step removed. */
export const removedTabs = (step: OrderChange | undefined): TabId[] =>
  step ? step.previous.filter((id) => !step.order.includes(id)) : [];

/** Tabs whose name a batch changed. */
export const renamedTabs = (batch: ChangeBatch): TabId[] => [
  ...new Set(
    batch.maps
      .filter((change) => change.type === 'tabs')
      .flatMap((change) => [...Object.keys(change.set), ...change.deleted])
      .filter((key) => key.endsWith(':name'))
      .map((key) => key.slice(0, key.indexOf(':'))),
  ),
];

/**
 * Puts the sheets in the store's tab order, as `order` and as list order.
 * Sheets the store does not have yet (this engine's own tabs not sent yet)
 * stay after the tab they follow here.
 */
export function orderSheets(draft: Context, storeOrder: TabId[]): void {
  const sheets = draft.luckysheetfile;
  const byId = new Map(sheets.map((sheet) => [sheet.id as TabId, sheet]));
  const known = new Set(storeOrder);
  const merged = storeOrder.filter((id) => byId.has(id));
  const here = sortBy(
    sheets.map((sheet, i) => ({
      id: sheet.id as TabId,
      order: sheet.order,
      i,
    })),
    [({ order }) => order ?? Infinity, 'i'],
  ).map(({ id }) => id);
  here.forEach((id, i) => {
    if (known.has(id)) return;
    merged.splice(i > 0 ? merged.indexOf(here[i - 1]) + 1 : 0, 0, id);
  });
  const next = merged.map((id) => byId.get(id)!);
  next.forEach((sheet, i) => {
    if (sheet.order !== i) sheet.order = i;
  });
  if (next.some((sheet, i) => sheets[i] !== sheet)) draft.luckysheetfile = next;
}

/**
 * Applies a tab order step: removes the sheets of the tabs it removed and
 * puts the rest in the store's order. The engine always keeps one sheet: when
 * collaborators at once delete every tab, the last sheet here stays.
 */
export function applyTabOrder(draft: Context, step: OrderChange): void {
  const order = new Set(step.order);
  const removed = new Set(step.previous.filter((id) => !order.has(id)));
  const kept = draft.luckysheetfile.filter(
    (sheet) => !removed.has(sheet.id as TabId),
  );
  if (kept.length === 0) return;
  if (kept.length < draft.luckysheetfile.length) draft.luckysheetfile = kept;
  orderSheets(draft, step.order);
}

/** Shows the first visible tab when the shown one was removed or hidden, closing an open cell editor. */
export function keepShownTabVisible(draft: Context): void {
  const origin = draft.formulaCache.rangetosheet;
  if (draft.luckysheetCellUpdate.length > 0 && origin) {
    const editing = draft.luckysheetfile.find((sheet) => sheet.id === origin);
    if (!editing || editing.hide === 1) cancelNormalSelected(draft);
  }
  const shown = draft.luckysheetfile.find(
    (sheet) => sheet.id === draft.currentSheetId,
  );
  if (shown && shown.hide !== 1) return;
  const next =
    sortBy(draft.luckysheetfile, 'order').find((sheet) => sheet.hide !== 1) ??
    draft.luckysheetfile[0];
  if (!next || next.id === draft.currentSheetId) return;
  if (draft.luckysheetCellUpdate.length > 0) cancelNormalSelected(draft);
  draft.currentSheetId = next.id as string;
}
