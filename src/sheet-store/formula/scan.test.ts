import { describe, expect, it } from 'vitest';
import { scanReferences } from './scan';

const sheets = (text: string, names: string[]) =>
  scanReferences(text, names).map((span) => span.sheet);

describe('unquoted tab names in a formula', () => {
  it.each(['Данные', '数据', 'डेटा', 'Δ1'])('reads %s as a tab', (name) => {
    expect(sheets(`=${name}!A1+B2`, ['Sheet1', name])).toEqual([name, null]);
  });

  it('does not match a non-Latin name inside a longer word', () => {
    expect(sheets('=МоиДанные!A1', ['Данные'])).not.toContain('Данные');
  });
});
