# Parity triage: CUR (runs 016 to 018, 2026-12-16)

ORC-01 SAME and ORC-02 differs in A1 only, so the verdicts count. CUR-01, 03 and 04 are BUG, CUR-02 is INTENDED (run 020). Not checked on the `main` build. Google locale is `en_GB`.

## Bugs (added to TEC-3480 and `PARITY.md`)

| # | Difference | Cells | Priority |
|--|--|--|--|
| 1 | A typed `£` value is stored as text, so formulas over it give `#ERROR`; `=A1/A3` shows `VALUE` | CUR-01 A2; CUR-03 A1, A3, C1-C5, C7; CUR-04 A1-A3, C1-C4, D6, E1 | High |
| 2 | A typed amount with decimals loses them: `€2.50` shows `€3`, `$1,234.5` shows `$1,235` | CUR-03 E2; CUR-01 A5 text | Medium |
| 3 | `=E1/E2` over two euro cells shows `€2`; Google shows `2` | CUR-03 F4 | Low |

CUR-03 C5 (`=SUM` over `£5`, `$10`, `£2.50`) also depends on the intended dollar behaviour: with `£` fixed, dSheet would still count `$10` and Google would not.

## Intended

| Difference | Cells |
|--|--|
| Typed `$5` in a UK sheet: dSheet reads a number with a dollar format; Google keeps text | CUR-01 A1, A5; CUR-03 A2, C6 |
| Applying Currency gives `$` in dSheet and `£` in Google | CUR-02 A1-A4; CUR-04 B1-B3 |

[Inference] Both come from dSheet having no sheet locale; no locale setting was searched for in the code.

## Same on both sides

- `€5` is read as currency. `5$` stays text.
- Moving a currency cell keeps its value, and a formula that pointed at it follows.
- Formulas over euro cells, apart from division.

## Harness changes

- New steps `clear` (Delete key) and `move` (drag the selection border).
- Currency on the dSheet side uses the number format menu's "Currency"; Google uses the toolbar button. The dSheet toolbar `$` button only opens a picker.
- The dSheet driver now sends a first character outside a US keyboard as a keydown. Before this, `£5` landed as `5`, a driver fault.
- The Google drag must hover the border line before the draggable cover appears.
- `€` cells were added to CUR-03 so formulas are tested apart from the `£` bug.
