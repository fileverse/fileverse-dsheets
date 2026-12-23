export const pasteModes = [
  'normal',
  'values',
  'edit',
  'format',
  'formula',
  'transpose',
  'column-widths',
] as const;
export type PasteMode = (typeof pasteModes)[number];

// A start state other than a clean sheet (spec 0.4). Google gets it through
// the API and dSheet through its UI: it is setup, not what a case compares.
export type DirtyStart =
  | { kind: 'merge'; at: string }
  | { kind: 'hide-row'; row: number }
  | { kind: 'hide-col'; col: string }
  | { kind: 'freeze'; rows?: number; cols?: number }
  | { kind: 'filter'; at: string }
  | { kind: 'rule'; at: string; condition: string; value: string };

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export function dirtyLabel(s: DirtyStart): string {
  switch (s.kind) {
    case 'merge':
      return `merge ${s.at}`;
    case 'hide-row':
      return `hide row ${s.row}`;
    case 'hide-col':
      return `hide column ${s.col}`;
    case 'freeze':
      return `freeze ${[
        s.rows ? plural(s.rows, 'row') : '',
        s.cols ? plural(s.cols, 'column') : '',
      ]
        .filter(Boolean)
        .join(' and ')}`;
    case 'filter':
      return `filter ${s.at}`;
    case 'rule':
      return `rule ${s.condition} ${s.value} on ${s.at}`;
  }
}

export type FormatKind =
  | 'percent'
  | 'currency'
  | 'decimal+'
  | 'decimal-'
  | 'number'
  | 'plain'
  | 'date'
  | 'clear-format'
  | 'scientific'
  | 'accounting'
  | 'financial'
  | 'currency-rounded'
  | 'time'
  | 'date-time'
  | 'duration'
  | 'custom'; // `pattern` holds the custom number format

// What a find or replace step searches for or writes: typed text, or the text
// a cell shows (`shown`), which each side reads from its own sheet, or the first
// half of it (`part`).
export type FindText = string | { shown: string; part?: 'half' };

export function resolveFindText(
  t: FindText,
  shownOf: (ref: string) => string | undefined,
): string {
  if (typeof t === 'string') return t;
  const shown = shownOf(t.shown);
  if (shown === undefined || shown === '')
    throw new Error(`${t.shown} shows no text to search for`);
  return t.part === 'half'
    ? shown.slice(0, Math.max(1, Math.floor(shown.length / 2)))
    : shown;
}

export type Axis = 'rows' | 'columns';

export type ParityStep =
  | { do: 'type'; at: string; text: string; drive?: 'api' | 'ui' }
  // A column of typed texts from `at` down; `null` leaves a cell alone. One API
  // write on Google (the quota is 60 writes a minute), one keyboard entry per
  // cell on dSheet, and per cell on Google with drive 'ui'.
  | {
      do: 'type-column';
      at: string;
      texts: (string | null)[];
      drive?: 'api' | 'ui';
    }
  | {
      do: 'format';
      at: string; // a cell, a range, whole columns (A:A) or whole rows (2:2)
      kind: FormatKind;
      pattern?: string;
      noChangeOk?: boolean;
    }
  | { do: 'undo'; times?: number }
  | { do: 'redo'; times?: number }
  | { do: 'dirty'; start: DirtyStart }
  | { do: 'wrap'; at: string; mode: 'wrap' | 'clip' } // overflow is the default
  | { do: 'fill'; from: string; to: string }
  | { do: 'move'; from: string; to: string } // drag the selection border
  | { do: 'clear'; at: string } // the Delete key
  // Content from outside; `edit` pastes into the open cell editor.
  | {
      do: 'paste-text';
      at: string;
      text: string;
      html?: string;
      edit?: boolean;
    }
  | { do: 'clipboard'; at: string } // copy, then compare the payload
  | { do: 'copy'; at: string }
  | { do: 'paste'; at: string; mode?: PasteMode }
  | {
      do: 'cross-paste';
      from: 'dsheet' | 'gsheets';
      range: string;
      to: string;
    }
  // Sort a range by the column it starts in (Data > Sort range on Google, the
  // toolbar's Sort Range on dSheet).
  | { do: 'sort'; at: string; dir: 'asc' | 'desc' }
  // Find and replace, replace all, in a specific range. Find alone leaves no
  // trace a snapshot can read, so the cells it would match are read after a
  // replace all.
  | {
      do: 'find-replace';
      find: FindText;
      replace: FindText;
      in: string;
      matchCase?: boolean;
      entireCell?: boolean;
      formulas?: boolean;
    }
  // Insert rows above, or columns left of, `at` (a row number or a column
  // letter), `count` at once; or delete `count` from `at` on. The selection is
  // whole rows or columns, as a user makes it.
  | {
      do: 'insert' | 'delete';
      axis: Axis;
      at: string;
      count?: number;
    }
  // Delete the rows of separate picks, made with Ctrl/Cmd in the order given:
  // row blocks on the row headers, or cells and ranges in the grid. All of
  // them must be on screen at once.
  | {
      do: 'delete-picked';
      rows?: RowBlock[];
      cells?: string[];
      via: PickedVia;
    }
  // A named range over `at`. Google gets it through the API, dSheet through
  // its named ranges panel.
  | { do: 'name'; name: string; at: string }
  | { do: 'edit'; at: string }; // enter edit mode, read the editor text

