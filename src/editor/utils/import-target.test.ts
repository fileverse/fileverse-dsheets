import * as Y from 'yjs';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import {
  bindEngine,
  newSheetDocs,
} from '../../sheet-binding/testing/bound-engines';
import { loadEngineLocale } from '../../sheet-binding/testing/engine-harness';
import { SheetBinding } from '../../sheet-binding/binding';
import { createSheetStore, initSheet } from '../../sheet-store';
import { runXlsxFileUpload } from '../hooks/use-xlsx-import-impl';
import { catchImportFailure } from './import-failure';
import { importTarget, registerStoreBinding } from './import-target';

vi.mock('@fileverse/ui', () => ({ toast: vi.fn() }));
// Parsing a workbook needs a browser; the tests are about where its sheets go.
const parse = vi.hoisted(() => vi.fn());
vi.mock('./xlsx-import-pipeline', () => ({ parseXlsxWorkbook: parse }));

const ROOT = 'sheet1';
const refused = 'dsheet import: the sheet cannot be written now';

function docOfFormat(format: number): Y.Doc {
  const doc = new Y.Doc();
  if (format > 1) doc.getMap(`${ROOT}/meta`).set('format', format);
  return doc;
}

const writable = { readOnly: false } as SheetBinding;
const readOnly = { readOnly: true } as SheetBinding;

const targetOf = (
  format: number,
  registered: SheetBinding | null,
  explicit?: SheetBinding | null,
) => {
  const handle = {};
  registerStoreBinding(handle, () => registered);
  return importTarget({
    handle,
    explicit,
    doc: docOfFormat(format),
    dsheetId: ROOT,
  });
};

describe('importTarget', () => {
  it('uses the binding registered on the handle', () => {
    expect(targetOf(2, writable)).toEqual({ kind: 'store', binding: writable });
  });

  it('reads the registered binding at the time of the import', () => {
    const handle = {};
    let binding: SheetBinding | null = null;
    registerStoreBinding(handle, () => binding);
    const args = { handle, doc: docOfFormat(2), dsheetId: ROOT };
    expect(() => importTarget(args)).toThrow(refused);
    binding = writable;
    expect(importTarget(args)).toEqual({ kind: 'store', binding });
  });

  it('prefers an explicit binding', () => {
    const explicit = { readOnly: false } as SheetBinding;
    const target = targetOf(2, writable, explicit);
    expect(target.kind === 'store' && target.binding).toBe(explicit);
  });

  it('is v1 for a v1 doc with no binding', () => {
    expect(targetOf(1, null)).toEqual({ kind: 'v1' });
    for (const handle of [null, undefined])
      expect(
        importTarget({ handle, doc: docOfFormat(1), dsheetId: ROOT }),
      ).toEqual({ kind: 'v1' });
  });

  it.each([
    ['v2 not loaded yet', 2, null],
    ['read-only binding', 2, readOnly],
    ['newer format', 3, null],
    ['newer format with a binding', 3, writable],
  ])('refuses: %s', (_name, format, binding) => {
    expect(() => targetOf(format, binding)).toThrow(refused);
  });
});

describe('a binding over a read-only store', () => {
  it.each([true, false])('says so: %s', (flag) => {
    const doc = new Y.Doc();
    initSheet(doc, ROOT, [
      { id: 'T', name: 'Sheet1', rows: ['r0'], cols: ['c0'] },
    ]);
    const store = createSheetStore(doc, ROOT, {
      getFingerprint: () => '',
      readOnly: flag,
    });
    expect(new SheetBinding(store).readOnly).toBe(flag);
  });
});

describe('XLSX import that cannot write', () => {
  it('rejects before reading the file and leaves the doc alone', async () => {
    const doc = docOfFormat(2);
    const before = Y.encodeStateVector(doc);
    const upload = runXlsxFileUpload(
      {
        sheetEditorRef: { current: null },
        ydocRef: { current: doc },
        setForceSheetRender: () => {},
        dsheetId: ROOT,
        currentDataRef: { current: null },
        filterToastShown: true,
        setFilterToastShown: () => {},
      },
      undefined,
      new File(['not a workbook'], 'x.xlsx'),
      'new-current-dsheet',
    );
    await expect(upload).rejects.toThrow(refused);
    expect(parse).not.toHaveBeenCalled();
    expect(Y.encodeStateVector(doc)).toEqual(before);
  });
});

