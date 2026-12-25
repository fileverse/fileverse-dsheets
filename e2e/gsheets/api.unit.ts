import { test, expect } from '@playwright/test';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { accessToken, redact } from './auth';
import {
  createBody,
  createSheet,
  getGrid,
  numberFormatRequest,
  percentFormatRequest,
  trash,
  typeBody,
  typeValues,
} from './api';

const CLIENT_SECRET = 'GOCSPX-fakeClientSecretForTests123';
const REFRESH = '1//0gFakeRefreshTokenForTests-abcdefghij';
const ACCESS = 'ya29.a0FakeAccessTokenForTests_xyz';
const SHEET_ID = '1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_AbCdE';

const tokenFile = () => {
  const file = path.join(
    mkdtempSync(path.join(tmpdir(), 'gs-auth-')),
    't.json',
  );
  writeFileSync(
    file,
    JSON.stringify({
      client_id: '123-fake.apps.googleusercontent.com',
      client_secret: CLIENT_SECRET,
      refresh_token: REFRESH,
    }),
  );
  return file;
};

type Call = { url: string; init: RequestInit };
const fakeFetch = (status: number, body: unknown, calls: Call[] = []) =>
  (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    return new Response(
      typeof body === 'string' ? body : JSON.stringify(body),
      {
        status,
      },
    );
  }) as typeof fetch;

const deps = (fetchFn: typeof fetch) => ({
  fetchFn,
  getToken: async () => 'fake-bearer',
});

test('a new sheet is created in en_GB and UTC', () => {
  const body = createBody('007 - 001 - 2026-12-15');
  expect(body.properties).toEqual({
    title: '007 - 001 - 2026-12-15',
    locale: 'en_GB',
    timeZone: 'UTC',
  });
});

test('typed values use USER_ENTERED', () => {
  const body = typeBody('A1:B1', [['5%', 'abc']]);
  expect(body.valueInputOption).toBe('USER_ENTERED');
  expect(body.data).toEqual([
    { range: 'A1:B1', majorDimension: 'ROWS', values: [['5%', 'abc']] },
  ]);
});

test('format requests turn A1 ranges into grid ranges', () => {
  expect(percentFormatRequest('B2:C3')).toEqual({
    repeatCell: {
      range: {
        sheetId: 0,
        startRowIndex: 1,
        endRowIndex: 3,
        startColumnIndex: 1,
        endColumnIndex: 3,
      },
      cell: {
        userEnteredFormat: {
          numberFormat: { type: 'PERCENT', pattern: '0.00%' },
        },
      },
      fields: 'userEnteredFormat.numberFormat',
    },
  });
  const one = numberFormatRequest('AA10', 'CURRENCY', '$#,##0.00');
  expect(one.repeatCell.range).toMatchObject({
    startRowIndex: 9,
    endRowIndex: 10,
    startColumnIndex: 26,
    endColumnIndex: 27,
  });
  expect(() => numberFormatRequest('nonsense', 'NUMBER', '0')).toThrow(
    'nonsense',
  );
});

test('createSheet returns the id, locale and time zone', async () => {
  const calls: Call[] = [];
  const f = fakeFetch(
    200,
    {
      spreadsheetId: SHEET_ID,
      properties: { locale: 'en_GB', timeZone: 'UTC' },
    },
    calls,
  );
  expect(await createSheet('t', deps(f))).toEqual({
    id: SHEET_ID,
    locale: 'en_GB',
    timeZone: 'UTC',
  });
  expect(calls[0].url).toBe('https://sheets.googleapis.com/v4/spreadsheets');
  expect(calls[0].init.method).toBe('POST');
  expect(new Headers(calls[0].init.headers).get('authorization')).toBe(
    'Bearer fake-bearer',
  );
});

test('a sheet that comes back in another locale or time zone stops the run', async () => {
  const wrongLocale = fakeFetch(200, {
    spreadsheetId: SHEET_ID,
    properties: { locale: 'en_US', timeZone: 'UTC' },
  });
  await expect(createSheet('t', deps(wrongLocale))).rejects.toThrow('en_GB');
  const wrongZone = fakeFetch(200, {
    spreadsheetId: SHEET_ID,
    properties: { locale: 'en_GB', timeZone: 'Europe/London' },
  });
  await expect(createSheet('t', deps(wrongZone))).rejects.toThrow('UTC');
  const err = await createSheet('t', deps(wrongLocale)).catch((e: Error) => e);
  expect((err as Error).message).not.toContain(SHEET_ID);
});

test('Etc/UTC is accepted as UTC', async () => {
  const f = fakeFetch(200, {
    spreadsheetId: SHEET_ID,
    properties: { locale: 'en_GB', timeZone: 'Etc/UTC' },
  });
  expect((await createSheet('t', deps(f))).timeZone).toBe('Etc/UTC');
});

test('typeValues, getGrid and trash call the right endpoints', async () => {
  const calls: Call[] = [];
  const f = fakeFetch(200, { sheets: [] }, calls);
  await typeValues(SHEET_ID, 'A1', [['5']], deps(f));
  await getGrid(SHEET_ID, ['A1:B2'], deps(f));
  await trash(SHEET_ID, deps(f));
  expect(calls[0].url).toBe(
    `https://sheets.googleapis.com/v4/spreadsheets/${SHEET_ID}/values:batchUpdate`,
  );
  expect(calls[0].init.method).toBe('POST');
  expect(calls[1].url).toContain(`/v4/spreadsheets/${SHEET_ID}?`);
  expect(calls[1].url).toContain('includeGridData=true');
  expect(calls[1].url).toContain('ranges=A1%3AB2');
  expect(calls[2].url).toBe(
    `https://www.googleapis.com/drive/v3/files/${SHEET_ID}`,
  );
  expect(calls[2].init.method).toBe('PATCH');
  expect(JSON.parse(String(calls[2].init.body))).toEqual({ trashed: true });
});

