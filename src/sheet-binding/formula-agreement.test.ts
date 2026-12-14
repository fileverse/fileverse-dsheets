import * as Y from 'yjs';
import { beforeAll, describe, expect, it } from 'vitest';
import { updateCell } from '../sheet-engine/core/modules/cell';
import {
  deleteRowCol,
  insertRowCol,
} from '../sheet-engine/core/modules/rowcol';
import type { Context } from '../sheet-engine/core/context';
import { initSheet, type Command } from '../sheet-store';
import { loadEngineLocale } from './testing/engine-harness';
import { ROOT, bindEngine, type BoundEngine } from './testing/bound-engines';

beforeAll(loadEngineLocale);

const SAME_TAB = [
  '=A1',
  '=$A$1',
  '=A$2+$B3',
  '=SUM(A1:A4)',
  '=SUM(A2:A3)',
  '=SUM($A$1:$B$4)',
  '=SUM(A:A)',
  '=SUM(1:2)',
  '=SUM(B1:C3)',
  '=A4*2',
  '=COUNT(A1:E1)',
  "=SUM('Other Tab'!A1:A3)+A2",
];

const OTHER_TAB = ['=SUM(Sheet1!A1:A4)*Sheet1!$A$2', '=Sheet1!B2'];

type Op = { type: 'row' | 'column'; tab: string } & (
  | { index: number; count: number; direction: 'lefttop' | 'rightbottom' }
  | { start: number; end: number }
);

const OPS: Record<string, Op> = {
  'a row before row 1': {
    type: 'row',
    tab: 's1',
    index: 0,
    count: 1,
    direction: 'lefttop',
  },
  'a row after row 1': {
    type: 'row',
    tab: 's1',
    index: 0,
    count: 1,
    direction: 'rightbottom',
  },
  'two rows after row 3': {
    type: 'row',
    tab: 's1',
    index: 2,
    count: 2,
    direction: 'rightbottom',
  },
  'a row after the last summed row': {
    type: 'row',
    tab: 's1',
    index: 3,
    count: 1,
    direction: 'rightbottom',
  },
  'a column before A': {
    type: 'column',
    tab: 's1',
    index: 0,
    count: 1,
    direction: 'lefttop',
  },
  'a column after B': {
    type: 'column',
    tab: 's1',
    index: 1,
    count: 1,
    direction: 'rightbottom',
  },
  'a row on the other tab': {
    type: 'row',
    tab: 's2',
    index: 0,
    count: 1,
    direction: 'lefttop',
  },
  'deleting row 1': { type: 'row', tab: 's1', start: 0, end: 0 },
  'deleting row 2': { type: 'row', tab: 's1', start: 1, end: 1 },
  'deleting rows 2 and 3': { type: 'row', tab: 's1', start: 1, end: 2 },
  'deleting the last summed row': { type: 'row', tab: 's1', start: 3, end: 3 },
  'deleting rows 1 to 4': { type: 'row', tab: 's1', start: 0, end: 3 },
  'deleting column A': { type: 'column', tab: 's1', start: 0, end: 0 },
  'deleting column B': { type: 'column', tab: 's1', start: 1, end: 1 },
};

const run = (op: Op) => (d: Context) =>
  'index' in op
    ? insertRowCol(d, { ...op, id: op.tab } as never)
    : deleteRowCol(d, { ...op, id: op.tab } as never);

async function twoTabs(): Promise<BoundEngine> {
  const ids = (p: string, n: number) =>
    Array.from({ length: n }, (_, i) => `${p}${i}`);
  const doc = new Y.Doc();
  initSheet(doc, ROOT, [
    { id: 's1', name: 'Sheet1', rows: ids('r', 20), cols: ids('c', 8) },
    { id: 's2', name: 'Other Tab', rows: ids('q', 10), cols: ids('d', 5) },
  ]);
  return bindEngine(doc);
}

async function reopened(engine: BoundEngine): Promise<BoundEngine> {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, Y.encodeStateAsUpdate(engine.doc));
  return bindEngine(doc);
}

/** Records every command the binding sends to the engine's store. */
function sentCommands(engine: BoundEngine): Command[] {
  const sent: Command[] = [];
  const apply = engine.store.apply.bind(engine.store);
  engine.store.apply = (commands, meta) => {
    sent.push(...commands);
    return apply(commands, meta);
  };
  return sent;
}

/** Formula contents among the cells a list of commands writes. */
const formulasWritten = (commands: Command[]) =>
  commands.flatMap((command) =>
    command.op === 'setCells'
      ? command.cells
          .filter((cell) => cell.content?.fx || cell.content?.f)
          .map((cell) => `${command.tab} ${cell.row}:${cell.col}`)
      : [],
  );

const formulaTexts = (engine: BoundEngine) =>
  engine.ctx.luckysheetfile.flatMap((sheet) =>
    (sheet.data ?? []).flatMap((row, r) =>
      row.flatMap((cell, c) => {
        const f = (cell as { f?: string } | null)?.f;
        return f ? [`${sheet.id} ${r},${c} ${f}`] : [];
      }),
    ),
  );

describe("the engine's formula rewrite on insert and delete", () => {
  it.each(Object.keys(OPS))(
    'matches the store after %s, on both tabs, and no rewritten formula is sent',
    async (name) => {
      const a = await twoTabs();
      for (let r = 0; r < 4; r += 1)
        for (let c = 0; c < 3; c += 1)
          a.edit((d) => updateCell(d, r, c, null, `${r + c + 1}`));
      SAME_TAB.forEach((f, i) =>
        a.edit((d) => updateCell(d, 8 + i, 5, null, f)),
      );
      a.edit((d) => {
        d.currentSheetId = 's2';
      });
      OTHER_TAB.forEach((f, i) =>
        a.edit((d) => updateCell(d, 2 + i, 1, null, f)),
      );
      a.edit((d) => {
        d.currentSheetId = 's1';
      });
      const sent = sentCommands(a);
      a.edit(run(OPS[name]));
      expect(formulasWritten(sent)).toEqual([]);
      const texts = formulaTexts(a);
      expect(texts.length).toBeGreaterThan(0);
      expect(texts).toEqual(formulaTexts(await reopened(a)));
    },
  );
});
