/* eslint-disable @typescript-eslint/no-explicit-any */
import { beforeAll, describe, expect, it } from 'vitest';
import { defaultContext } from '../context';
import { loadLocale } from '../locale';
import { execFunctionGroup } from './formula';
import { chunkAppliesToJob } from './formula-async-eval';

beforeAll(async () => {
  await loadLocale('en');
});

function makeCtx() {
  const data: any[][] = Array.from({ length: 30 }, () => Array(3).fill(null));
  const calcChain: any[] = [];
  for (let r = 0; r < 20; r += 1) {
    data[r][0] = { v: r, m: String(r), ct: { fa: 'General', t: 'n' } };
    data[r][1] = { v: 0, m: '0', f: `=A${r + 1}*2` };
    calcChain.push({ r, c: 1, id: 's1' });
  }
  const ctx: any = defaultContext({
    globalCache: { undoList: [], redoList: [] },
    cellInput: { current: null },
    fxInput: { current: null },
    canvas: { current: null },
    cellArea: { current: null },
    workbookContainer: { current: null },
  } as any);
  ctx.luckysheetfile = [
    {
      id: 's1',
      name: 'Sheet1',
      order: 0,
      status: 1,
      data,
      config: {},
      calcChain,
    },
  ];
  ctx.currentSheetId = 's1';
  ctx.config = ctx.luckysheetfile[0].config;
  ctx.hooks = {};
  return ctx;
}

const startJob = (ctx: any) => {
  execFunctionGroup(
    ctx,
    null as any,
    null as any,
    null,
    undefined,
    undefined,
    true,
  );
  expect(ctx.formulaAsyncEval).toBeTruthy();
  return ctx.formulaAsyncEval;
};

describe('a formula eval chunk', () => {
  it('applies to the job it was read from, at the index it started at', () => {
    const job = startJob(makeCtx());
    const chunkFrom = { jobKey: job.workerSnapshotKey, startIndex: 0 };
    expect(chunkAppliesToJob(job, chunkFrom)).toBe(true);
    job.nextIndex = 10;
    expect(chunkAppliesToJob(job, chunkFrom)).toBe(false);
  });

  it('is dropped when its job was replaced by one of the same size', () => {
    const ctx = makeCtx();
    const first = startJob(ctx);
    const chunkFrom = { jobKey: first.workerSnapshotKey, startIndex: 0 };
    const second = startJob(ctx);
    expect(second).not.toBe(first);
    expect(second.total).toBe(first.total);
    expect(second.nextIndex).toBe(0);
    expect(chunkAppliesToJob(second, chunkFrom)).toBe(false);
    expect(
      chunkAppliesToJob(second, {
        jobKey: second.workerSnapshotKey,
        startIndex: 0,
      }),
    ).toBe(true);
  });
});
