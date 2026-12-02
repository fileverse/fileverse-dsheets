/* eslint-disable @typescript-eslint/no-explicit-any */
import { beforeAll, describe, expect, it } from 'vitest';
import { defaultContext } from '../context';
import { loadLocale } from '../locale';
import { getComputeMap, setConditionRules } from './ConditionFormat';

beforeAll(() => loadLocale('en'));

// TEC-3426: the conditional-format dialog found its rule by position, then by
// content; both break when a collaborator's change moves or rewrites the rule.
// Rules carry an id for this.

const ROWS = 6;

const makeCtx = (rules: any[] = []) => {
  const ctx: any = defaultContext({
    globalCache: { undoList: [], redoList: [] },
    cellInput: { current: null },
    fxInput: { current: null },
    canvas: { current: null },
    cellArea: { current: null },
    workbookContainer: { current: null },
  } as any);
  const data = Array.from({ length: ROWS }, (_v, r) => [
    { v: r * 10, m: String(r * 10), ct: { fa: 'General', t: 'n' } },
  ]);
  ctx.luckysheetfile = [
    {
      id: 's1',
      name: 'Sheet1',
      order: 0,
      status: 1,
      data,
      config: {},
      calcChain: [],
      row: ROWS,
      column: 1,
      luckysheet_conditionformat_save: rules,
    },
  ];
  ctx.currentSheetId = 's1';
  ctx.hooks = {};
  ctx.luckysheet_select_save = [
    { row: [0, ROWS - 1], column: [0, 0], row_focus: 0, column_focus: 0 },
  ];
  return ctx;
};

const greaterThan = (value: string, color: string) => ({
  rulesType: 'greaterThan',
  rulesValue: value,
  textColor: { check: true, color: '#000000' },
  cellColor: { check: true, color },
  font: { bold: false, italic: false, underline: false, strikethrough: false },
});

const save = (ctx: any, rules: any, edit?: boolean, editKey?: string) => {
  ctx.conditionRules = rules;
  setConditionRules(ctx, {}, {}, {}, rules, edit, editKey);
};

const list = (ctx: any) =>
  ctx.luckysheetfile[0].luckysheet_conditionformat_save;

describe('rule ids', () => {
  it('a new rule gets an id, and two rules get different ones', () => {
    const ctx = makeCtx();
    save(ctx, greaterThan('10', '#ff0000'));
    save(ctx, greaterThan('20', '#00ff00'));
    const [a, b] = list(ctx);
    expect(a.id).toMatch(/^cf-/);
    expect(b.id).toMatch(/^cf-/);
    expect(a.id).not.toBe(b.id);
  });

  it('editing a rule keeps its id', () => {
    const ctx = makeCtx();
    save(ctx, greaterThan('10', '#ff0000'));
    const { id } = list(ctx)[0];
    save(ctx, greaterThan('30', '#0000ff'), true, '0');
    expect(list(ctx)).toHaveLength(1);
    expect(list(ctx)[0].id).toBe(id);
    expect(list(ctx)[0].conditionValue).toEqual(['30']);
  });

  it('editing a legacy rule that has no id gives it one', () => {
    const ctx = makeCtx([
      { type: 'default', conditionName: 'greaterThan', cellrange: [] },
    ]);
    save(ctx, greaterThan('30', '#0000ff'), true, '0');
    expect(list(ctx)[0].id).toMatch(/^cf-/);
  });
});

describe('the live preview hides the rule being edited, by id', () => {
  const fills = (ctx: any) => {
    const map = getComputeMap(ctx) as any;
    return Object.fromEntries(
      Object.entries(map ?? {}).map(([k, v]: [string, any]) => [
        k,
        v?.cellColor,
      ]),
    );
  };

  // A (>15, red) and B (>35, green); the dialog opened B at position 1.
  // Then a collaborator adds X (>1000, colours nothing) in front, so
  // position 1 now holds A and B sits at 2.
  const makeEditing = (editRuleId: string | null) => {
    const ctx = makeCtx();
    save(ctx, greaterThan('15', '#ff0000'));
    save(ctx, greaterThan('35', '#00ff00'));
    const sheet = ctx.luckysheetfile[0];
    const [a, b] = sheet.luckysheet_conditionformat_save;
    const x = {
      ...greaterThan('1000', '#0000ff'),
      ...a,
      id: 'cf-x',
      conditionValue: ['1000'],
    };
    sheet.luckysheet_conditionformat_save = [x, a, b];
    sheet.conditionRules = {
      editKey: '1',
      editRuleId,
      rulesType: 'notEmpty',
      rulesValue: '',
      textColor: { check: true, color: '#000000' },
      cellColor: { check: true, color: '#ffff00' },
      font: {},
    };
    // The draft covers row 0 only; every other cell shows the saved rules.
    ctx.luckysheet_select_save = [
      { row: [0, 0], column: [0, 0], row_focus: 0, column_focus: 0 },
    ];
    ctx.conditionFormatDraftActive = true;
    return { ctx, b };
  };

  it('hides the edited rule B, so A still colours rows 2 and 3', () => {
    const probe = makeEditing(null);
    const { ctx } = makeEditing(probe.b.id);
    const colours = fills(ctx);
    expect(colours['2_0']).toBe('#ff0000');
    expect(colours['3_0']).toBe('#ff0000');
  });

  it('hides the edited rule by position after an undo removed the ids', () => {
    const { ctx, b } = makeEditing(null);
    const sheet = ctx.luckysheetfile[0];
    const [, a] = sheet.luckysheet_conditionformat_save;
    const { id: aId, ...bareA } = a;
    const { id: bId, ...bareB } = b;
    void bId;
    // The dialog opened A at position 0; the undo took both ids off.
    sheet.luckysheet_conditionformat_save = [bareA, bareB];
    sheet.conditionRules.editKey = '0';
    sheet.conditionRules.editRuleId = aId;
    const colours = fills(ctx);
    expect(colours['2_0']).toBeUndefined();
    expect(colours['4_0']).toBe('#00ff00');
  });

  it('hides nothing when the edited rule is gone and another has its place', () => {
    const { ctx } = makeEditing('cf-deleted');
    // Position 1 holds A, which has an id of its own, so it stays.
    expect(fills(ctx)['2_0']).toBe('#ff0000');
  });

  it('by position alone it would hide A instead (the bug)', () => {
    const { ctx } = makeEditing(null);
    const colours = fills(ctx);
    expect(colours['2_0']).toBeUndefined();
  });
});
