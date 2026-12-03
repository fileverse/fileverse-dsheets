import { describe, expect, it } from 'vitest';
import { planImport } from './import';

const sheet = (name: string, id: string) => ({
  id,
  name,
  row: 3,
  column: 2,
  celldata: [{ r: 0, c: 0, v: { v: name, m: name } }],
});

const name = (id: string, label: string, sheetId: string) => ({
  id,
  name: label,
  sheetId,
  range: { row: [0, 0], column: [0, 0] },
});

const base = {
  existing: ['old1', 'old2'],
  deleted: [],
  existingNames: [['n1', 'Total']] as Array<[string, string]>,
};

const namesWritten = (plan: ReturnType<typeof planImport>) =>
  plan.commands.flatMap((c) =>
    c.op === 'setWorkbookEntry' && c.type === 'names' ? [c] : [],
  );

describe('planImport', () => {
  it('replace deletes every existing tab and name', () => {
    const plan = planImport([sheet('New', 's1')], { ...base, replace: true });
    expect(
      plan.commands.flatMap((c) => (c.op === 'deleteTab' ? [c.tab] : [])),
    ).toEqual(['old1', 'old2']);
    expect(namesWritten(plan)).toMatchObject([{ id: 'n1', value: null }]);
    expect(plan.tabs).toEqual(['s1']);
    expect(plan.results.map(([tab]) => tab)).toEqual(['s1']);
  });

  it('merge keeps them, adds after the last tab and skips a name the sheet has, whatever its case', () => {
    const plan = planImport([sheet('New', 's1')], {
      ...base,
      replace: false,
      names: [name('x', 'total', 's1'), name('y', 'Other', 's1')],
    });
    expect(plan.commands.some((c) => c.op === 'deleteTab')).toBe(false);
    expect(plan.commands[0]).toMatchObject({ op: 'addTab', after: 'old2' });
    expect(
      namesWritten(plan).map((c) => (c.value as { name: string }).name),
    ).toEqual(['Other']);
  });

  it('gives a name whose entry ID is taken a new one', () => {
    const plan = planImport([sheet('New', 's1')], {
      ...base,
      replace: false,
      names: [name('n1', 'Other', 's1')],
    });
    const [written] = namesWritten(plan);
    expect(written.id).not.toBe('n1');
  });

  it('gives a tab whose ID is taken or was deleted a new one', () => {
    const plan = planImport([sheet('A', 'old1'), sheet('B', 'gone')], {
      ...base,
      deleted: ['gone'],
      replace: false,
    });
    expect(plan.tabs).not.toContain('old1');
    expect(plan.tabs).not.toContain('gone');
  });

  it('plans nothing for no sheets, even with replace', () => {
    expect(planImport([], { ...base, replace: true })).toEqual({
      tabs: [],
      commands: [],
      results: [],
    });
  });
});
