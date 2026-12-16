# Parity triage: PCT (runs 009 and 010, 2026-12-16)

ORC-01 SAME and ORC-02 differs in A1 only, so the verdicts count. PCT-02 is SAME. PCT-01, 03, 04 and 05 are NEW; PCT-04 and 05 gave the same rows in both runs. No row is in `PARITY.md` yet. Not checked on the `main` build.

## Proposed bugs

| # | Difference | Cells | Priority |
|--|--|--|--|
| 1 | With `5%`, `10%`, `20%` typed: `=A1+1`, `=A1*2` and `=A1+B1` give `#ERROR`; Google gives 105%, 0.1, 25% | PCT-04 C1-C3 | High |
| 2 | `=SUM(A1:A2)` over typed 5% and 10% gives 1500%; Google 15% | PCT-04 C4 | High |
| 3 | A typed percent with decimals gets the format `0%` (still shows `5.5%`); Google uses `0.00%` and shows `5.50%` | PCT-01 A2, PCT-05 A5 | Medium |
| 4 | Decrease decimals does nothing on typed `5.55%`; Google shows `5.6%` | PCT-05 A2 | Medium |
| 5 | Percent applied to an empty cell, then `5` typed: dSheet `5%`, Google `5.00%` | PCT-03 A1-A4 | Low |

[Inference] 1 and 2 share one cause, and so do 3 and 4 (a decimal decrease from format `0%` has nothing to remove). Neither cause was traced in the code.

## Needs your decision

| # | Difference | Cells | My pick |
|--|--|--|--|
| 6 | `50 %` (with a space) is 0.5 in dSheet and text in Google | PCT-01 A4 | intended |
| 7 | `5%%` gets the Plain text format in dSheet; same display | PCT-01 A5 | intended |
| 8 | Edit mode on a 5% cell shown as `5.0%`: dSheet editor holds `5.0%`, Google `5%` | PCT-05 A1 edit | bug, low |
