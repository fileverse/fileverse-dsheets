import { accessToken, redact } from './auth';
import type { DirtyStart } from '../parity/model';

export const LOCALE = 'en_GB';
export const TIME_ZONE = 'UTC';
// Google reports the zone we ask for as UTC under its tz database name.
const UTC_NAMES = new Set(['UTC', 'Etc/UTC']);

export type CellData = {
  formattedValue?: string;
  userEnteredValue?: {
    formulaValue?: string;
    numberValue?: number;
    stringValue?: string;
    boolValue?: boolean;
  };
  effectiveValue?: {
    numberValue?: number;
    stringValue?: string;
    boolValue?: boolean;
    errorValue?: { type?: string; message?: string };
  };
  effectiveFormat?: {
    numberFormat?: { type?: string; pattern?: string };
    horizontalAlignment?: string;
  };
};

export type GridSheet = {
  properties: { title: string };
  data: {
    startRow?: number;
    startColumn?: number;
    rowData?: { values?: CellData[] }[];
  }[];
};

export type Deps = {
  fetchFn?: typeof fetch;
  getToken?: () => Promise<string>;
};

export const createBody = (title: string) => ({
  properties: { title, locale: LOCALE, timeZone: TIME_ZONE },
});

export const typeBody = (range: string, values: string[][]) => ({
  valueInputOption: 'USER_ENTERED' as const,
  data: [{ range, majorDimension: 'ROWS' as const, values }],
});

const colIndex = (letters: string) =>
  [...letters].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;

function gridRange(range: string, sheetId = 0) {
  const m = /^([A-Z]+)(\d+)(?::([A-Z]+)(\d+))?$/.exec(range);
  if (!m) throw new Error(`Not an A1 range: ${range}`);
  const [, c1, r1, c2 = c1, r2 = r1] = m;
  return {
    sheetId,
    startRowIndex: Number(r1) - 1,
    endRowIndex: Number(r2),
    startColumnIndex: colIndex(c1),
    endColumnIndex: colIndex(c2) + 1,
  };
}

const RULE_TYPES: Record<string, string> = {
  'Greater than': 'NUMBER_GREATER',
  'Greater than or equal to': 'NUMBER_GREATER_THAN_EQ',
  'Less than': 'NUMBER_LESS',
  'Less than or equal to': 'NUMBER_LESS_THAN_EQ',
  'Is equal to': 'NUMBER_EQ',
  'Is not equal to': 'NUMBER_NOT_EQ',
};

// A start state (spec 0.4) as one batchUpdate request. Google gets these
// through the API: they are setup, and what a case compares is the steps after.
export function dirtyRequest(start: DirtyStart, sheetId = 0): object {
  if (start.kind === 'merge')
    return {
      mergeCells: {
        range: gridRange(start.at, sheetId),
        mergeType: 'MERGE_ALL',
      },
    };
  if (start.kind === 'hide-row' || start.kind === 'hide-col') {
    const rows = start.kind === 'hide-row';
    const index = rows ? start.row - 1 : colIndex(start.col);
    return {
      updateDimensionProperties: {
        range: {
          sheetId,
          dimension: rows ? 'ROWS' : 'COLUMNS',
          startIndex: index,
          endIndex: index + 1,
        },
        properties: { hiddenByUser: true },
        fields: 'hiddenByUser',
      },
    };
  }
  if (start.kind === 'freeze') {
    const props: Record<string, number> = {};
    if (start.rows) props.frozenRowCount = start.rows;
    if (start.cols) props.frozenColumnCount = start.cols;
    if (!Object.keys(props).length)
      throw new Error('freeze needs rows or cols');
    return {
      updateSheetProperties: {
        properties: { sheetId, gridProperties: props },
        fields: Object.keys(props)
          .map((k) => `gridProperties.${k}`)
          .join(','),
      },
    };
  }
  if (start.kind === 'filter')
    return {
      setBasicFilter: { filter: { range: gridRange(start.at, sheetId) } },
    };
  const type = RULE_TYPES[start.condition];
  if (!type) throw new Error(`no Google rule type for "${start.condition}"`);
  return {
    addConditionalFormatRule: {
      rule: {
        ranges: [gridRange(start.at, sheetId)],
        booleanRule: {
          condition: { type, values: [{ userEnteredValue: start.value }] },
          format: { backgroundColor: { red: 1, green: 0.8, blue: 0.8 } },
        },
      },
      index: 0,
    },
  };
}

