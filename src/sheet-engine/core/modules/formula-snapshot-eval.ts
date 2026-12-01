// @ts-ignore
import { Parser, ERROR_REF } from '@sheet-engine/formula-parser';
import type { Cell, CellMatrix } from '../types';
import {
  cellAsFormulaValue,
  cryptoUnitOfCell,
  formulaOutput,
  normalizeDateArithmeticForParser,
  prepareFormulaText,
  readRangeForFormula,
} from './formula-common';
import { sliceRangeFragmentForOrigin } from './formula-range-cache';
import type { WideRange } from './formula-transitive-deps';
import { detectErrorFromValue } from './validation';

export type SnapshotSheet = {
  id: string;
  name: string;
  data: CellMatrix | null | undefined;
};

export type SnapshotFormulaCell = {
  r: number;
  c: number;
  id: string;
  calc_funcStr: string;
};

export type SnapshotFormulaResult = {
  r: number;
  c: number;
  id: string;
  v: unknown;
  f: string;
  spe?: unknown;
  deps: string[];
  isError: boolean;
  /** The message of the cell's error, as the main thread sets it; absent when it has none. */
  errorMessage?: string;
  /** Ranges over the dependency cap, which give no cell dependencies. */
  wideRanges?: WideRange[];
  /** Read a sheet name that doesn't exist; the main thread keeps it on every commit's run list (C8). */
  unresolvedSheetRef?: boolean;
};

export type SnapshotEvalInput = {
  sheets: SnapshotSheet[];
  execFunctionGlobalData: Record<string, { v: unknown; f: unknown }>;
  formulas: SnapshotFormulaCell[];
  /** Workbook-level named ranges for VARIABLE resolution. */
  definedNames?: Array<{
    name: string;
    sheetId: string;
    range: { row: [number, number]; column: [number, number] };
    scope?: 'workbook' | 'sheet';
    localSheetId?: string;
  }>;
};

export type SnapshotEvalOutput = {
  execFunctionGlobalData: Record<string, { v: unknown; f: unknown }>;
  results: SnapshotFormulaResult[];
};

function getSheetIdByName(
  sheetsByName: Map<string, string>,
  name: string,
): string | null {
  return sheetsByName.get(name) ?? null;
}

function resolveDefinedName(
  definedNames: SnapshotEvalInput['definedNames'],
  name: string,
  formulaSheetId?: string,
) {
  const key = name.trim().toLowerCase();
  if (!key) return null;
  const matches = (definedNames || []).filter(
    (dn) => dn.name.toLowerCase() === key,
  );
  if (matches.length === 0) return null;
  if (formulaSheetId) {
    const sheetLocal = matches.find(
      (dn) => dn.scope === 'sheet' && dn.localSheetId === formulaSheetId,
    );
    if (sheetLocal) return sheetLocal;
  }
  return matches.find((dn) => dn.scope !== 'sheet') ?? matches[0] ?? null;
}

/** A range over this many cells gives no cell dependencies, as on the main thread. */
const MAX_RANGE_DEPS = 10_000;

