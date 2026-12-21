// Google reads plain text pasted into a sheet as tab-separated fields: it trims
// each field, unquotes a quoted one ("a ""b""" is a "b") and reads a leading
// apostrophe as "this is text" (the apostrophe is not kept).
// Multi-line fields are left alone; the paste path handles them separately.
export function cleanPastedText(raw: string): {
  value: string;
  quotePrefixed: boolean;
} {
  if (/[\r\n]/.test(raw)) return { value: raw, quotePrefixed: false };
  let value = raw.trim();
  if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) {
    value = value.slice(1, -1).replace(/""/g, '"');
    return { value, quotePrefixed: false };
  }
  if (value.length > 1 && value.startsWith("'")) {
    return { value: value.slice(1), quotePrefixed: true };
  }
  return { value, quotePrefixed: false };
}