describe('XLSX import into a mounted v2 editor, called without a binding', () => {
  beforeAll(loadEngineLocale);

  it('adds the workbook tab to the sheet, through the handle', async () => {
    parse.mockResolvedValue({
      workbookName: 'fruit.xlsx',
      warnings: [],
      generatedSheetIds: [],
      sheets: [
        {
          id: 'x1',
          name: 'Fruit',
          row: 10,
          column: 5,
          order: 0,
          celldata: [{ r: 0, c: 0, v: { v: 'apple', m: 'apple' } }],
        },
      ],
    });
    const [doc] = newSheetDocs();
    const engine = await bindEngine(doc);
    const handle = {
      activateSheet: () => {},
      getAllSheets: () => engine.ctx.luckysheetfile,
      getSettings: () => ({}),
    };
    registerStoreBinding(handle, () => engine.binding);
    await runXlsxFileUpload(
      {
        sheetEditorRef: { current: handle as never },
        ydocRef: { current: doc },
        setForceSheetRender: () => {},
        dsheetId: ROOT,
        currentDataRef: { current: null },
        filterToastShown: true,
        setFilterToastShown: () => {},
      },
      undefined,
      new File([''], 'fruit.xlsx'),
      'merge-current-dsheet',
    );
    const added = engine.ctx.luckysheetfile.find((s) => s.name === 'Fruit');
    expect(added?.data?.[0]?.[0]?.v).toBe('apple');
    expect(doc.getArray(ROOT).length).toBe(0);
  });
});

describe('a file that cannot be parsed', () => {
  const importBroken = (notify: () => void) =>
    catchImportFailure(
      () =>
        runXlsxFileUpload(
          {
            sheetEditorRef: { current: null },
            ydocRef: { current: docOfFormat(1) },
            setForceSheetRender: () => {},
            dsheetId: ROOT,
            currentDataRef: { current: null },
            filterToastShown: true,
            setFilterToastShown: () => {},
          },
          undefined,
          new File(['not a workbook'], 'x.xlsx'),
          'new-current-dsheet',
        ),
      notify,
    );

  it('tells the user once', async () => {
    parse.mockRejectedValue(new Error('bad zip'));
    const alert = vi.fn();
    vi.stubGlobal('alert', alert);
    const notify = vi.fn();
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    await importBroken(notify);
    expect(alert).toHaveBeenCalledTimes(1);
    expect(notify).not.toHaveBeenCalled();
    log.mockRestore();
    vi.unstubAllGlobals();
  });

  it('still tells the user where there is no alert', async () => {
    parse.mockRejectedValue(new Error('bad zip'));
    vi.stubGlobal('alert', undefined);
    const notify = vi.fn();
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    await importBroken(notify);
    expect(notify).toHaveBeenCalledTimes(1);
    log.mockRestore();
    vi.unstubAllGlobals();
  });
});

describe('catchImportFailure', () => {
  it('tells the user when an import rejects, and resolves', async () => {
    const notify = vi.fn();
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    await catchImportFailure(() => Promise.reject(new Error(refused)), notify);
    expect(notify).toHaveBeenCalledTimes(1);
    log.mockRestore();
  });

  it('is silent when it works', async () => {
    const notify = vi.fn();
    await catchImportFailure(() => Promise.resolve(), notify);
    expect(notify).not.toHaveBeenCalled();
  });
});

describe('an import that runs across a store rebuild', () => {
  it('writes through the binding registered now, not a destroyed one', () => {
    const handle = {};
    const old = { readOnly: false, destroyed: true } as SheetBinding;
    const now = { readOnly: false } as SheetBinding;
    registerStoreBinding(handle, () => now);
    const target = importTarget({
      handle,
      explicit: old,
      doc: docOfFormat(2),
      dsheetId: ROOT,
    });
    expect(target).toMatchObject({ kind: 'store' });
    expect(target.kind === 'store' && target.binding).toBe(now);
  });
});