test('an API failure message has the status but no sheet id or body secrets', async () => {
  const f = fakeFetch(403, `denied for ${SHEET_ID} with ${ACCESS}`);
  const err = await typeValues(SHEET_ID, 'A1', [['5']], deps(f)).catch(
    (e: Error) => e,
  );
  const msg = (err as Error).message;
  expect(msg).toContain('403');
  expect(msg).not.toContain(SHEET_ID);
  expect(msg).not.toContain(ACCESS);
});

test('redact removes tokens, client secrets, client ids and long id-like strings', () => {
  const text = `a ${ACCESS} b ${CLIENT_SECRET} c ${REFRESH} d ${SHEET_ID} e 123-fake.apps.googleusercontent.com f`;
  const out = redact(text);
  for (const s of [
    ACCESS,
    CLIENT_SECRET,
    REFRESH,
    SHEET_ID,
    'googleusercontent',
  ])
    expect(out).not.toContain(s);
  expect(out.startsWith('a ')).toBe(true);
  expect(redact('Sheet 007 - 001 - 2026-12-15 failed')).toBe(
    'Sheet 007 - 001 - 2026-12-15 failed',
  );
});

test('accessToken exchanges the refresh token', async () => {
  const calls: Call[] = [];
  const f = fakeFetch(200, { access_token: ACCESS, expires_in: 3600 }, calls);
  expect(await accessToken(f, tokenFile())).toBe(ACCESS);
  expect(calls[0].url).toBe('https://oauth2.googleapis.com/token');
  const sent = new URLSearchParams(String(calls[0].init.body));
  expect(sent.get('grant_type')).toBe('refresh_token');
  expect(sent.get('refresh_token')).toBe(REFRESH);
});

test('a 401 from the token endpoint does not leak any secret', async () => {
  const f = fakeFetch(
    401,
    `invalid_grant for ${REFRESH} client ${CLIENT_SECRET} token ${ACCESS}`,
  );
  const err = await accessToken(f, tokenFile()).catch((e: Error) => e);
  const msg = (err as Error).message;
  expect(msg).toContain('401');
  for (const s of [REFRESH, CLIENT_SECRET, ACCESS])
    expect(msg).not.toContain(s);
});

test('a missing token file names the file, not secrets', async () => {
  const file = path.join(tmpdir(), 'no-such-dir-xyz', 'token.json');
  await expect(accessToken(fakeFetch(200, {}), file)).rejects.toThrow(file);
});

import { dirtyRequest } from './api';

test('a merge, a hidden row or column and a freeze become batchUpdate requests', () => {
  expect(dirtyRequest({ kind: 'merge', at: 'A1:B2' })).toEqual({
    mergeCells: {
      range: {
        sheetId: 0,
        startRowIndex: 0,
        endRowIndex: 2,
        startColumnIndex: 0,
        endColumnIndex: 2,
      },
      mergeType: 'MERGE_ALL',
    },
  });
  expect(dirtyRequest({ kind: 'hide-row', row: 3 })).toEqual({
    updateDimensionProperties: {
      range: { sheetId: 0, dimension: 'ROWS', startIndex: 2, endIndex: 3 },
      properties: { hiddenByUser: true },
      fields: 'hiddenByUser',
    },
  });
  expect(dirtyRequest({ kind: 'hide-col', col: 'C' })).toEqual({
    updateDimensionProperties: {
      range: { sheetId: 0, dimension: 'COLUMNS', startIndex: 2, endIndex: 3 },
      properties: { hiddenByUser: true },
      fields: 'hiddenByUser',
    },
  });
  expect(dirtyRequest({ kind: 'freeze', rows: 1, cols: 2 })).toEqual({
    updateSheetProperties: {
      properties: {
        sheetId: 0,
        gridProperties: { frozenRowCount: 1, frozenColumnCount: 2 },
      },
      fields: 'gridProperties.frozenRowCount,gridProperties.frozenColumnCount',
    },
  });
  expect(dirtyRequest({ kind: 'freeze', rows: 2 })).toEqual({
    updateSheetProperties: {
      properties: { sheetId: 0, gridProperties: { frozenRowCount: 2 } },
      fields: 'gridProperties.frozenRowCount',
    },
  });
});

test('a filter and a rule become batchUpdate requests', () => {
  expect(dirtyRequest({ kind: 'filter', at: 'A1:B5' })).toEqual({
    setBasicFilter: {
      filter: {
        range: {
          sheetId: 0,
          startRowIndex: 0,
          endRowIndex: 5,
          startColumnIndex: 0,
          endColumnIndex: 2,
        },
      },
    },
  });
  const rule = dirtyRequest({
    kind: 'rule',
    at: 'A1:A5',
    condition: 'Greater than',
    value: '5',
  }) as {
    addConditionalFormatRule: {
      rule: { booleanRule: { condition: unknown } };
      index: number;
    };
  };
  expect(rule.addConditionalFormatRule.index).toBe(0);
  expect(rule.addConditionalFormatRule.rule.booleanRule.condition).toEqual({
    type: 'NUMBER_GREATER',
    values: [{ userEnteredValue: '5' }],
  });
});

test('a rule condition Google has no name for is refused', () => {
  expect(() =>
    dirtyRequest({ kind: 'rule', at: 'A1', condition: 'Sparkly', value: '1' }),
  ).toThrow('no Google rule type for "Sparkly"');
});

test('a freeze with neither rows nor columns is refused', () => {
  expect(() => dirtyRequest({ kind: 'freeze' })).toThrow(
    'freeze needs rows or cols',
  );
});
