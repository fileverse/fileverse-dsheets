import { describe, expect, it } from 'vitest';
import { resolveRuleKey } from './cf-rule-key';

const rule = (n: number) => ({
  type: 'default',
  conditionName: 'greaterThan',
  conditionValue: [String(n)],
  cellrange: [{ row: [0, 9], column: [0, 0] }],
});

describe('resolveRuleKey', () => {
  it('keeps the position when the rule is still there', () => {
    const rules = [rule(1), rule(2), rule(3)];
    expect(resolveRuleKey(rules, rule(2), '1')).toBe('1');
  });

  it('follows the rule when a collaborator added one before it', () => {
    const rules = [rule(9), rule(1), rule(2), rule(3)];
    expect(resolveRuleKey(rules, rule(2), '1')).toBe('2');
  });

  it('follows the rule when a collaborator deleted one before it', () => {
    const rules = [rule(2), rule(3)];
    expect(resolveRuleKey(rules, rule(2), '1')).toBe('0');
  });

  it('follows the rule when a collaborator reordered the list', () => {
    const rules = [rule(3), rule(2), rule(1)];
    expect(resolveRuleKey(rules, rule(1), '0')).toBe('2');
  });

  it('returns null when the rule is gone, so the position is never reused', () => {
    expect(resolveRuleKey([rule(1), rule(3)], rule(2), '1')).toBeNull();
  });

  it('returns null with no list, or no opened rule', () => {
    expect(resolveRuleKey(undefined, rule(1), '0')).toBeNull();
    expect(resolveRuleKey([rule(1)], undefined, '0')).toBeNull();
  });

  it('without a hint, finds the rule by content', () => {
    expect(resolveRuleKey([rule(1), rule(2)], rule(2), null)).toBe('1');
  });
});