// A named range over `range`, as one batchUpdate request.
export const namedRangeRequest = (
  name: string,
  range: string,
  sheetId = 0,
) => ({
  addNamedRange: { namedRange: { name, range: gridRange(range, sheetId) } },
});

export const numberFormatRequest = (
  range: string,
  type: string,
  pattern: string,
) => ({
  repeatCell: {
    range: gridRange(range),
    cell: { userEnteredFormat: { numberFormat: { type, pattern } } },
    fields: 'userEnteredFormat.numberFormat',
  },
});

export const percentFormatRequest = (range: string) =>
  numberFormatRequest(range, 'PERCENT', '0.00%');

export const GRID_FIELDS =
  'sheets(properties(title),data(startRow,startColumn,rowData(values(' +
  'formattedValue,userEnteredValue,effectiveValue,' +
  'effectiveFormat(numberFormat,horizontalAlignment)))))';

// Messages name the operation and the status only: URLs hold sheet ids.
async function call(
  op: string,
  url: string,
  method: string,
  body: unknown,
  deps: Deps,
): Promise<unknown> {
  const fetchFn = deps.fetchFn ?? fetch;
  const token = await (deps.getToken ?? (() => accessToken(fetchFn)))();
  const res = await fetchFn(url, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok)
    throw new Error(
      `Google API ${op} failed with status ${res.status}: ${redact(text).slice(0, 200)}`,
    );
  return text ? JSON.parse(text) : {};
}

const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets';

export async function createSheet(
  title: string,
  deps: Deps = {},
): Promise<{ id: string; locale: string; timeZone: string }> {
  const r = (await call(
    'createSheet',
    SHEETS,
    'POST',
    createBody(title),
    deps,
  )) as {
    spreadsheetId: string;
    properties: { locale: string; timeZone: string };
  };
  const { locale, timeZone } = r.properties;
  if (locale !== LOCALE || !UTC_NAMES.has(timeZone))
    throw new Error(
      `Google created "${title}" with locale ${locale} and time zone ${timeZone}, ` +
        `expected ${LOCALE} and ${TIME_ZONE}. Stopping: results would not be comparable.`,
    );
  return { id: r.spreadsheetId, locale, timeZone };
}

export async function typeValues(
  id: string,
  range: string,
  values: string[][],
  deps: Deps = {},
): Promise<void> {
  await call(
    'typeValues',
    `${SHEETS}/${id}/values:batchUpdate`,
    'POST',
    typeBody(range, values),
    deps,
  );
}

export async function getGrid(
  id: string,
  ranges: string[],
  deps: Deps = {},
): Promise<GridSheet[]> {
  const q = new URLSearchParams();
  for (const r of ranges) q.append('ranges', r);
  q.set('includeGridData', 'true');
  q.set('fields', GRID_FIELDS);
  const r = (await call(
    'getGrid',
    `${SHEETS}/${id}?${q}`,
    'GET',
    undefined,
    deps,
  )) as {
    sheets?: GridSheet[];
  };
  return r.sheets ?? [];
}

export async function batchUpdate(
  id: string,
  requests: object[],
  deps: Deps = {},
): Promise<void> {
  await call(
    'batchUpdate',
    `${SHEETS}/${id}:batchUpdate`,
    'POST',
    { requests },
    deps,
  );
}

export async function trash(id: string, deps: Deps = {}): Promise<void> {
  await call(
    'trash',
    `https://www.googleapis.com/drive/v3/files/${id}`,
    'PATCH',
    { trashed: true },
    deps,
  );
}
