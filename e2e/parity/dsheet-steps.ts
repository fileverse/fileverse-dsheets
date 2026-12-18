import type { Page } from '@playwright/test';
import { readSettled } from '../read/page';
import type { Snapshot } from '../read/types';
import { readClipboard, writeClipboard } from '../ui/clipboard';
import { clipboardKeys } from './clipboard-shape';
import {
  clearCells,
  copySelection,
  editText,
  pasteAt,
  pasteInEditor,
  pasteValuesAt,
} from '../ui/edit';
import { dragFillTo, dragMoveTo, selectRange } from '../ui/grid';
import { parseRef, typeAt } from '../ui/sheet';
import {
  applyPercent,
  chooseNumberFormat,
  clearFormat,
  pressClearFormat,
  decimalLess,
  decimalMore,
  setDateFormat,
  setNumberFormat,
  setWrap,
  toolbarButton,
} from '../ui/toolbar';
import type { ParityStep } from './model';

export type FormatOp =
  | 'percent'
  | 'currency'
  | 'decimal+'
  | 'decimal-'
  | 'number'
  | 'plain'
  | 'date'
  | 'clear-format';

export type DsheetAction =
  | { kind: 'type'; at: string; text: string }
  | { kind: 'format'; at: string; op: FormatOp; noChangeOk?: boolean }
  | { kind: 'wrap'; at: string; mode: 'wrap' | 'clip' }
  | { kind: 'fill'; from: string; to: string }
  | { kind: 'move'; from: string; to: string }
  | { kind: 'clear'; at: string }
  | { kind: 'copy'; at: string }
  | { kind: 'paste'; at: string; mode: 'normal' | 'values' | 'edit' }
  | {
      kind: 'paste-text';
      at: string;
      text: string;
      html?: string;
      edit?: boolean;
    }
  | { kind: 'clipboard'; at: string }
  | { kind: 'edit'; at: string };

// Pure: what the dSheet driver does for one step. A step with no dSheet
// control yet stops with a message instead of guessing one.
export function dsheetActions(step: ParityStep): DsheetAction[] {
  switch (step.do) {
    case 'type':
      return [{ kind: 'type', at: step.at, text: step.text }];
    case 'format':
      return [
        {
          kind: 'format',
          at: step.at,
          op: step.kind,
          ...(step.noChangeOk && { noChangeOk: true }),
        },
      ];
    case 'wrap':
      return [{ kind: 'wrap', at: step.at, mode: step.mode }];
    case 'fill':
      return [{ kind: 'fill', from: step.from, to: step.to }];
    case 'move':
      return [{ kind: 'move', from: step.from, to: step.to }];
    case 'clear':
      return [{ kind: 'clear', at: step.at }];
    case 'paste-text':
      return [
        {
          kind: 'paste-text',
          at: step.at,
          text: step.text,
          ...(step.html && { html: step.html }),
          ...(step.edit && { edit: true }),
        },
      ];
    case 'clipboard':
      return [{ kind: 'clipboard', at: step.at }];
    case 'copy':
      return [{ kind: 'copy', at: step.at }];
    case 'paste':
      return [{ kind: 'paste', at: step.at, mode: step.mode ?? 'normal' }];
    case 'cross-paste':
      // The runner carries the clipboard between the two browsers; each side
      // does only its own half.
      return step.from === 'dsheet'
        ? [
            { kind: 'copy', at: step.range },
            { kind: 'paste', at: step.to, mode: 'normal' },
          ]
        : [{ kind: 'paste', at: step.to, mode: 'normal' }];
    case 'edit':
      return [{ kind: 'edit', at: step.at }];
  }
}

const FORMAT_LABEL = {
  currency: 'Currency',
  number: 'Number',
  plain: 'Plain',
  date: 'Date',
} as const;

// The toolbar buttons behind the helpers, pressed without their check.
const BUTTON: Partial<Record<FormatOp, string>> = {
  percent: 'percentage-format',
  'decimal+': 'number-increase',
  'decimal-': 'number-decrease',
};

