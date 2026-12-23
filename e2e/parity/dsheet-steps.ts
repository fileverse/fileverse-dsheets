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
  redo,
  undo,
  decimalLess,
  decimalMore,
  setDateFormat,
  setNumberFormat,
  setWrap,
  toolbarButton,
} from '../ui/toolbar';
import {
  cellBelow,
  customPattern,
  findReplaceAction,
  resolveFindText,
  repeatCount,
  pickedAction,
  structureAction,
  type FindReplaceAction,
  type NameAction,
  type PickedAction,
  type StructureAction,
  type DirtyStart,
  type FormatKind,
  type ParityStep,
  type PasteMode,
} from './model';
import { replaceAll } from '../ui/find';
import { sortRange } from '../ui/sort';
import { createName } from '../ui/panels';
import { deletePicked, structureOp } from '../ui/structure';
import { spanOf } from '../ui/scope';
import { applyDirtyDsheet, noDsheetControl } from './dsheet-dirty';

export type FormatOp = FormatKind;

export type DsheetAction =
  | { kind: 'type'; at: string; text: string }
  | {
      kind: 'format';
      at: string;
      op: FormatOp;
      pattern?: string;
      noChangeOk?: boolean;
    }
  | { kind: 'undo'; times: number }
  | { kind: 'redo'; times: number }
  | { kind: 'dirty'; start: DirtyStart }
  | { kind: 'wrap'; at: string; mode: 'wrap' | 'clip' }
  | { kind: 'fill'; from: string; to: string }
  | { kind: 'move'; from: string; to: string }
  | { kind: 'clear'; at: string }
  | { kind: 'copy'; at: string }
  | { kind: 'paste'; at: string; mode: PasteMode }
  | {
      kind: 'paste-text';
      at: string;
      text: string;
      html?: string;
      edit?: boolean;
    }
  | { kind: 'clipboard'; at: string }
  | { kind: 'sort'; at: string; dir: 'asc' | 'desc' }
  | FindReplaceAction
  | StructureAction
  | PickedAction
  | NameAction
  | { kind: 'edit'; at: string };

// Pure: what the dSheet driver does for one step. A step with no dSheet
// control yet stops with a message instead of guessing one.
export function dsheetActions(step: ParityStep): DsheetAction[] {
  switch (step.do) {
    case 'type':
      return [{ kind: 'type', at: step.at, text: step.text }];
    case 'type-column':
      return step.texts.flatMap((text, i): DsheetAction[] =>
        text === null
          ? []
          : [{ kind: 'type', at: cellBelow(step.at, i), text }],
      );
    case 'format':
      return [
        {
          kind: 'format',
          at: step.at,
          op: step.kind,
          ...(customPattern(step) && { pattern: step.pattern }),
          ...(step.noChangeOk && { noChangeOk: true }),
        },
      ];
    case 'undo':
      return [{ kind: 'undo', times: repeatCount(step.times) }];
    case 'redo':
      return [{ kind: 'redo', times: repeatCount(step.times) }];
    case 'dirty':
      return [{ kind: 'dirty', start: step.start }];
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
    case 'sort':
      return [{ kind: 'sort', at: step.at, dir: step.dir }];
    case 'find-replace':
      return [findReplaceAction(step)];
    case 'insert':
    case 'delete':
      return [structureAction(step)];
    case 'delete-picked':
      return [pickedAction(step)];
    case 'name':
      return [{ kind: 'name', name: step.name, at: step.at }];
    case 'edit':
      return [{ kind: 'edit', at: step.at }];
  }
}

// The number-format menu entries dSheet has. Google has more (financial,
// rounded currency, duration, custom patterns); those stop with a message.
const FORMAT_LABEL = {
  currency: 'Currency',
  number: 'Number',
  plain: 'Plain',
  date: 'Date',
  scientific: 'Scientific',
  accounting: 'Accounting',
  time: 'Time',
  'date-time': 'Date time',
} as const;
const NO_DSHEET_FORMAT: Partial<Record<FormatOp, string>> = {
  financial: 'the Financial number format',
  'currency-rounded': 'the Currency rounded number format',
  duration: 'the Duration number format',
  custom: 'custom number format patterns',
};
const NO_DSHEET_PASTE: Partial<Record<PasteMode, string>> = {
  format: 'paste format only',
  formula: 'paste formula only',
  transpose: 'paste transposed',
  'column-widths': 'paste column widths only',
};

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
  if (op in NO_DSHEET_FORMAT) return noDsheetControl(NO_DSHEET_FORMAT[op]!);
  await selectRange(page, at);
  if (noChangeOk) {
    if (op === 'clear-format') return pressClearFormat(page);
    if (op in FORMAT_LABEL)
      return chooseNumberFormat(
        page,
        FORMAT_LABEL[op as keyof typeof FORMAT_LABEL],
      );
    const key = BUTTON[op];
    if (!key) throw new Error(`noChangeOk is not supported for ${op}`);
    return toolbarButton(page, key);
  }
  if (op === 'percent') return applyPercent(page);
  if (op === 'decimal+') return decimalMore(page);
  if (op === 'decimal-') return decimalLess(page);
  if (op === 'date') return setDateFormat(page);
  if (op === 'clear-format') return clearFormat(page);
  return setNumberFormat(page, FORMAT_LABEL[op as keyof typeof FORMAT_LABEL]);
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
      else if (a.kind === 'sort') await sortRange(page, a.at, a.dir);
      else if (a.kind === 'delete-picked') await deletePicked(page, a);
      else if (a.kind === 'structure')
        await structureOp(page, a.op, a.axis, a.at, a.count);
      else if (a.kind === 'name') await createName(page, a.name, a.at);
      else if (a.kind === 'find-replace') {
        const cells = (await readSettled(page)).tabs[0]?.cells ?? {};
        const shownOf = (ref: string) => cells[ref]?.text ?? undefined;
        const replace = resolveFindText(a.replace, shownOf);
        if (replace === '')
          noDsheetControl('replace with nothing (Replace all is disabled)');
        await replaceAll(
          page,
          a.in,
          resolveFindText(a.find, shownOf),
          replace,
          a,
        );
      } else if (a.kind === 'paste-text') {
        await writeClipboard(page, { text: a.text, html: a.html });
        await (a.edit ? pasteInEditor : pasteAt)(page, a.at);
      } else if (a.kind === 'copy') await copySelection(page, a.at);
      else if (a.kind === 'undo')
        for (let i = 0; i < a.times; i += 1) await undo(page);
      else if (a.kind === 'redo')
        for (let i = 0; i < a.times; i += 1) await redo(page);
      else if (a.kind === 'dirty') await applyDirtyDsheet(page, a.start);
      else if (a.kind === 'paste' && a.mode in NO_DSHEET_PASTE)
        noDsheetControl(NO_DSHEET_PASTE[a.mode]!);
      else if (a.kind === 'paste')
        await {
          normal: pasteAt,
          values: pasteValuesAt,
          edit: pasteInEditor,
        }[a.mode as 'normal' | 'values' | 'edit'](page, a.at);
      else if (a.kind === 'clipboard') {
        await copySelection(page, a.at);
        Object.assign(edits, clipboardKeys(a.at, await readClipboard(page)));
      } else edits[a.at] = await editText(page, a.at);
    }
  return edits;
}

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
