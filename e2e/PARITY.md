# dSheet vs Google Sheets: registry of classified differences

Every difference `npm run parity` finds is either listed here or the run fails
(`NEW`). Google Sheets is the reference. One row per difference.

| Class | Meaning | Ref column holds |
|--|--|--|
| `bug` | dSheet is wrong; it has its own ticket | the ticket id |
| `intended` | dSheet differs on purpose | the reason (a product decision) |
| `google-only` | Google behaviour we will not match | the reason (a product decision) |

Rules:

- A row matches only when case, tab, cell, field and **both values** match
  exactly. dSheet and Google values are JSON: `"5"` is text, `5` is a number,
  `null` is empty, `true` is a boolean. Write `\|` for a pipe inside a value.
- Never add an `intended` or `google-only` row to turn a run green. Both need
  a product decision, and the reason goes in the Ref column.
- A row that no longer matches any difference is reported as stale. Remove it
  when the bug is fixed.

| Case | Tab | Cell | Field | dSheet | Google | Class | Ref |
|--|--|--|--|--|--|--|--|
| entry.percentage.retype-over-other-type | Sheet1 | A7 | numberFormat | "\"$\"#,##0" | null | intended | Owner decision, 2026-12-21: text typed over a currency cell keeps the currency format (TEC-3504 R6). Google drops a format it detected from typing; whether it keeps one set from the toolbar was not probed |
| entry.percentage.retype-over-other-type | Sheet1 | B7 | numberFormat | "\"$\"#,##0" | null | intended | Owner decision, 2026-12-21: same as A7 (TEC-3504 R6) |
| entry.percentage.retype-over-other-type | Sheet1 | C7 | numberFormat | "\"$\"#,##0" | null | intended | Owner decision, 2026-12-21: same as A7, for pasted text (TEC-3504 R6) |
| entry.percentage.retype-over-other-type | Sheet1 | C7 | text | "$NaN" | "5%%" | bug | TEC-3504 |
| entry.percentage.retype-over-other-type | Sheet1 | C7 | align | "right" | "left" | bug | TEC-3504 |
