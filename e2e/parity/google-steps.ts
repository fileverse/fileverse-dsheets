import type { Page } from '@playwright/test';
import { batchUpdate, dirtyRequest, getGrid, typeValues } from '../gsheets/api';
import { snapshotFromGrid } from '../gsheets/read';
import {
  applyFormatG,
  clearG,
  moveG,
  copyG,
  editTextG,
  fillG,
  historyG,
  pasteG,
  typeAtG,
  wrapG,
  type GFormat,
} from '../gsheets/ui';
import type { Snapshot } from '../read/types';
import { readClipboard, writeClipboard } from '../ui/clipboard';
import { clipboardKeys } from './clipboard-shape';
import {
  customPattern,
  repeatCount,
  type DirtyStart,
  type ParityStep,
  type PasteMode,
} from './model';

export type GoogleAction =
  | { kind: 'api-type'; at: string; text: string }
  | { kind: 'ui-type'; at: string; text: string }
  | { kind: 'format'; at: string; fmt: GFormat; pattern?: string }
  | { kind: 'undo'; times: number }
  | { kind: 'redo'; times: number }
  | { kind: 'dirty'; start: DirtyStart }
  | { kind: 'wrap'; at: string; mode: 'wrap' | 'clip' }
  | { kind: 'fill'; from: string; to: string }
  | { kind: 'move'; from: string; to: string }
  | { kind: 'clear'; at: string }
  | {
      kind: 'paste-text';
      at: string;
      text: string;
      html?: string;
      edit?: boolean;
    }
  | { kind: 'clipboard'; at: string }
  | { kind: 'copy'; at: string }
  | { kind: 'paste'; at: string; mode: PasteMode }
  | { kind: 'edit'; at: string };

// Pure: what the Google driver does for one step. Typed input goes through the
// API unless the step asks for the UI; everything else is a UI gesture.
export function googleActions(step: ParityStep): GoogleAction[] {
  switch (step.do) {
    case 'type':
      return [
        {
          kind: step.drive === 'ui' ? 'ui-type' : 'api-type',
          at: step.at,
          text: step.text,
        },
      ];
    case 'format':
      return [
        {
          kind: 'format',
          at: step.at,
          fmt: step.kind,
          ...(customPattern(step) && { pattern: step.pattern }),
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
      return step.from === 'gsheets'
        ? [
            { kind: 'copy', at: step.range },
            { kind: 'paste', at: step.to, mode: 'normal' },
          ]
        : [{ kind: 'paste', at: step.to, mode: 'normal' }];
    case 'edit':
      return [{ kind: 'edit', at: step.at }];
  }
}

// Runs the steps in the open Google sheet. Returns the editor text of every
// `edit` step, keyed by cell, as the dSheet driver does.
export async function runGoogleSteps(
  ctx: { page: Page; id: string },
  steps: ParityStep[],
): Promise<Record<string, string>> {
  const edits: Record<string, string> = {};
  for (const step of steps)
    for (const a of googleActions(step)) {
      if (a.kind === 'api-type') await typeValues(ctx.id, a.at, [[a.text]]);
      else if (a.kind === 'ui-type') await typeAtG(ctx.page, a.at, a.text);
      else if (a.kind === 'format')
        await applyFormatG(ctx.page, a.at, a.fmt, a.pattern);
      else if (a.kind === 'undo' || a.kind === 'redo')
        await historyG(ctx.page, a.kind, a.times);
      else if (a.kind === 'dirty')
        await batchUpdate(ctx.id, [dirtyRequest(a.start)]);
      else if (a.kind === 'wrap') await wrapG(ctx.page, a.at, a.mode);
      else if (a.kind === 'fill') await fillG(ctx.page, a.from, a.to);
      else if (a.kind === 'move') await moveG(ctx.page, a.from, a.to);
      else if (a.kind === 'clear') await clearG(ctx.page, a.at);
      else if (a.kind === 'paste-text') {
        await writeClipboard(ctx.page, { text: a.text, html: a.html });
        await pasteG(ctx.page, a.at, a.edit ? 'edit' : 'normal');
      } else if (a.kind === 'clipboard') {
        await copyG(ctx.page, a.at);
        Object.assign(
          edits,
          clipboardKeys(a.at, await readClipboard(ctx.page)),
        );
      } else if (a.kind === 'copy') await copyG(ctx.page, a.at);
      else if (a.kind === 'paste') await pasteG(ctx.page, a.at, a.mode);
      else edits[a.at] = await editTextG(ctx.page, a.at);
    }
  return edits;
}

export async function readGoogle(
  id: string,
  ranges: string[],
): Promise<Snapshot> {
  return snapshotFromGrid(await getGrid(id, ranges));
}
