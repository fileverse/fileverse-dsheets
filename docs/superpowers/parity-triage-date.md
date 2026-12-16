# Parity triage: DATE (runs 023 and 024, 2026-12-16)

ORC-01 SAME and ORC-02 differs in A1 only, so the verdicts count. DATE-01 to 05 are BUG, DATE-06 is SAME. Not checked on the `main` build. Google locale is `en_GB`.

## Bugs (added to TEC-3480 and `PARITY.md`)

| # | Difference | Cells | Priority |
|--|--|--|--|
| 1 | Date minus date shows a date (`25/01/1900`) instead of `25` | DATE-02 B3, D3 | High |
| 2 | Drag-filling one date copies it; Google counts up | DATE-04 A2-D4 | High |
| 3 | `=TEXT(d,"dd/mm/yyyy")` gives `#ERROR` | DATE-03 A7 | High |
| 4 | `=DATEVALUE("21/01/2026")` gives `#ERROR` | DATE-03 A5 | Medium |
| 5 | `=A1+1` over a date formatted as Plain text gives `#ERROR` | DATE-05 B1, B2 | Medium |
| 6 | Clear formatting drops the date format | DATE-05 A5, B5, A6, B6 | Medium |
| 7 | A date with a weekday name stays text | DATE-01 A6, A13 | Low |
| 8 | Applying Date to a number gives `d/M/yyyy`, not `dd/MM/yyyy` | DATE-05 A3-B4 | Low |
| 9 | Typed `Jan 21 2026` shows with a comma | DATE-01 A4 | Low |

Dates were checked on display, value, alignment and format. The causes were not traced in the code.

## Same on both sides

- `21/01/2026`, `1/2/26`, `21-Jan-2026`, `21 January 2026`, `2026-01-21`, `21/01/2026 14:30`.
- Invalid dates (`31/02/2026`, `15/13/2026`, `29/02/2025`) stay text; `29/02/2024` is a date.
- `date + 1` and `date + 30` across a month end.
- `DATE`, `EDATE`, `EOMONTH`, `WORKDAY`, and `DATEVALUE` of an ISO string.
- Pasted date strings, US and UK order (DATE-06).

## Harness changes

- New step `paste-text`: puts text on the clipboard and pastes it, as from another application.
- `noChangeOk` now covers Number, Plain text and Date on the dSheet side.
- The Google reader gives a date with no pattern (a formula result) the `en_GB` default, `dd/mm/yyyy`.
- The normaliser treats `MM` and `mm` in a date format as the same.
- DATE-01 gained `Wed 21 Jan 2026`: the spec's `Mon 21 Jan 2026` is the wrong weekday.
