export type RawCellObject = {
  v?: unknown;
  m?: unknown;
  f?: unknown;
  ct?: { fa?: unknown; t?: unknown; s?: { v?: unknown }[] };
  bl?: unknown;
  it?: unknown;
  ff?: unknown;
  fs?: unknown;
  fc?: unknown;
  bg?: unknown;
  ht?: unknown;
  qp?: unknown;
  vt?: unknown;
  tb?: unknown;
  cl?: unknown;
  un?: unknown;
  tr?: unknown;
  hl?: unknown;
  ps?: unknown;
};

export type RawCell = null | string | number | boolean | RawCellObject;

export type RawConfig = {
  merge?: Record<string, { r: number; c: number; rs: number; cs: number }>;
  rowhidden?: Record<string, unknown>;
  colhidden?: Record<string, unknown>;
  rowlen?: Record<string, number>;
  columnlen?: Record<string, number>;
  borderInfo?: unknown[];
  cellFormatRanges?: unknown[];
};

export type RawSheet = {
  name: string;
  id?: string | null;
  order: number;
  hide: number;
  data: RawCell[][] | null;
  celldata: { r: number; c: number; v: RawCell }[] | null;
  config: RawConfig;
  frozen: unknown;
  filter?: unknown;
  filter_select?: unknown;
  luckysheet_conditionformat_save?: unknown[];
  dataVerification?: unknown;
  dataVerificationDefs?: unknown[];
  hyperlink?: unknown;
};

export type CellSnap = {
  text: string | null;
  formula: string | null;
  value: string | number | boolean | null;
  style?: string;
  align?: 'left' | 'center' | 'right';
  numberFormat?: string;
};

export type TabSnap = {
  name: string;
  hidden: boolean;
  cells: Record<string, CellSnap>;
  merges: string[];
  hiddenRows: number[];
  hiddenCols: string[];
  rowHeights: Record<string, number>;
  colWidths: Record<string, number>;
  frozen: string | null;
  borders?: string[];
  formatRanges?: string[];
  rules?: string[];
  validations?: Record<string, string>;
  filter?: string | null;
  hyperlinks?: Record<string, string>;
};

export type Snapshot = { tabs: TabSnap[]; names?: string[] };

export type Checkpoint = { label: string; snap: Snapshot };
