import _ from 'lodash';

/**
 * The conditional-format dialog opens a rule by its position in the sheet's
 * rule list. A collaborator can add, delete or reorder rules while the dialog
 * is open, and saving then replaced whatever rule sits at that position now
 * (TEC-3426). `rules` is the list as it is now, `opened` a copy of the rule
 * taken when the dialog opened it, `hint` the position it had then.
 *
 * Returns the position of that rule now: `hint` when the rule is still there,
 * otherwise where it moved to, or null when it is gone.
 */
export function resolveRuleKey(
  rules: unknown[] | null | undefined,
  opened: unknown,
  hint: string | null,
): string | null {
  if (!rules || opened == null) return null;
  const at = hint == null ? -1 : Number(hint);
  if (Number.isInteger(at) && _.isEqual(rules[at], opened)) return String(at);
  const found = rules.findIndex((rule) => _.isEqual(rule, opened));
  return found === -1 ? null : String(found);
}