export type RowBlock = { at: string; count?: number };
export type PickedBlock = { at: string; count: number };
export type PickedVia = 'header-menu' | 'cell-menu' | 'shortcut';

export type ParityCase = {
  id: string;
  title: string;
  ticket: string;
  phase: 'create' | 'modify' | 'reuse'; // the TEC-2121 structure
  steps: ParityStep[];
  // Replaces `steps` on the Google side: for the planted oracle case, and for
  // calibration, which also types through the API there.
  googleSteps?: ParityStep[];
  // Two Google ranges of the same shape that must read identically.
  calibrate?: { ui: string; api: string };
  read: string[]; // cell ranges to compare
  tolerance?: number; // floating-point cases only
};

export const parityCase = (
  p: Omit<ParityCase, 'phase'> & { phase?: ParityCase['phase'] },
): ParityCase => ({ ...p, phase: p.phase ?? 'create' });

export function repeatCount(times: number | undefined): number {
  const n = times ?? 1;
  if (!Number.isInteger(n) || n < 1 || n > 50)
    throw new Error('times must be a whole number from 1 to 50');
  return n;
}

// The cell `n` rows below `ref`.
export function cellBelow(ref: string, n: number): string {
  const m = /^([A-Z]+)(\d+)$/.exec(ref);
  if (!m) throw new Error(`Not a cell: ${ref}`);
  return `${m[1]}${Number(m[2]) + n}`;
}

export function customPattern(step: {
  kind: FormatKind;
  pattern?: string;
}): string | undefined {
  if (step.kind !== 'custom') return undefined;
  if (!step.pattern) throw new Error('a custom format needs a pattern');
  return step.pattern;
}

// What the progress message shows while a step runs.
export function stepLabel(step: ParityStep): string {
  if (step.do === 'undo' || step.do === 'redo')
    return `${step.do} x${step.times ?? 1}`;
  if (step.do === 'dirty') return `dirty ${dirtyLabel(step.start)}`;
  if (step.do === 'find-replace') return `find-replace ${step.in}`;
  if (step.do === 'insert' || step.do === 'delete')
    return `${step.do} ${step.axis} ${step.at}${
      step.count && step.count > 1 ? ` x${step.count}` : ''
    }`;
  if (step.do === 'delete-picked') {
    const picks =
      step.cells ??
      (step.rows ?? []).map(
        (b) => `${b.at}${b.count && b.count > 1 ? ` x${b.count}` : ''}`,
      );
    const what = step.cells ? 'cells' : 'rows';
    return `delete picked ${what} ${picks.join(' + ')} by ${step.via}`;
  }
  if (step.do === 'name') return `name ${step.name} ${step.at}`;
  return `${step.do} ${'at' in step ? step.at : step.to}`;
}

export type FindReplaceAction = {
  kind: 'find-replace';
  find: FindText;
  replace: FindText;
  in: string;
  matchCase?: boolean;
  entireCell?: boolean;
  formulas?: boolean;
};

// The same action on both sides, with the option flags kept only when set.
export function findReplaceAction(
  step: Extract<ParityStep, { do: 'find-replace' }>,
): FindReplaceAction {
  return {
    kind: 'find-replace',
    find: step.find,
    replace: step.replace,
    in: step.in,
    ...(step.matchCase && { matchCase: true }),
    ...(step.entireCell && { entireCell: true }),
    ...(step.formulas && { formulas: true }),
  };
}

