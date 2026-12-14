// Mirrors `simpleSheetName` in the formula-parser lexer, minus a leading digit.
const BARE_SHEET_NAME = /^[A-Za-z_\u00C0-\u02AF][A-Za-z0-9_\u00C0-\u02AF]*$/;
// Bare names the parser would read as something else.
const LOOKS_LIKE_CELL = /^[A-Za-z]{1,3}[0-9]+$/;
const LOOKS_LIKE_R1C1 = /^[Rr][0-9]*[Cc][0-9]*$/;
const RESERVED = /^(TRUE|FALSE)$/i;

/** Whether a tab name must be quoted in a formula, as `'2026'!A1`. */
export function sheetNameNeedsQuotes(name: string): boolean {
  return (
    !BARE_SHEET_NAME.test(name) ||
    LOOKS_LIKE_CELL.test(name) ||
    LOOKS_LIKE_R1C1.test(name) ||
    RESERVED.test(name)
  );
}
