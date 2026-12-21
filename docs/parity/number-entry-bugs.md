# Number entry: parity bugs, root causes and fixes

Base Grid - Numbers (TEC-3501). dSheet vs Google Sheets, typing and pasting numbers.

| # | Bug | Root cause | Fix |
|--|--|--|--|
| 1 | `1,234.5` in a Number or Scientific cell shows `NaN.00` | Grouped string failed `isRealNum`, format applied to a string | Convert grouped number before formatting |
| 2 | `1e15`, `1E-7` kept as typed | General path never picked a scientific format | Give `0.00E+00` for exponent input |
| 3 | `.5` kept as text; editor showed `1e-7` | Empty digits before the dot failed the number check; editor skipped plain-digit conversion | Accept `.5`; editor returns plain digits |
| 4 | `+5` kept as text | Leading `+` not read as a formula | `+5` becomes `=5` (typed), `=+5` (pasted) |
| 5 | Typed numbers stored as strings | General branch kept the typed string | Store a number; 8 binding specs updated |
| 6 | `1,234.5` gets `#,##0.0` | Decimals taken from typed digits | At least 2 decimals: `#,##0.00` |
| 7 | `0.30000000000000004` kept in full | No 15-digit rounding | Round to 15 significant digits (typed and pasted) |
| 9 | 20-digit number right-aligned, wrong format | Treated as numeric; Number format left `ht: 2` on blank cell | Stay text, align left, drop `ht: 2` |
| 11 | Retype case blocked | Harness read only `v` and `m`; typed links are rich text | Count `ct.s` as typed content |
| 12 | Number over text with a `.` or `%` stays text | `genarate` gave such text the `@` format | General text format instead |
| 13 | Paste over a link keeps the old text | Paste kept `ct.s`, `inlineStr` and `hl` | Clear them when a plain value replaces rich text |
| 15 | Pasted `+5` in a multi-row paste stays a number | Only a lone `+5` was handled | Check each pasted cell, make `=+5` |
| 16 | Pasted `1,234.5` stays text | Paste never converted grouped numbers | Convert, apply `#,##0.00` in a General cell |
| 17 | Pasted `1e15` has no scientific format | Paste kept the destination format | Adopt scientific and grouped formats on General cells |
| 18 | Pasted 20-digit integer loses digits | `parseFloat` on any number-like text | Keep 16+ digit integers as text |
| 4a | Date cell: `5/1/1900` and `d/m/yyyy` vs Google `04/01/1900`, `dd/mm/yyyy` | 1900 epoch and deliberate default date format | Open, out of scope |
| 8 | Increase decimals on a blank cell shows `10.0`; Google shows `10` | dSheet stores a decimal hint on the blank cell | Open, not written |

Bug numbers follow the ticket. Row 14 (pasted rounding) is part of 7, and 10 (date format not staying) did not reproduce.
