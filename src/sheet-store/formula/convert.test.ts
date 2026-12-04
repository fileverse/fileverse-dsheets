import { describe, expect, it } from 'vitest';
import { resolverFromOrders, toA1, toStoredFormula } from './convert';

const ids = (prefix: string, n: number) =>
  Array.from({ length: n }, (_, i) => `${prefix}${i}`);
const tabs = [
  { id: 'T', name: 'Sheet1', rows: ids('r', 20), cols: ids('c', 10) },
  { id: 'U', name: 'My Tab', rows: ids('u', 5), cols: ids('v', 5) },
  { id: 'Q', name: 'Q1-2026', rows: ids('q', 5), cols: ids('w', 5) },
  { id: 'D', name: '2026', rows: ids('d', 5), cols: ids('e', 5) },
];
const resolver = resolverFromOrders(tabs);

const roundTrip = (text: string) => {
  const stored = toStoredFormula(text, 'T', resolver);
  return stored === null ? null : toA1(stored, 'T', resolver);
};

describe('formula converter', () => {
  it.each([
    ['=A1+B2', '=A1+B2'],
    ['=SUM(A1:A10)*Sheet1!B5', '=SUM(A1:A10)*Sheet1!B5'],
    ['=$A$1+A$2+$B3', '=$A$1+A$2+$B3'],
    ['=SUM(A:A)+SUM(2:3)', '=SUM(A:A)+SUM(2:3)'],
    ['="A1 stays"&A1', '="A1 stays"&A1'],
    ['=LOG10(A1)', '=LOG10(A1)'],
    ["='My Tab'!A1+'My Tab'!B2:C3", "='My Tab'!A1+'My Tab'!B2:C3"],
    ["='2026'!A1", "='2026'!A1"],
    ['=TaxRate*A1', '=TaxRate*A1'],
    ['=A20000', '=A20000'],
    ['=#REF!+A1', '=#REF!+A1'],
    ['=INDIRECT("B2")+OFFSET(A1,1,1)', '=INDIRECT("B2")+OFFSET(A1,1,1)'],
  ])('keeps %s', (text, expected) => {
    expect(roundTrip(text)).toBe(expected);
  });

  it('quotes a tab name the engine cannot read bare', () => {
    const odd = resolverFromOrders(
      ['2026', '1st', 'A1', 'R1C1', 'TRUE'].map((name, i) => ({
        id: `t${i}`,
        name,
        rows: ids(`r${i}_`, 3),
        cols: ids(`c${i}_`, 3),
      })),
    );
    for (const name of ['2026', '1st', 'A1', 'R1C1', 'TRUE']) {
      const text = `='${name}'!A1`;
      expect(toA1(toStoredFormula(text, 't0', odd)!, 't0', odd)).toBe(text);
    }
  });

  it('writes the canonical spelling of references', () => {
    expect(roundTrip('=sum(a1 : b2)+Q1-2026!A1')).toBe(
      "=sum(A1:B2)+'Q1-2026'!A1",
    );
  });

  it.each([
    ['an unknown tab', '=Nope!A1'],
    ['a mixed range', '=A1:B'],
    ['a range naming a second tab', '=Sheet1!A1:Sheet1!B2'],
    ['a tab-scoped name', '=Sheet1!Total'],
    ['a tab-scoped name shaped like a cell', '=Sheet1!Rate2'],
  ])('keeps A1 text for %s', (_label, text) => {
    expect(toStoredFormula(text, 'T', resolver)).toBeNull();
  });

  it('follows rows: the formula points at row IDs wherever they move', () => {
    const stored = toStoredFormula('=SUM(A2:A4)+B10', 'T', resolver)!;
    const moved = resolverFromOrders([
      { ...tabs[0], rows: ['new', ...tabs[0].rows] },
      ...tabs.slice(1),
    ]);
    expect(toA1(stored, 'T', moved)).toBe('=SUM(A3:A5)+B11');
  });

  it('moves a reference that sits between two table references', () => {
    const text = '=Table1[x]+A2+Table2[[#All],[y]]';
    const stored = toStoredFormula(text, 'T', resolver)!;
    const moved = resolverFromOrders([
      { ...tabs[0], rows: ['new', ...tabs[0].rows] },
      ...tabs.slice(1),
    ]);
    expect(toA1(stored, 'T', moved)).toBe('=Table1[x]+A3+Table2[[#All],[y]]');
  });

  it('reads names past the grid as names, so they never move', () => {
    const stored = toStoredFormula('=Rate2*2+XFE1+A2', 'T', resolver)!;
    expect(stored.refs).toEqual([{ t: 'cell', r: 'r1', c: 'c0' }]);
    const moved = resolverFromOrders([
      { ...tabs[0], rows: ['new', ...tabs[0].rows] },
      ...tabs.slice(1),
    ]);
    expect(toA1(stored, 'T', moved)).toBe('=Rate2*2+XFE1+A3');
    expect(roundTrip('=TAX1+FY2026+AB2')).toBe('=TAX1+FY2026+AB2');
    expect(
      toStoredFormula('=TAX1+FY2026+AB2', 'T', resolver)!.refs,
    ).toHaveLength(3);
  });

  it('keeps a reference past the last row as a position', () => {
    const stored = toStoredFormula('=A25', 'T', resolver)!;
    expect(stored.refs[0]).toEqual({ t: 'cell', r: 24, c: 'c0' });
  });

  it('shows #REF! for a deleted row, column or tab, and a renamed tab by its new name', () => {
    const stored = toStoredFormula("=A2+B1+'My Tab'!A1", 'T', resolver)!;
    const after = resolverFromOrders([
      {
        ...tabs[0],
        rows: tabs[0].rows.filter((r) => r !== 'r1'),
        cols: tabs[0].cols.filter((c) => c !== 'c1'),
      },
      { ...tabs[1], name: 'Renamed' },
    ]);
    expect(toA1(stored, 'T', after)).toBe('=#REF!+#REF!+Renamed!A1');
    const noTab = resolverFromOrders([tabs[0]]);
    expect(toA1(stored, 'T', noTab)).toBe('=A2+B1+#REF!');
  });
});
