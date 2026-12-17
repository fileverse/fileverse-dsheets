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
