/* eslint-disable @typescript-eslint/no-explicit-any */
import type * as Y from 'yjs';
import type { Context } from '../../sheet-engine/core/context';
import * as api from '../../sheet-engine/core/api';
import {
  clearCellError,
  setCellError,
} from '../../sheet-engine/core/modules/error-state-helpers';
import type { Hooks } from '../../sheet-engine/core/settings';
import {
  ROOT,
  type BoundEngine,
} from '../../sheet-binding/testing/bound-engines';
import { afterUpdateCell } from '../utils/after-update-cell';
import {
  syncEditorDataBlocks,
  type DataBlockList,
} from '../hooks/use-sheet-store';

/** The part of the Workbook's API the editor's data-block code calls, run as recorded edits on a bound engine. */
export function workbookApi(engine: BoundEngine) {
  return {
    getWorkbookContext: () => engine.ctx,
    getAllSheets: () => api.getAllSheets(engine.ctx),
    getSheet: (options: api.CommonOptions = {}) =>
      api.getSheetWithLatestCelldata(engine.ctx, options),
    setCellValue: (
      row: number,
      column: number,
      value: unknown,
      options: api.CommonOptions = {},
      callAfterUpdate?: boolean,
    ) =>
      engine.edit((d) =>
        api.setCellValue(d, row, column, value, null, options, callAfterUpdate),
      ),
    setCellValuesByRange: (
      data: any[][],
      range: { row: number[]; column: number[] },
      options: api.CommonOptions = {},
      cellAfter?: boolean,
    ) =>
      engine.edit((d) =>
        api.setCellValuesByRange(
          d,
          data,
          range as never,
          null,
          options,
          cellAfter,
        ),
      ),
    setCellError: (
      row: number,
      column: number,
      error: { title: string; message: string },
    ) => engine.edit((d) => setCellError(d, row, column, error)),
    clearCellError: (row: number, column: number) =>
      engine.edit((d) => clearCellError(d, row, column)),
  };
}

/**
 * The editor's data-block list in store mode: read from the store on every
 * change it signals, and synced as the Workbook's effect does after the
 * editor sets it.
 */
export function editorDataBlocks(engine: BoundEngine) {
  let read: DataBlockList = engine.binding.dataBlocks();
  let list = read;
  engine.binding.onDataBlocks(() => {
    read = engine.binding.dataBlocks();
    list = read;
  });
  return {
    list: () => list,
    set: (action: DataBlockList | ((prev: DataBlockList) => DataBlockList)) => {
      const atRender = read;
      list = typeof action === 'function' ? action(list) : action;
      syncEditorDataBlocks(engine.binding, list, atRender);
    },
  };
}

/** The editor's `afterUpdateCell` hook as the store-mode Workbook gets it. */
export function storeAfterUpdateCell(
  engine: BoundEngine,
  blocks: ReturnType<typeof editorDataBlocks>,
): NonNullable<Hooks['afterUpdateCell']> {
  const sheetEditorRef = { current: workbookApi(engine) as any };
  return (row, column, oldValue, newValue, sheetId) => {
    void afterUpdateCell({
      sheetId,
      skipPersist: true,
      handleContentPortal: () => {},
      dsheetId: ROOT,
      ydocRef: { current: engine.doc },
      oldValue: oldValue as never,
      row,
      column,
      newValue: newValue as never,
      sheetEditorRef,
      onboardingComplete: true,
      setFetchingURLData: () => {},
      onboardingHandler: undefined,
      apiKeyStorage: { get: () => null, set: () => {} },
      openApiKeyModal: () => {},
      onDataBlockEvent: () => {},
      setInputFetchURLDataBlock: () => {},
      setDataBlockCalcFunction: blocks.set as never,
      dataBlockCalcFunction: blocks.list(),
      collabEnabled: false,
      collabIsOwner: true,
      remoteUpdateRef: { current: false },
      structuralRemountPendingRef: { current: false },
      localUserEditRef: { current: true },
    });
  };
}

/** Gives a bound engine the hooks the Workbook would carry. */
export function installHooks(engine: BoundEngine, hooks: Hooks): void {
  engine.ctx = { ...engine.ctx, hooks } as Context;
}

/** Root types `root` and `root:*` (the v1 sheet array and its sibling maps) touched by any transaction on `doc`. */
export function watchV1Writes(doc: Y.Doc, root = ROOT): string[] {
  const written: string[] = [];
  const names = new Map<unknown, string>();
  doc.on('afterTransaction', (tr: Y.Transaction) => {
    for (const [name, type] of doc.share) names.set(type, name);
    for (const changed of tr.changed.keys()) {
      let type: any = changed;
      while (type?._item) type = type._item.parent;
      const name = names.get(type);
      if (name && (name === root || name.startsWith(`${root}:`)))
        written.push(name);
    }
  });
  return written;
}
