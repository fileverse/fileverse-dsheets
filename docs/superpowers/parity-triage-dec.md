# Parity triage: DEC (runs 013 and 014, 2026-12-16)

ORC-01 SAME and ORC-02 differs in A1 only, so the verdicts count. Run 014: DEC-01, 03, 04, 05 and 06 are BUG. DEC-02 was NEW for the range difference (bug 5), since classified as `bug`; run 015 confirms. Not checked on the `main` build.

## Bugs (added to TEC-3480 and `PARITY.md`)

| # | Difference | Cells | Priority |
|--|--|--|--|
| 1 | Decimal buttons set no number format: lost on XLSX export, on retype (`7` against `7.0`), on fill (`3`, `4` against `3.0`, `4.0`); a formula over decimal cells shows `3.75` against `3.750` | every `numberFormat` row; DEC-05 A3; DEC-06 A2, C3, C4 | Medium |
| 2 | `123.365` shows `123.36` (Google `123.37`); `-1.5` shows `-1` (Google `-2`) | DEC-03 A1, A6 | Medium |
| 3 | `=1/3` shows one digit fewer; a 13 digit result shows as `1.52416E+12` | DEC-05 A5, A7, A9 | Low |
| 4 | Typed number stored as text (already in TEC-3480) | every `value` row | Low |
| 5 | Increase or decrease over a range: dSheet moves each cell from its own decimals (`1.0`, `1.250`, `1.1250`); Google gives the whole range the first cell's new format (`1.0`, `1.3`, `1.1`) | DEC-02 A2, A3, B2, B3 | Medium |

[Inference] DEC-05 A9 follows from A5: one decrease starts from one digit fewer. The cause of the other rows in bug 1 was not traced.

## Same on both sides

- Edit mode after a decimal change holds the stored value (DEC-04 A1, A2).
- Clear formatting keeps the decimals on both sides. Checked separately on Google, by shortcut and by menu: it removes bold and keeps the number format.
- `0.5`, `1.5`, `2.5` at 0 decimals; `=0.1+0.2`; `1E+16`.

## Harness changes

- `clear-format` has a dSheet driver (Cmd or Ctrl + backslash, the same gesture as Google). The right-click "Clear formatting" item runs a different function and was not tested.
- `compareCase` applies a case's `tolerance`, relative, to number-against-number `value` differences. Only DEC-05 sets it (1e-15). No run showed a difference for it to drop.

## Export check

One cell outside the suite: `5` with one added decimal exports to XLSX as `5` with no number format.
