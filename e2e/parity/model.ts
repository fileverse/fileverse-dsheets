export type ParityStep =
  | { do: 'type'; at: string; text: string; drive?: 'api' | 'ui' }
  | {
      do: 'format';
      at: string;
      kind:
        | 'percent'
        | 'currency'
        | 'decimal+'
        | 'decimal-'
        | 'number'
        | 'plain'
        | 'date'
        | 'clear-format';
      noChangeOk?: boolean;
    }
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
  | { do: 'paste'; at: string; mode?: 'normal' | 'values' | 'edit' }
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