async function format(
  page: Page,
  at: string,
  op: FormatOp,
  noChangeOk?: boolean,
) {
  await selectRange(page, at);
  if (noChangeOk) {
    if (op === 'clear-format') return pressClearFormat(page);
    if (op === 'currency' || op === 'number' || op === 'plain' || op === 'date')
      return chooseNumberFormat(page, FORMAT_LABEL[op]);
    const key = BUTTON[op];
    if (!key) throw new Error(`noChangeOk is not supported for ${op}`);
    return toolbarButton(page, key);
  }
  if (op === 'percent') return applyPercent(page);
  if (op === 'decimal+') return decimalMore(page);
  if (op === 'decimal-') return decimalLess(page);
  if (op === 'date') return setDateFormat(page);
  if (op === 'clear-format') return clearFormat(page);
  return setNumberFormat(page, FORMAT_LABEL[op]);
}

// Runs the steps in the open dSheet. Returns the editor text of every `edit`
// step, keyed by cell, since that is not part of a snapshot.
export async function runDsheetSteps(
  page: Page,
  steps: ParityStep[],
): Promise<Record<string, string>> {
  const edits: Record<string, string> = {};
  for (const step of steps)
    for (const a of dsheetActions(step)) {
      if (a.kind === 'type')
        // The engine may reformat what is typed (5% to 0.05): landing is
        // enough here, the comparison decides if the result is right.
        await typeAt(page, a.at, a.text, { exact: false });
      else if (a.kind === 'format')
        await format(page, a.at, a.op, a.noChangeOk);
      else if (a.kind === 'wrap') {
        await selectRange(page, a.at);
        await setWrap(page, a.mode);
      } else if (a.kind === 'fill') {
        await selectRange(page, a.from);
        await dragFillTo(page, a.to);
      } else if (a.kind === 'move') {
        await selectRange(page, a.from);
        await dragMoveTo(page, a.to);
      } else if (a.kind === 'clear') await clearCells(page, a.at);
      else if (a.kind === 'paste-text') {
        await writeClipboard(page, { text: a.text, html: a.html });
        await (a.edit ? pasteInEditor : pasteAt)(page, a.at);
      } else if (a.kind === 'copy') await copySelection(page, a.at);
      else if (a.kind === 'paste')
        await {
          normal: pasteAt,
          values: pasteValuesAt,
          edit: pasteInEditor,
        }[a.mode](page, a.at);
      else if (a.kind === 'clipboard') {
        await copySelection(page, a.at);
        Object.assign(edits, clipboardKeys(a.at, await readClipboard(page)));
      } else edits[a.at] = await editText(page, a.at);
    }
  return edits;
}

const spanOf = (range: string) => {
  const m = /^([A-Z]+\d+)(?::([A-Z]+\d+))?$/.exec(range);
  if (!m) throw new Error(`Not an A1 range: ${range}`);
  const a = parseRef(m[1]);
  const b = parseRef(m[2] ?? m[1]);
  return {
    r1: Math.min(a.r, b.r),
    r2: Math.max(a.r, b.r),
    c1: Math.min(a.c, b.c),
    c2: Math.max(a.c, b.c),
  };
};

// The Google side reads only the case's ranges; the dSheet side must too, or
// every cell outside them would show up as a difference.
export function cellsInRanges(snap: Snapshot, ranges: string[]): Snapshot {
  const spans = ranges.map(spanOf);
  return {
    ...snap,
    tabs: snap.tabs.map((t) => ({
      ...t,
      cells: Object.fromEntries(
        Object.entries(t.cells).filter(([ref]) => {
          const { r, c } = parseRef(ref);
          return spans.some(
            (s) => r >= s.r1 && r <= s.r2 && c >= s.c1 && c <= s.c2,
          );
        }),
      ),
    })),
  };
}

export async function readDsheet(
  page: Page,
  ranges: string[],
): Promise<Snapshot> {
  return cellsInRanges(await readSettled(page), ranges);
}
