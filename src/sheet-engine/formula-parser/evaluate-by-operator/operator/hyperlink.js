import { firstErrorOf } from "./../../helper/error-values";

export const SYMBOL = "HYPERLINK";

/**
 * HYPERLINK(url, [label]): shows the label, or the url when there is none.
 * A blank label shows as empty text, as in Google Sheets.
 */
export default function func(url, label) {
  const failed = firstErrorOf([url, label]);
  if (failed) return failed;
  const shown = arguments.length > 1 ? label : url;
  return shown == null ? "" : shown;
}

func.SYMBOL = SYMBOL;
