/** Excel's limit on a sheet name. */
const MAX_TAB_NAME = 31;

/** `base` with the first suffix that gives a name nothing in `taken` has; adds it. */
function freeName(
  base: string,
  suffix: (n: number) => string,
  taken: Set<string>,
  max = Infinity,
): string {
  for (let n = 2; ; n += 1) {
    const tail = suffix(n);
    const name = `${base.slice(0, max - tail.length)}${tail}`;
    if (taken.has(name.toLowerCase())) continue;
    taken.add(name.toLowerCase());
    return name;
  }
}

/**
 * New names for tabs whose name an earlier tab has, as two devices that each
 * added a tab leave them. `tabs` are in tab order, so every client that holds
 * the same tabs gets the same names.
 */
export function tabRenames(
  tabs: Array<{ id: string; name: string }>,
): Array<{ id: string; name: string }> {
  const taken = new Set(tabs.map((tab) => tab.name.toLowerCase()));
  const kept = new Set<string>();
  const out: Array<{ id: string; name: string }> = [];
  for (const { id, name } of tabs) {
    const key = name.toLowerCase();
    if (!kept.has(key)) kept.add(key);
    else
      out.push({
        id,
        name: freeName(name, (n) => ` (${n})`, taken, MAX_TAB_NAME),
      });
  }
  return out;
}

/** Whether two stored refs, flat objects of IDs and positions, name one range. */
function sameRef(a: unknown, b: unknown): boolean {
  const x = (a ?? {}) as Record<string, unknown>;
  const y = (b ?? {}) as Record<string, unknown>;
  const keys = Object.keys(x);
  return (
    keys.length === Object.keys(y).length && keys.every((k) => x[k] === y[k])
  );
}

type StoredName = {
  name?: unknown;
  ref?: unknown;
  scope?: unknown;
  localSheetId?: unknown;
};

/**
 * Entry writes for defined names two devices added under one name in one
 * scope: the one with the lowest entry ID (the one the editor already reads)
 * stays, a copy of the same range is removed (null) and another range is
 * renamed.
 */
export function nameRepairs(
  names: Array<[string, unknown]>,
): Array<[string, StoredName | null]> {
  const named = names
    .filter(
      (entry): entry is [string, StoredName & { name: string }] =>
        typeof (entry[1] as StoredName | null)?.name === 'string',
    )
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const taken = new Set(named.map(([, value]) => value.name.toLowerCase()));
  const kept = new Map<string, StoredName>();
  const out: Array<[string, StoredName | null]> = [];
  for (const [id, value] of named) {
    const scope = value.scope === 'sheet' ? value.localSheetId : '';
    const key = `${String(scope ?? '')}|${value.name.toLowerCase()}`;
    const first = kept.get(key);
    if (!first) kept.set(key, value);
    else if (sameRef(first.ref, value.ref)) out.push([id, null]);
    else
      out.push([
        id,
        { ...value, name: freeName(value.name, (n) => `_${n}`, taken) },
      ]);
  }
  return out;
}
