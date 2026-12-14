import isEqual from 'lodash/isEqual';
import {
  V1_TAB_PROPS,
  type ChangeBatch,
  type Command,
  type Json,
  type TabId,
} from '../sheet-store';
import type { Context } from '../sheet-engine/core/context';
import type { Sheet } from '../sheet-engine/core/types';

/** Engine sheet keys the store keeps as tab settings. */
export const TAB_SHEET_KEYS: ReadonlySet<string> = new Set(
  Object.keys(V1_TAB_PROPS),
);

/** View settings: loaded from the store, never sent (switching tabs writes the zoom). */
const VIEW_KEYS: ReadonlySet<string> = new Set(['zoomRatio']);

const ENGINE_KEYS: Record<string, string> = Object.fromEntries(
  Object.entries(V1_TAB_PROPS).map(([key, prop]) => [prop, key]),
);

type Fields = Record<string, unknown>;

/** `setTabProps` for the tab settings a recipe changed; a removed setting is sent as null. */
export function tabPropCommands(before: Sheet, after: Sheet): Command[] {
  const was = before as unknown as Fields;
  const now = after as unknown as Fields;
  const props: Record<string, Json> = {};
  for (const [key, prop] of Object.entries(V1_TAB_PROPS))
    if (!VIEW_KEYS.has(key) && !isEqual(was[key] ?? null, now[key] ?? null))
      props[prop] = (now[key] ?? null) as Json;
  return Object.keys(props).length > 0
    ? [{ op: 'setTabProps', tab: after.id as TabId, props }]
    : [];
}

/** A tab's stored settings as engine sheet fields. */
export function engineTabProps(props: Record<string, unknown>): Fields {
  const out: Fields = {};
  for (const [prop, value] of Object.entries(props)) {
    const key = ENGINE_KEYS[prop];
    if (key && value != null) out[key] = value;
  }
  return out;
}

/** Writes a batch's tab setting changes into the engine's sheets. */
export function applyTabPropChanges(ctx: Context, batch: ChangeBatch): void {
  for (const change of batch.maps) {
    if (change.type !== 'tabs' || change.tab !== null) continue;
    const write = (full: string, value: unknown) => {
      const at = full.indexOf(':');
      const key = ENGINE_KEYS[full.slice(at + 1)];
      const sheet = ctx.luckysheetfile.find(
        (s) => s.id === full.slice(0, at),
      ) as unknown as Fields | undefined;
      if (!key || !sheet || isEqual(sheet[key], value ?? undefined)) return;
      if (value == null) delete sheet[key];
      else sheet[key] = value;
    };
    for (const [key, value] of Object.entries(change.set)) write(key, value);
    for (const key of change.deleted) write(key, null);
  }
}
