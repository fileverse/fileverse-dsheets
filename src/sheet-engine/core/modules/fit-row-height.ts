import _ from 'lodash';
import type { Context } from '../context';
import type { Cell } from '../types';
import { getFlowdata, updateContextWithSheetData } from '../context';
import { getSheetIndex } from '../utils';
import { AUTO_ROW_HEIGHT_VERTICAL_PADDING, normalizedCellAttr } from './cell';
import { isInlineStringCell } from './inline-string';
import { clearMeasureTextCache, getCellTextInfo } from './text';

/** Same upper limit as the resize row dialog. */
const MAX_ROW_HEIGHT = 545;

/**
 * Single-line text in the default font fits the default row height, although
 * measuring it with padding comes out a few pixels taller.
 */
function canExceedDefaultHeight(ctx: Context, cell: Cell) {
  return (
    cell.tb === '2' ||
    isInlineStringCell(cell) ||
    Number(cell.fs ?? 0) > ctx.defaultFontSize ||
    normalizedCellAttr(cell, 'tr') !== '0' ||
    Number(cell.rt ?? 0) !== 0
  );
}

/** Height in unzoomed px that shows all content of a row. */
export function getFitRowHeight(
  ctx: Context,
  r: number,
  canvas: CanvasRenderingContext2D,
): number {
  const rowData = getFlowdata(ctx)?.[r] ?? [];
  const zoom = ctx.zoomRatio;
  let height = ctx.defaultrowlen;

  // The cache is keyed by cell position only, so it may hold another width.
  clearMeasureTextCache();
  for (let c = 0; c < rowData.length; c += 1) {
    const cell = rowData[c];
    // Merged cells are left out, as in Excel.
    if (!cell || cell.mc || !canExceedDefaultHeight(ctx, cell)) continue;

    const cellWidth = (ctx.config.columnlen?.[c] ?? ctx.defaultcollen) * zoom;
    const textInfo = getCellTextInfo(cell, canvas, ctx, { r, c, cellWidth });
    if (textInfo) {
      height = Math.max(
        height,
        Math.ceil(
          textInfo.textHeightAll / zoom + AUTO_ROW_HEIGHT_VERTICAL_PADDING,
        ),
      );
    }
  }
  clearMeasureTextCache();

  return Math.min(height, MAX_ROW_HEIGHT);
}

/**
 * Fit each row to its content. The rows go back to automatic height, so they
 * keep growing and shrinking with later edits.
 */
export function fitRowsToContent(ctx: Context, rows: number[]) {
  const canvas = ctx.getRefs?.()?.canvas?.current?.getContext('2d');
  const index = getSheetIndex(ctx, ctx.currentSheetId);
  if (!canvas || index == null) return;

  const cfg = ctx.config;
  cfg.rowlen ||= {};

  _.uniq(rows).forEach((r) => {
    if (cfg.rowhidden?.[r] != null) return;
    const height = getFitRowHeight(ctx, r, canvas);
    if (height > ctx.defaultrowlen) {
      cfg.rowlen![r] = height;
    } else {
      delete cfg.rowlen![r];
    }
    if (cfg.customHeight) delete cfg.customHeight[r];
  });

  ctx.luckysheetfile[index].config = cfg;
  const flowdata = getFlowdata(ctx);
  if (flowdata) updateContextWithSheetData(ctx, flowdata);
}
