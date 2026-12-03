export type RawCell =
  | null
  | string
  | number
  | boolean
  | {
      v?: unknown;
      m?: unknown;
      f?: unknown;
      ct?: { t?: unknown; s?: { v?: unknown }[] };
    };

export type RawConfig = {
  merge?: Record<string, { r: number; c: number; rs: number; cs: number }>;
  rowhidden?: Record<string, unknown>;
  colhidden?: Record<string, unknown>;
  rowlen?: Record<string, number>;
  columnlen?: Record<string, number>;
};

export type RawSheet = {
  name: string;
  order: number;
  hide: number;
  data: RawCell[][] | null;
  celldata: { r: number; c: number; v: RawCell }[] | null;
  config: RawConfig;
  frozen: unknown;
};

export type CellSnap = {
  text: string | null;
  formula: string | null;
  value: string | number | boolean | null;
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
};

export type Snapshot = { tabs: TabSnap[] };
