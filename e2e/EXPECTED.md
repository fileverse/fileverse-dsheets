# Expected results

What a run of this suite shows on this branch today. Measured on 2026-12-04
against the store branch at `e2318c9` with this suite's package changes, the
single-window legs in one run and the two-window legs in the latest run of each
area, all on the same builds.

Compare each run's `SUMMARY.md` with this file:

- A leg that matches its row below is not news.
- A leg not listed below should PASS. Anything else is new: a regression in the
  store or in the suite, or a setup problem (see "Reading a run" in README.md).
- A listed leg that now passes means a fix landed. Check it, then update this
  file.

The known-bad row must read ORACLE OK.

Any leg can come back FLAKY when fast typing drops a character. Rerun the
scenario once; it is news only if it fails again.

When a change fixes one of these, or a decision changes what is expected, update
the row in the same change. When a difference is decided to be intended, add an
`intended` entry to the scenario and change its row to EXPECTED.

## Legs that do not pass

Last run: 104 single-window legs (89 PASS, 1 EXPECTED, 2 REGRESSION, 11 FAIL)
and 13 two-window FAILs plus 1 EXPECTED. "v1" is the branch with the store off.

Those counts are from before the STR-05, TAB-01, TAB-02 and EDIT-05 fixes. Since
then the STR, TAB and EDIT single-window legs were rerun, and two two-window
legs: CON-03, which passes at `5d1029d` now that edits following their row after a
sort is intended, so it has no row, and STR-11, EXPECTED at `1e989c7`. The
STR-05, STR-11, TAB-01, TAB-02 and EDIT-05 rows below show the reruns.

After the XLSX number format change (2026-12-04, `66449f1` with that change),
every store-on leg was run again, and the prop-off legs of HIST, FILE and most
of EDIT and FMT. The other prop-off legs export no XLSX and were not all rerun.
EDIT-07 store-on did not finish (see "Seen unstable"); the other verdicts match
this file.

| Scenario | Leg | Verdict | What it shows | Where the bug is |
| -- | -- | -- | -- | -- |
| EDIT-05 | prop-off | EXPECTED | E1 and E2, results over a crypto cell, are stored as text ("9.00 ETH", "4.50 ETH", format `@`) where main holds numbers, as a crypto SUM is. | intended |
| EDIT-06 | prop-off | REGRESSION | F1 `=C1+D1` over an ETH cell and a BTC cell: main "6.5", branch "6.50 BTC". | not decided: no rule yet for mixed units |
| STR-03 | store-on, two-windows | FAIL | C2, a SUM over a range a row was deleted from: v1 15, store 10 (10 is right). v1 is right again after reload. The export shows the same. | v1 engine, same on main |
| STR-04 | store-on, two-windows | FAIL | The same on a tab not opened since load: Sheet2!A2 v1 15, store 10. | v1 engine, same on main |
| STR-05 | prop-off | EXPECTED | After a sort, formulas outside the sorted cells keep the positions they name: C1 `=A3` showing 3 and A6 `=SUM(A1:A5)`, where main holds `=A1` and `=SUM(A5:A2)`. | intended |
| STR-05 | two-windows | FAIL | Measured before the fix, not rerun. Both store windows hold C1 `=A1` showing 1 (want `=A3`, 3) and A6 `=SUM(A5:A2)` showing 14 (want `=SUM(A1:A5)`, 15). | store |
| STR-09 | two-windows | FAIL | Pasted results in D6 and D7 arrive as the text "0" with the store off; with the store on they are the number 0. | v1 collaboration |
| STR-11 | two-windows | EXPECTED | D1, a `=B3` formula shifted there from E1 without recalculation, shows 0 with the store on, where window B recalculated it over an empty B3; with the store off it keeps "b3". | intended |
| HIST-03 | store-on, two-windows | FAIL | C1 after a column delete: v1 6, store 4 (4 is right), after the delete, at the end and in the export. | v1 engine, same on main |
| HIST-06 | store-on, two-windows | EXPECTED | A reference to a deleted tab: the store shows `#REF!` (formula `=#REF!`) in Sheet1!A1 where v1 shows 5; undo brings `=Sheet2!A1` back. | intended |
| TAB-01 | two-windows | FAIL | Measured before the fix, not rerun. "Add tab" stays on Sheet1 with the store on, so the typing meant for the new tab lands in Sheet1!B1. | store |
| TAB-02 | two-windows | FAIL | Measured before the fix, not rerun. `='2026'!A1` is stored as `=2026!A1`. The value is still 40, also after reload and in the export. | store |
| TAB-04 | store-on | FAIL | After a reorder, v1's XLSX export keeps the old tab order and writes Sheet2!A1 as the text "20". The store's export is right. | v1 export, same on main |
| FMT-07 | two-windows | FAIL | With the store off, the first link added (B2) is lost, even in the window that added it. With the store on, B2 and B3 stay. | v1 collaboration |
| RULE-01 | store-on, two-windows | FAIL | After a row insert inside a conditional-format range, v1 holds two rules (one duplicated for the new row), the store one rule over A1:A7. The sheet looks the same. | not decided which is right |
| RULE-04 | store-on | FAIL | Checkbox values "no" in B2:B3 are lost on reload in v1 and kept by the store (lines marked `reloaded:`). | v1 engine, same on main |
| FILE-01 | store-on | FAIL | In tabs added by importing an xlsx, v1's XLSX export writes formula results as text (Data!B4 "14.5", Calc!A1 "29"); the store's holds numbers. Number formats agree. | v1 export |
| FILE-01, FILE-02 | two-windows | FAIL | After an xlsx import in two store windows, both windows' self-checks find cells that differ from the store and redraw them (`self-check-mismatch` events). The settled sheets agree. | store collaboration |
| FILE-04 | prop-off | EXPECTED | The branch's XLSX export keeps the Percent format typed on Sheet1!C2 (`#0.00%`), where main writes none. | intended |
| FILE-03 | store-on | FAIL | v1's CSV export writes the empty cell C3 as the number 0. | v1 export, same on main |

## Seen unstable

From a rerun of these legs with one worker on 2026-12-04. Each failed its retry
too, unless said.

- EDIT-07 prop-off: "paste at A66 changed nothing", then "paste at A34 changed
  nothing". Both attempts stopped on the `main` build.
- EDIT-07 store-on, 2026-12-04: "paste at A18 changed nothing", then "paste at
  A6 changed nothing" (three workers), then "Sheet1!A500 never showed 500" with
  one worker, the column holding gaps between pasted blocks. It was not rerun on
  a build without the XLSX change.
- STR-09 prop-off: REGRESSION twice. The formulas in D6 and D7 were missing on
  the branch in the first attempt and on `main` in the second.
- STR-09 store-on: FAIL once, then passed.

## Scenarios with no leg verdict

CON-08 (a late joiner) and MIX-a to MIX-d (main and branch windows in one room)
report a test result, not a leg verdict. All five pass.

## Passing, but not settled

- RULE-05: dragging the last cell of a named range leaves the name where it was,
  in both modes, so the leg passes. Whether the store should move the name with
  the cell is not decided.
- FMT-04 and CON-09: the frozen row line does not move when a row is inserted
  above it, in any build. The scenarios check the rows only.
- RULE-03: comment markers move with their cell in both modes. The demo keeps
  comment threads in each window's memory, so whether threads follow their rows
  cannot be checked here.
