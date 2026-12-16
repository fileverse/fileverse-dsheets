# Parity triage: NUM (run 008, 2026-12-16)

ORC-01 SAME and ORC-02 differs in A1 only, so the verdicts count. NUM-05 is SAME. NUM-01, 02, 03, 04 and 06 are NEW. No row is in `PARITY.md` yet: `bug` rows need a ticket id, `intended` and `google-only` need a product decision.

## Proposed bugs

| # | Difference | Cells |
|--|--|--|
| 1 | `=SUM(A1:B1)` counts the plain-text `5` in B1: dSheet 1239, Google 1234 | NUM-02 A7 |
| 2 | `=TEXT(A1,"$#,###")` becomes a number (right aligned, currency format); Google keeps text | NUM-02 A5 |
| 3 | Booleans are drawn left; Google centres them | NUM-01 A9, NUM-02 A6, NUM-04 A4 |
| 4 | 16 and 20 digit input counts as a number (right aligned); Google stores it as text | NUM-03 A2, A3 |

## Needs your decision

| # | Difference | Cells | My pick |
|--|--|--|--|
| 5 | Typed number is stored as a string (`"12"`). `ISNUMBER`, `SUM` and `COUNT` behaved the same. [Unverified] export and sort | NUM-01 A1-A3, A6; NUM-02 A1; NUM-03 A1, A4, A5; NUM-04 A2; NUM-06 A2, A4, A6 | check XLSX export first, then decide: bug or reader fix |
| 6 | Number then Plain text on `6`: dSheet `6`, Google `6.00` | NUM-02 C1 | intended |
| 7 | `'123` also sets the Plain text format in dSheet; same display | NUM-01 A10 | intended |

## Seen in screenshots, not in any compared field

- Wrap on a long number: dSheet wraps it onto two lines, Google does not wrap numbers (NUM-06 A4).
- In a default-width column dSheet draws a long number from the left (NUM-03 A1-A3). Both sides' `align` is the nominal one, not where an overflowing value is drawn.

## Harness faults found and fixed on the way

- The Google "Number" menu matcher never matched, so the step waited until the test timed out.
- A case that timed out left no row in the summary. It is now BLOCKED with the step it stopped on.
- Google's plain-text format has no pattern and was read as no format.
