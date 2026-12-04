/* eslint-disable @typescript-eslint/no-explicit-any */
import * as Y from 'yjs';
import { WorkbookInstance } from '@sheet-engine/react';
import { MutableRefObject } from 'react';
import { toast } from '@fileverse/ui';
import { readStoreFormat } from '../../sheet-store/store';
import { readDefinedNamesFromYdoc } from './defined-names-ydoc';
import { buildWorkbookFile } from './xlsx-build';

function sheetModelHasFilter(sheetModel: any): boolean {
  const filter = sheetModel?.filter;
  const filterSelect = sheetModel?.filter_select;
  const hasFilterConfig = !!(filter && Object.keys(filter).length > 0);
  const hasFilterSelection =
    !!filterSelect &&
    (Array.isArray(filterSelect.row) || Array.isArray(filterSelect.column));
  return hasFilterConfig || hasFilterSelection;
}

/**
 * What the builder writes for a mounted workbook. Names come from the
 * workbook; without them, only a v1 sheet has any under the v1 key, and
 * reading that key of another sheet would create it.
 */
const exportSource = (
  workbook: WorkbookInstance,
  ydoc: Y.Doc,
  dsheetId: string,
) => ({
  sheets: workbook.getAllSheets(),
  definedNames:
    workbook.getWorkbookContext?.()?.definedNames ??
    (readStoreFormat(ydoc, dsheetId) === 1
      ? readDefinedNamesFromYdoc(ydoc, dsheetId)
      : []),
});

const warnOfFilters = (workbook: WorkbookInstance) => {
  const sheetModels: any[] | undefined =
    workbook.getWorkbookContext?.()?.luckysheetfile;
  if (Array.isArray(sheetModels) && sheetModels.some(sheetModelHasFilter)) {
    toast({
      title: 'Filters are not supported in Export',
      variant: 'warning',
      showCloseButton: true,
      duration: 30 * 1000,
    });
  }
};

export const handleExportToXLSX = async (
  workbookRef: MutableRefObject<WorkbookInstance | null>,
  ydocRef: MutableRefObject<Y.Doc | null>,
  dsheetId: string,
  getDocumentTitle?: (dsheetId: string) => Promise<string>,
) => {
  return exportFortuneWorkbook(
    workbookRef,
    ydocRef,
    dsheetId,
    getDocumentTitle,
    'xlsx',
  );
};

export const handleExportToODS = async (
  workbookRef: MutableRefObject<WorkbookInstance | null>,
  ydocRef: MutableRefObject<Y.Doc | null>,
  dsheetId: string,
  getDocumentTitle?: (dsheetId: string) => Promise<string>,
) => {
  return exportFortuneWorkbook(
    workbookRef,
    ydocRef,
    dsheetId,
    getDocumentTitle,
    'ods',
  );
};

const exportFortuneWorkbook = async (
  workbookRef: MutableRefObject<WorkbookInstance | null>,
  ydocRef: MutableRefObject<Y.Doc | null>,
  dsheetId: string,
  getDocumentTitle: ((dsheetId: string) => Promise<string>) | undefined,
  format: 'xlsx' | 'ods',
) => {
  if (!workbookRef.current || !ydocRef.current) return;

  try {
    warnOfFilters(workbookRef.current);
    const file = await buildWorkbookFile(
      exportSource(workbookRef.current, ydocRef.current, dsheetId),
      format,
    );
    const title = (await getDocumentTitle?.(dsheetId)) || 'Untitled';
    const blob = new Blob([file.data as BlobPart], { type: file.mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${title}.${file.extension}`;
    a.click();
    URL.revokeObjectURL(url);
  } catch (error) {
    console.error('Export failed:', error);
    toast({
      title: 'Export failed',
      description:
        error instanceof Error && error.message
          ? error.message
          : `Something went wrong while exporting to .${format}. Please try again.`,
      variant: 'error',
      showCloseButton: true,
      duration: 10 * 1000,
    });
  }
};

export const exportToXLSXBytes = async (
  workbookRef: MutableRefObject<WorkbookInstance | null>,
  ydocRef: MutableRefObject<Y.Doc | null>,
  dsheetId: string,
): Promise<Uint8Array> => {
  if (!workbookRef.current || !ydocRef.current) {
    throw new Error('No workbook to export');
  }
  const file = await buildWorkbookFile(
    exportSource(workbookRef.current, ydocRef.current, dsheetId),
    'xlsx',
  );
  return file.data;
};
