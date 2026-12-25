import type { Page } from '@playwright/test';
import { focusGrid } from '../ui/sheet';
import { selectRange } from '../ui/grid';
import { openColMenu, openRowMenu } from '../ui/menus';
import { settleAfter } from '../ui/guard';
import { addRule, createFilter } from '../ui/panels';
import { mergeCells } from '../ui/toolbar';
import type { DirtyStart } from './model';

// A control dSheet does not have stops the case with this message, so the
// verdict is BLOCKED and says why, instead of the step being faked.
export const noDsheetControl = (what: string): never => {
  throw new Error(`dSheet has no control for ${what}`);
};

// Start states (spec 0.4). Nothing here is compared; it sets the sheet up.
export async function applyDirtyDsheet(page: Page, start: DirtyStart) {
  if (start.kind === 'merge') {
    await selectRange(page, start.at);
    await mergeCells(page, 'Merge all', settleAfter);
  } else if (start.kind === 'hide-row') {
    await openRowMenu(page, start.row, 'Hide selected Row');
    await focusGrid(page);
  } else if (start.kind === 'hide-col') {
    await openColMenu(page, start.col, 'Hide selected Column');
    await focusGrid(page);
  } else if (start.kind === 'freeze') {
    if (start.rows) {
      await openRowMenu(page, start.rows, 'Freeze upto current row');
      await focusGrid(page);
    }
    if (start.cols) {
      await openColMenu(
        page,
        columnLetter(start.cols),
        'Freeze upto current column',
      );
      await focusGrid(page);
    }
  } else if (start.kind === 'filter') {
    await createFilter(page, start.at, settleAfter);
  } else {
    await addRule(page, start.at, start.condition, start.value, settleAfter);
  }
}

export function columnLetter(count: number): string {
  let n = count;
  let out = '';
  while (n > 0) {
    out = String.fromCharCode(65 + ((n - 1) % 26)) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}