/** Worker-safe formula evaluation against plain sheet snapshots (no React/immer). */
export function evalFormulasInSnapshot(
  input: SnapshotEvalInput,
): SnapshotEvalOutput {
  const dataBySheetId = new Map<string, CellMatrix | null | undefined>();
  const sheetsByName = new Map<string, string>();
  for (const sheet of input.sheets) {
    dataBySheetId.set(sheet.id, sheet.data);
    if (sheet.name && !sheetsByName.has(sheet.name)) {
      sheetsByName.set(sheet.name, sheet.id);
    }
  }

  const globalData = { ...input.execFunctionGlobalData };
  const parser: any = new Parser();
  let activeDeps: Set<string> | null = null;
  let unresolvedSheetRef = false;
  let wideRanges: WideRange[] = [];

  const toCellKey = (sheetId: string, r: number, c: number) =>
    `${sheetId}:${r}:${c}`;
  const recordDep = (key: string) => {
    activeDeps?.add(key);
  };
  // Dependencies as the main thread records them: every cell of a range up to
  // the cap, the formula's own included (inside its own range it is on a
  // cycle); for a larger range only the formula's own cell, and the range.
  const readRange = (
    sheetId: string,
    startRow: number,
    endRow: number,
    startCol: number,
    endCol: number,
    wide: WideRange,
    options: { row?: number; column?: number },
  ) => {
    const flowdata = dataBySheetId.get(sheetId);
    if ((endRow - startRow + 1) * (endCol - startCol + 1) <= MAX_RANGE_DEPS) {
      for (let row = startRow; row <= endRow; row += 1) {
        for (let col = startCol; col <= endCol; col += 1) {
          recordDep(toCellKey(sheetId, row, col));
        }
      }
    } else {
      wideRanges.push(wide);
      const { row, column } = options;
      if (
        row != null &&
        column != null &&
        row >= startRow &&
        row <= endRow &&
        column >= startCol &&
        column <= endCol
      ) {
        recordDep(toCellKey(sheetId, row, column));
      }
    }
    return readRangeForFormula(
      (row, col) =>
        (globalData[`${row}_${col}_${sheetId}`] || flowdata?.[row]?.[col]) as
          | Cell
          | null
          | undefined,
      startRow,
      endRow,
      startCol,
      endCol,
    );
  };

  parser.on('callCellValue', (cellCoord: any, options: any, done: any) => {
    const sheetId =
      cellCoord.sheetName == null
        ? options.sheetId
        : getSheetIdByName(sheetsByName, cellCoord.sheetName);
    if (sheetId == null) {
      unresolvedSheetRef = true;
      throw Error(ERROR_REF);
    }
    recordDep(toCellKey(sheetId, cellCoord.row.index, cellCoord.column.index));
    const flowdata = dataBySheetId.get(sheetId);
    const cacheKey = `${cellCoord.row.index}_${cellCoord.column.index}_${sheetId}`;
    const cell =
      globalData[cacheKey] || flowdata?.[cellCoord.row.index]?.[cellCoord.column.index];
    const unit = cryptoUnitOfCell(cell as Cell);
    done(
      cellAsFormulaValue(cell as Cell),
      unit?.cryptoDenomination,
      unit?.cryptoDecimal,
    );
  });

  parser.on(
    'callRangeValue',
    (startCellCoord: any, endCellCoord: any, options: any, done: any) => {
      const sheetId =
        startCellCoord.sheetName == null
          ? options.sheetId
          : getSheetIdByName(sheetsByName, startCellCoord.sheetName);
      if (sheetId == null) {
        unresolvedSheetRef = true;
        throw Error(ERROR_REF);
      }
      const flowdata = dataBySheetId.get(sheetId);
      let startRow = startCellCoord.row.index;
      let endRow = endCellCoord.row.index;
      let startCol = startCellCoord.column.index;
      let endCol = endCellCoord.column.index;
      const emptyRow = startRow === -1 || endRow === -1;
      const emptyCol = startCol === -1 || endCol === -1;
      if (emptyRow) {
        startRow = 0;
        endRow = flowdata?.length ?? 0;
      }
      if (emptyCol) {
        startCol = 0;
        endCol = flowdata?.[0]?.length ?? 0;
      }
      if (emptyRow && emptyCol) throw Error(ERROR_REF);

      const built = readRange(
        sheetId,
        startRow,
        endRow,
        startCol,
        endCol,
        {
          sheetId,
          startRow,
          endRow: emptyRow ? Infinity : endRow,
          startCol,
          endCol: emptyCol ? Infinity : endCol,
        },
        options,
      );
      done(
        sliceRangeFragmentForOrigin(
          built.fragment,
          startRow,
          startCol,
          options.sheetId === sheetId ? options.row : null,
          options.sheetId === sheetId ? options.column : null,
        ),
        built.cryptoDenomination,
        built.cryptoDecimal,
      );
    },
  );

  parser.on('callVariable', (name: string, done: (value: unknown) => void) => {
    const options = parser.options || {};
    const dn = resolveDefinedName(
      input.definedNames,
      name,
      options.sheetId,
    );
    if (!dn) return;

    const sheetId = dn.sheetId;
    const startRow = dn.range.row[0];
    const endRow = dn.range.row[1];
    const startCol = dn.range.column[0];
    const endCol = dn.range.column[1];
    const flowdata = dataBySheetId.get(sheetId);

    const isSingle = startRow === endRow && startCol === endCol;
    if (isSingle) {
      recordDep(toCellKey(sheetId, startRow, startCol));
      const cell =
        globalData[`${startRow}_${startCol}_${sheetId}`] ||
        flowdata?.[startRow]?.[startCol];
      // An empty cell is null: the parser reads undefined as an unknown name.
      done(cellAsFormulaValue(cell as Cell) ?? null);
      return;
    }

    const built = readRange(
      sheetId,
      startRow,
      endRow,
      startCol,
      endCol,
      { sheetId, startRow, endRow, startCol, endCol },
      options,
    );
    if (built.cryptoDenomination && built.cryptoDenomination !== 'Error') {
      parser.cryptoDenomination = built.cryptoDenomination;
      parser.cryptoDecimals = built.cryptoDecimal;
    }
    done(
      sliceRangeFragmentForOrigin(
        built.fragment,
        startRow,
        startCol,
        options.sheetId === sheetId ? options.row : null,
        options.sheetId === sheetId ? options.column : null,
      ),
    );
  });

  const results: SnapshotFormulaResult[] = [];

  for (const formula of input.formulas) {
    const originKey = `${formula.id}:${formula.r}:${formula.c}`;
    activeDeps = new Set<string>();
    unresolvedSheetRef = false;
    wideRanges = [];
    const prepared = prepareFormulaText(
      formula.calc_funcStr.startsWith('=')
        ? formula.calc_funcStr
        : `=${formula.calc_funcStr}`,
    );
    let outputValue: unknown = prepared.early;
    let isError = false;
    let errorMessage: string | undefined;
    if (prepared.early === null) {
      let parsedResponse: { error: unknown; result: unknown };
      try {
        parsedResponse = parser.parse(
          normalizeDateArithmeticForParser(prepared.text.substring(1)),
          { sheetId: formula.id, row: formula.r, column: formula.c },
        );
      } catch {
        parsedResponse = { error: '#ERROR', result: '#ERROR' };
      }
      const output = formulaOutput(
        parsedResponse.error,
        parsedResponse.result,
        {
          denomination: parser.cryptoDenomination,
          decimals: parser.cryptoDecimals,
        },
      );
      outputValue = output.value;
      isError = output.isError;
      // A plain object lookup: a value such as `constructor` finds a function.
      const detected: unknown = detectErrorFromValue(String(output.shown));
      const detectedErrorFromValue =
        typeof detected === 'string' ? detected : undefined;
      if (isError || detectedErrorFromValue) {
        errorMessage =
          String(parsedResponse.error ?? '') ||
          detectedErrorFromValue ||
          'Unknown Error';
      }
    }
    const deps = Array.from(activeDeps);
    activeDeps = null;
    const f = formula.calc_funcStr;

    globalData[`${formula.r}_${formula.c}_${formula.id}`] = {
      v: outputValue,
      f,
    };

    results.push({
      r: formula.r,
      c: formula.c,
      id: formula.id,
      v: outputValue,
      f,
      deps,
      isError,
      ...(errorMessage !== undefined ? { errorMessage } : {}),
      ...(wideRanges.length > 0 ? { wideRanges } : {}),
      ...(unresolvedSheetRef ? { unresolvedSheetRef: true } : {}),
    });
  }

  return { execFunctionGlobalData: globalData, results };
}
