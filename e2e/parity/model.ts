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

export type ParityStep =
  | { do: 'type'; at: string; text: string; drive?: 'api' | 'ui' }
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
  | { do: 'edit'; at: string }; // enter edit mode, read the editor text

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
  return `${step.do} ${'at' in step ? step.at : step.to}`;
}
