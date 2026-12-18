/**
 * A blank (null/undefined) operand takes the type of the other side, as in
 * Google Sheets: 0 against a number, "" against text, FALSE against a boolean.
 * Two blanks are equal.
 */
export function coerceBlankPair(a, b) {
  const aBlank = a == null;
  const bBlank = b == null;
  if (aBlank && bBlank) return [0, 0];
  const fill = (other) =>
    typeof other === "string" ? "" : typeof other === "boolean" ? false : 0;
  return [aBlank ? fill(b) : a, bBlank ? fill(a) : b];
}

/**
 * A blank cell argument, by what the function takes (Google Sheets coerces by
 * parameter type). Most functions read a blank as 0, as they always did here.
 * The blank-aware ones below get null, since they test for it or skip it.
 */
const KEEPS_BLANK = new Set([
  // type tests
  "ISBLANK", "ISTEXT", "ISNONTEXT", "ISNUMBER", "ISLOGICAL", "ISERR",
  "ISERROR", "ISNA", "ISDATE",
  // counting and aggregates skip a blank reference
  "COUNT", "COUNTA", "COUNTBLANK", "SUM", "PRODUCT", "AVERAGE", "AVERAGEA",
  "MAX", "MAXA", "MIN", "MINA", "MEDIAN",
  // logic and flow
  "AND", "OR", "XOR", "IF", "IFS", "IFERROR", "IFNA", "SWITCH", "CHOOSE",
  "N", "T",
]);

// Text functions read a blank as "" (every text argument, or the first).
const BLANK_TEXT_ALL = new Set([
  "CONCAT", "CONCATENATE", "EXACT", "FIND", "SEARCH",
]);
const BLANK_TEXT_FIRST = new Set([
  "LEN", "LEFT", "RIGHT", "MID", "UPPER", "LOWER", "TRIM", "PROPER", "CLEAN",
  "CODE", "UNICODE", "SUBSTITUTE", "REPLACE", "REPT",
]);

export function coerceBlankArgs(symbol, params) {
  if (!params.some((p) => p == null)) return params;
  if (KEEPS_BLANK.has(symbol)) return params;
  return params.map((p, i) => {
    if (p != null) return p;
    if (BLANK_TEXT_ALL.has(symbol) || (i === 0 && BLANK_TEXT_FIRST.has(symbol)))
      return "";
    return 0;
  });
}
