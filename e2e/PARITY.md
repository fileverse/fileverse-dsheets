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
