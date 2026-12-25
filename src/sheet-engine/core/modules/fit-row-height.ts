import _ from 'lodash';
import type { Context } from '../context';
import { getFlowdata, updateContextWithSheetData } from '../context';
import { getSheetIndex } from '../utils';
import { measureRowHeight } from './cell';

/** Height in unzoomed px that shows all content of a row. */
export function getFitRowHeight(
  ctx: Context,
  r: number,
  canvas: CanvasRenderingContext2D,
): number {
  // Merged cells are left out, as in Excel.
  return measureRowHeight(ctx, r, getFlowdata(ctx)?.[r] ?? [], canvas, {
    skipMerged: true,
  });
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
