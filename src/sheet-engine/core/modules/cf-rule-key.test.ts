/* eslint-disable @typescript-eslint/no-explicit-any */
import { applyPatches, enablePatches, produceWithPatches } from 'immer';
import { describe, expect, it } from 'vitest';
import { ensureRuleIds, newRuleId, resolveRuleKey } from './cf-rule-key';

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

const withId = (n: number, id: string) => ({ ...rule(n), id });

describe('resolveRuleKey with rule ids', () => {
  it('finds the rule after a collaborator changed its range (content differs)', () => {
    const opened = withId(2, 'cf-b');
    const shifted = {
      ...withId(2, 'cf-b'),
      cellrange: [{ row: [1, 10], column: [0, 0] }],
    };
    const rules = [withId(1, 'cf-a'), shifted, withId(3, 'cf-c')];
    expect(resolveRuleKey(rules, opened, '1')).toBe('1');
  });

  it('finds the rule after it moved and changed at once', () => {
    const opened = withId(2, 'cf-b');
    const edited = { ...withId(5, 'cf-b') };
    const rules = [withId(1, 'cf-a'), withId(3, 'cf-c'), edited];
    expect(resolveRuleKey(rules, opened, '1')).toBe('2');
  });

  it('returns null when no rule has the id, even if another rule has the same content', () => {
    const opened = withId(2, 'cf-b');
    const rules = [withId(1, 'cf-a'), { ...rule(2), id: 'cf-z' }];
    expect(resolveRuleKey(rules, opened, '1')).toBeNull();
  });

  it('prefers the hinted position when a paste left two rules with one id', () => {
    const opened = withId(2, 'cf-dup');
    const rules = [withId(2, 'cf-dup'), withId(2, 'cf-dup')];
    expect(resolveRuleKey(rules, opened, '1')).toBe('1');
  });

  it('falls back to content when an older client dropped the id', () => {
    const opened = withId(2, 'cf-b');
    const { id: _id, ...bare } = opened;
    const rules = [rule(1), bare];
    void _id;
    expect(resolveRuleKey(rules, bare, '1')).toBe('1');
    expect(resolveRuleKey([rule(1), opened], opened, '0')).toBe('1');
  });
});

describe('resolveRuleKey after an undo removed the id the open assigned', () => {
  enablePatches();
  // The dialog opens a rule that has no id: the open assigns ids in a recorded
  // update, and an undo that goes back past it takes them off again.
  const openThenUndo = () => {
    const before: any[] = [rule(1), rule(2)];
    const [open, , inverse] = produceWithPatches(before, (draft: any[]) => {
      ensureRuleIds(draft);
    });
    return { opened: open[1], undone: applyPatches(open, inverse) as any[] };
  };

  it('finds the rule that lost its id', () => {
    const { opened, undone } = openThenUndo();
    expect((opened as any).id).toMatch(/^cf-/);
    expect(undone[1]).not.toHaveProperty('id');
    expect(resolveRuleKey(undone, opened, '1')).toBe('1');
  });

  it('finds it after it also moved', () => {
    const { opened, undone } = openThenUndo();
    expect(resolveRuleKey([rule(9), ...undone], opened, '1')).toBe('2');
  });

  it('returns null when that rule is gone', () => {
    const { opened, undone } = openThenUndo();
    expect(resolveRuleKey([undone[0]], opened, '1')).toBeNull();
  });
});

describe('ensureRuleIds', () => {
  it('gives an id to each rule without one and keeps the ones that have it', () => {
    const rules: any[] = [rule(1), withId(2, 'cf-keep'), rule(3)];
    ensureRuleIds(rules);
    expect(rules[1].id).toBe('cf-keep');
    expect(rules[0].id).toMatch(/^cf-/);
    expect(rules[2].id).toMatch(/^cf-/);
    expect(rules[0].id).not.toBe(rules[2].id);
  });

  it('ids are unique and tolerates a missing list', () => {
    expect(newRuleId()).not.toBe(newRuleId());
    expect(ensureRuleIds(undefined)).toBeUndefined();
  });
});
