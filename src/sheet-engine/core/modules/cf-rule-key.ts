import _ from 'lodash';
import { v4 as uuidv4 } from 'uuid';

/**
 * The conditional-format dialog opens a rule from the sheet's rule list. A
 * collaborator can add, delete or reorder rules while it is open, and a
 * collaborator's row insert rewrites a rule's `cellrange`, so the rule's
 * position, and its content, can both change under the dialog (TEC-3426).
 * Each rule therefore carries an `id`, set when it is created or when the
 * dialog first opens a rule that has none, and kept when the rule is edited.
 */

/** A fresh rule id. */
export const newRuleId = () => `cf-${uuidv4()}`;

type Rule = { id?: unknown } | null | undefined;

/**
 * Gives each rule in `rules` that has no id one. Mutates the rules: call it on
 * an Immer draft. Returns `rules`.
 */
export function ensureRuleIds<T extends Rule>(
  rules: T[] | null | undefined,
): T[] | null | undefined {
  rules?.forEach((rule) => {
    if (rule && typeof rule === 'object' && !rule.id) {
      (rule as { id?: string }).id = newRuleId();
    }
  });
  return rules;
}

/**
 * `rules` is the list as it is now, `opened` a copy of the rule taken when the
 * dialog opened it, `hint` the position it had then.
 *
 * Returns the position of that rule now, or null when it is gone. A rule with
 * an id is found by it, `hint` first (copies made by a paste can share an id).
 * Failing that, a rule that has no id is matched on the rest of its content:
 * an undo back past the open removes the id the open assigned, and a
 * collaborator's older client can drop it. This fails once the rule changes.
 */
export function resolveRuleKey(
  rules: unknown[] | null | undefined,
  opened: unknown,
  hint: string | null,
): string | null {
  if (!rules || opened == null) return null;
  const at = hint == null ? -1 : Number(hint);
  const id = (opened as { id?: unknown }).id;
  const sameId = (rule: unknown) =>
    !!id && (rule as { id?: unknown } | null | undefined)?.id === id;
  if (id) {
    if (Number.isInteger(at) && sameId(rules[at])) return String(at);
    const byId = rules.findIndex(sameId);
    if (byId !== -1) return String(byId);
  }
  const sameContent = (rule: unknown) =>
    !(rule as { id?: unknown } | null | undefined)?.id &&
    _.isEqual(_.omit(rule as object, 'id'), _.omit(opened as object, 'id'));
  if (Number.isInteger(at) && sameContent(rules[at])) return String(at);
  const found = rules.findIndex(sameContent);
  return found === -1 ? null : String(found);
}
