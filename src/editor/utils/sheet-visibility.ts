// Which tabs an import or export treats as hidden.

export type VisibilitySheet = { hide?: number; order?: number };

/** Sheet indexes in tab order: the order `planTabs` gives the sheet store. */
const tabOrder = (sheets: VisibilitySheet[]): number[] => {
  const order = (i: number) => sheets[i].order ?? Infinity;
  return sheets.map((_, i) => i).sort((a, b) => order(a) - order(b) || a - b);
};

/**
 * Per sheet, whether it is hidden. A workbook needs one visible tab, so when
 * every tab is hidden the first one counts as visible.
 */
export function hiddenFlags(sheets: VisibilitySheet[]): boolean[] {
  const flags = sheets.map((sheet) => sheet.hide === 1);
  if (sheets.length > 0 && flags.every(Boolean))
    flags[tabOrder(sheets)[0]] = false;
  return flags;
}

/** Position in tab order of the first visible tab. */
export function firstShownPosition(sheets: VisibilitySheet[]): number {
  const flags = hiddenFlags(sheets);
  return Math.max(
    0,
    tabOrder(sheets).findIndex((i) => !flags[i]),
  );
}
