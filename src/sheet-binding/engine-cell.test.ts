import { describe, expect, it } from 'vitest';
import { splitV1Cell } from '../sheet-store';
import { PositionIndex } from './position-index';
import {
  engineParts,
  joinParts,
  keepType,
  sameContent,
  toEngineContent,
  toStoreContent,
} from './engine-cell';

const index = new PositionIndex();
index.setOrder('T', 'rows', ['r0', 'r1', 'r2']);
index.setOrder('T', 'cols', ['c0', 'c1']);
const resolver = index.resolver([{ id: 'T', name: 'Sheet1' }]);

const samples: unknown[] = [
  null,
  '',
  7,
  { v: 'typed', m: 'typed', ct: { fa: 'General', t: 'g' }, tb: '1' },
  { v: 8, m: '8', f: '=A1+B1', ct: { fa: 'General', t: 'g' } },
  { bl: 1 },
  { v: '', m: '' },
  { v: 3, mc: { r: 0, c: 0, rs: 2, cs: 2 }, ps: { value: 'x' }, bg: '#fff' },
  { v: 1, f: '' },
  { f: '=NOSUCH(', v: '#ERROR', m: '#ERROR' },
];

describe('engine cells', () => {
  it.each(samples.map((s) => [JSON.stringify(s), s]))(
    'split the way the migration splits a v1 cell: %s',
    (_name, cell) => {
      const parts = engineParts(cell);
      const migrated = splitV1Cell(cell, 'T', resolver);
      const content = parts.content
        ? toStoreContent(parts.content, 'T', resolver)
        : undefined;
      expect(content).toEqual(migrated.content);
      expect(parts.result ?? undefined).toEqual(migrated.result);
      expect(parts.format).toEqual(migrated.format);
    },
  );

  it('joins back to the engine cell without derived keys', () => {
    const cell = {
      v: 8,
      m: '8',
      f: '=A1+B1',
      ct: { fa: 'General', t: 'g' },
      bl: 1,
    };
    expect(joinParts(engineParts(cell))).toEqual(cell);
    expect(joinParts(engineParts({ v: 3, mc: { r: 0, c: 0 } }))).toEqual({
      v: 3,
    });
    expect(joinParts(engineParts(null))).toBeNull();
  });

  it("counts a formula's type letter as part of its result, not its content", () => {
    const was = { f: '=A1', ct: { fa: 'General', t: 'g' } };
    const now = { f: '=A1', ct: { fa: 'General', t: 'e' } };
    expect(sameContent(was, now)).toBe(true);
    expect(
      sameContent({ v: '1', ct: { t: 'n' } }, { v: '1', ct: { t: 's' } }),
    ).toBe(false);
    expect(sameContent(was, { ...now, f: '=A2' })).toBe(false);
    const stored = toStoreContent(was, 'T', resolver);
    expect(sameContent(stored, toStoreContent(now, 'T', resolver))).toBe(true);
    expect(
      sameContent(stored, toStoreContent({ ...now, f: '=A2' }, 'T', resolver)),
    ).toBe(false);
    expect(keepType({ f: '=A2', ct: { fa: '0.00', t: 'g' } }, now)).toEqual({
      f: '=A2',
      ct: { fa: '0.00', t: 'e' },
    });
    expect(keepType({ v: 1, ct: { t: 'n' } }, now)).toEqual({
      v: 1,
      ct: { t: 'n' },
    });
  });

  it("counts a formula's missing number format and General as the same, since evaluation fills it", () => {
    const stored = { f: '=A1', ct: { t: 'str' } };
    const evaluated = { f: '=A1', ct: { fa: 'General', t: 'g' } };
    expect(sameContent(stored, evaluated)).toBe(true);
    expect(sameContent({ f: '=A1' }, evaluated)).toBe(true);
    expect(sameContent({ f: '=A1', ct: { fa: '', t: 'g' } }, evaluated)).toBe(
      true,
    );
    expect(sameContent(stored, { f: '=A1', ct: { fa: '0.00%' } })).toBe(false);
    expect(
      sameContent(
        { v: 1, ct: { t: 'n' } },
        { v: 1, ct: { fa: 'General', t: 'n' } },
      ),
    ).toBe(false);
  });

  it('stores a formula as tokens and shows it as A1 text again', () => {
    const stored = toStoreContent({ f: '=SUM(A1:B2)' }, 'T', resolver);
    expect(stored.f).toBeUndefined();
    expect(stored.fx?.refs).toHaveLength(1);
    expect(toEngineContent(stored, 'T', resolver)).toEqual({
      f: '=SUM(A1:B2)',
    });
  });
});

describe('a formula whose value waits on a fetch', () => {
  const pending = new Promise(() => {});
  const cell = (m: string) => ({ f: '=EOA("x")', v: pending, m });

  it('stores no result while the cell shows the promise itself', () => {
    expect(engineParts(cell(String(pending))).result).toEqual({ v: null });
  });

  it('stores what the cell shows, never the promise', () => {
    for (const shown of ['Loading...', 'landed'])
      expect(engineParts(cell(shown)).result).toEqual({ v: shown, m: shown });
  });
});
