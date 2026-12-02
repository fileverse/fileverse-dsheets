import * as Y from 'yjs';
import { WorkbookInstance } from '@sheet-engine/react';
import { MutableRefObject } from 'react';
import type { DsheetContent } from '../../content/decode';

/**
 * Loads xlsx-js-style + exceljs + export helpers only when the user exports.
 * Keeps the main editor chunk smaller for consuming apps.
 */
export const handleExportToXLSX = async (
  workbookRef: MutableRefObject<WorkbookInstance | null>,
  ydocRef: MutableRefObject<Y.Doc | null>,
  dsheetId: string,
  getDocumentTitle?: (dsheetId: string) => Promise<string>,
): Promise<void> => {
  const { handleExportToXLSX: runExport } = await import('./xlsx-export-impl');
  return runExport(workbookRef, ydocRef, dsheetId, getDocumentTitle);
};

export const handleExportToODS = async (
  workbookRef: MutableRefObject<WorkbookInstance | null>,
  ydocRef: MutableRefObject<Y.Doc | null>,
  dsheetId: string,
  getDocumentTitle?: (dsheetId: string) => Promise<string>,
): Promise<void> => {
  const { handleExportToODS: runExport } = await import('./xlsx-export-impl');
  return runExport(workbookRef, ydocRef, dsheetId, getDocumentTitle);
};

export const exportToXLSXBytes = async (
  workbookRef: MutableRefObject<WorkbookInstance | null>,
  ydocRef: MutableRefObject<Y.Doc | null>,
  dsheetId: string,
): Promise<Uint8Array> => {
  const { exportToXLSXBytes: run } = await import('./xlsx-export-impl');
  return run(workbookRef, ydocRef, dsheetId);
};

export const exportContentToXLSXBytes = async (
  content: DsheetContent,
  root: string,
): Promise<Uint8Array> => {
  const { exportContentToXLSXBytes: run } =
    await import('./xlsx-export-content');
  return run(content, root);
};

export const exportContentToXLSX = async (
  content: DsheetContent,
  root: string,
  getDocumentTitle?: (root: string) => Promise<string>,
): Promise<void> => {
  const { exportContentToXLSX: run } = await import('./xlsx-export-content');
  return run(content, root, getDocumentTitle);
};