const colNumber = (letters: string) =>
  [...letters].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);

const colLetters = (n: number): string =>
  n <= 0
    ? ''
    : colLetters(Math.floor((n - 1) / 26)) +
      String.fromCharCode(65 + ((n - 1) % 26));

export function structureCount(count: number | undefined): number {
  const n = count ?? 1;
  if (!Number.isInteger(n) || n < 1 || n > 1000)
    throw new Error('count must be a whole number from 1 to 1000');
  return n;
}

// The whole rows or columns an insert or delete selects: 3 rows from 2 are
// "2:4", 3 columns from B are "B:D".
export function structureRange(axis: Axis, at: string, count?: number): string {
  const n = structureCount(count);
  if (axis === 'rows') {
    if (!/^[1-9]\d*$/.test(at))
      throw new Error(`a row step needs a row number, not "${at}"`);
    return `${at}:${Number(at) + n - 1}`;
  }
  if (!/^[A-Z]{1,3}$/.test(at))
    throw new Error(`a column step needs a column letter, not "${at}"`);
  return `${at}:${colLetters(colNumber(at) + n - 1)}`;
}

export type StructureAction = {
  kind: 'structure';
  op: 'insert' | 'delete';
  axis: Axis;
  at: string;
  count: number;
};

export type PickedAction = {
  kind: 'delete-picked';
  via: PickedVia;
  rows?: PickedBlock[];
  cells?: string[];
};

function pickedBlocks(rows: RowBlock[]): PickedBlock[] {
  const taken = new Set<number>();
  return rows.map(({ at, count }) => {
    structureRange('rows', at, count);
    const n = structureCount(count);
    for (let row = Number(at); row < Number(at) + n; row += 1) {
      if (taken.has(row)) throw new Error(`row blocks overlap at row ${row}`);
      taken.add(row);
    }
    return { at, count: n };
  });
}

function checkCells(cells: string[]) {
  for (const pick of cells) {
    const m = /^([A-Z]+)(\d+)(?::([A-Z]+)(\d+))?$/.exec(pick);
    const ordered =
      m &&
      (!m[3] ||
        (colNumber(m[1]) <= colNumber(m[3]) && Number(m[2]) <= Number(m[4])));
    if (!ordered)
      throw new Error(`Not a cell or a range, top left first: ${pick}`);
  }
}

export function pickedAction(
  step: Extract<ParityStep, { do: 'delete-picked' }>,
): PickedAction {
  const { via, rows, cells } = step;
  if (!rows?.length === !cells?.length)
    throw new Error('delete-picked takes either rows or cells');
  if (cells) {
    if (via === 'header-menu')
      throw new Error('the header menu needs rows picked on the row headers');
    checkCells(cells);
    return { kind: 'delete-picked', via, cells };
  }
  return { kind: 'delete-picked', via, rows: pickedBlocks(rows!) };
}

// What Google's Name Box reads once the picks are made: the last one.
export function lastPickRef({ rows, cells }: PickedAction): string {
  if (cells) return cells[cells.length - 1];
  const { from, to } = headerPicks(rows!).at(-1)!;
  return `${from}:${to}`;
}

export type DragPick<T> = { from: T; to: T; add: boolean };

// One drag per pick, from its first row or cell to its last, with Ctrl/Cmd for
// every pick after the first.
export const headerPicks = (blocks: PickedBlock[]): DragPick<number>[] =>
  blocks.map(({ at, count }, i) => ({
    from: Number(at),
    to: Number(at) + count - 1,
    add: i > 0,
  }));

export const cellPicks = (cells: string[]): DragPick<string>[] =>
  cells.map((range, i) => {
    const [from, to = from] = range.split(':');
    return { from, to, add: i > 0 };
  });

// The same action on both sides; the position and count are checked here.
export function structureAction(
  step: Extract<ParityStep, { do: 'insert' | 'delete' }>,
): StructureAction {
  structureRange(step.axis, step.at, step.count);
  return {
    kind: 'structure',
    op: step.do,
    axis: step.axis,
    at: step.at,
    count: structureCount(step.count),
  };
}

export type NameAction = { kind: 'name'; name: string; at: string };
