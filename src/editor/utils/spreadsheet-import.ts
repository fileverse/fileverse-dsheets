import { fromUint8Array } from 'js-base64';
import * as Y from 'yjs';

import type { SheetBinding } from '../../sheet-binding/binding';
import { handleCSVUpload } from './csv-import';
import { removeFileExtension } from './export-filename';
import { buildV2Content } from './v2-import';

export type SpreadsheetImportFileType = 'xlsx' | 'csv' | 'ods';

export type ImportSpreadsheetFileOptions = {
  type: SpreadsheetImportFileType;
  separator?: 'auto' | 'tab' | 'comma' | string;
  dsheetId: string;
  /** Format of the returned sheet; 1 unless asked. */
  format?: 1 | 2;
};

export type ImportSpreadsheetFileResult = {
  encodedContent: string;
  title?: string;
  warnings?: string[];
};

type MutableRef<T> = { current: T };

const generateId = () => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }

  return `sheet-${Date.now()}-${Math.random().toString(36).slice(2)}`;
};

const noopSetState = <T>(
  _value: T | ((previous: T) => T),
): void => undefined;

const createHeadlessWorkbookRef = () =>
  ({
    current: {
      activateSheet: () => undefined,
      getWorkbookContext: () => ({
        currentSheetId: undefined,
        luckysheetfile: [],
        luckysheet_select_save: [],
      }),
      getSettings: () => ({
        defaultColWidth: 99,
        defaultRowHeight: 21,
        generateSheetId: generateId,
      }),
      recalculateAllFormulas: () => undefined,
    },
  }) as MutableRef<any>;

type Plain = Record<string, unknown>;

/** Stands in for a store binding: keeps what the parsers would add to a sheet. */
function importCollector() {
  const sheets: Plain[] = [];
  const names: Plain[] = [];
  const binding = {
    readOnly: false,
    importSheets: (added: Plain[], options: { names?: Plain[] }) => {
      sheets.push(...added);
      names.push(...(options.names ?? []));
      return [];
    },
    idle: () => Promise.resolve(),
  } as unknown as SheetBinding;
  return { sheets, names, binding };
}

export async function importSpreadsheetFile(
  file: File,
  options: ImportSpreadsheetFileOptions,
): Promise<ImportSpreadsheetFileResult> {
  if (!options.dsheetId || options.dsheetId.trim().length === 0) {
    throw new Error('importSpreadsheetFile requires a dsheetId');
  }

  const dsheetId = options.dsheetId;
  const ydoc = new Y.Doc();
  const currentDataRef: MutableRef<object | null> = { current: null };
  const ydocRef: MutableRef<Y.Doc | null> = { current: ydoc };
  const sheetEditorRef = createHeadlessWorkbookRef();
  const titleRef = { current: removeFileExtension(file.name) };
  const warnings: string[] = [];
  const collector = options.format === 2 ? importCollector() : null;
  const updateDocumentTitle = (title: string) => {
    titleRef.current = removeFileExtension(title || file.name);
  };

  try {
    if (options.type === 'csv') {
      await handleCSVUpload(
        undefined,
        ydoc,
        noopSetState,
        dsheetId,
        currentDataRef,
        sheetEditorRef,
        updateDocumentTitle,
        file,
        'new-dsheet',
        undefined,
        options.separator ?? 'auto',
        { suppressUiWarnings: true, storeBinding: collector?.binding },
      );
    } else {
      let importFile = file;
      if (options.type === 'ods') {
        const { convertOdsFileToXlsxFile } = await import('./ods-to-xlsx');
        importFile = await convertOdsFileToXlsxFile(file);
      }

      const { runXlsxFileUpload } = await import(
        '../hooks/use-xlsx-import-impl'
      );

      await runXlsxFileUpload(
        {
          sheetEditorRef,
          ydocRef,
          setForceSheetRender: noopSetState,
          dsheetId,
          currentDataRef,
          updateDocumentTitle,
          filterToastShown: true,
          setFilterToastShown: noopSetState,
          storeBinding: collector?.binding,
        },
        undefined,
        importFile,
        'new-dsheet',
        {
          generateSheetId: generateId,
          headless: true,
          onWarning: (warning) => warnings.push(warning),
          suppressUiWarnings: true,
        },
      );
    }

    const sheetCount = collector
      ? collector.sheets.length
      : ydoc.getArray(dsheetId).length;
    if (sheetCount === 0) {
      throw new Error('No sheets were imported');
    }

    return {
      encodedContent: fromUint8Array(
        collector
          ? buildV2Content(dsheetId, collector.sheets, collector.names)
          : Y.encodeStateAsUpdate(ydoc),
      ),
      title: titleRef.current,
      warnings,
    };
  } finally {
    ydoc.destroy();
  }
}
