# Parity triage: PST (runs 028 to 031, 2026-12-16)

ORC-01 SAME and ORC-02 differs in A1 only, so the verdicts count. PST-03 is SAME, the other eight are BUG. Not checked on the `main` build. Google locale is `en_GB`.

## Bugs (added to TEC-3480 and `PARITY.md`)

| # | Difference | Cells | Priority |
|--|--|--|--|
| 1 | Paste values only (Cmd or Ctrl+Shift+V) after an in-app copy still pastes formulas | PST-02 E1, E2, D3, E3 | High |
| 2 | Pasting from Google drops formulas | PST-06 C6 | Medium |
| 3 | Copying to Google drops formulas | PST-07 C6 | Medium |
| 4 | `€5` pasted from Google stays text | PST-06 C3 | Medium |
| 5 | A pasted percentage gets no percent format | PST-04 C2, PST-05 B3, PST-06 C2 | Low |
| 6 | Pasting a copied cell into the editor adds two blank lines | PST-08 G1 | Medium |
| 7 | The copied `text/plain` ends with a newline | PST-09 | Low |

Bug 1: `handlePasteByClick` in `clipboard-entry.ts` does a full paste when there is an in-app copy. The other causes were not traced.

Also seen, already in TEC-3480: a typed number is stored as text (PST-01, 02, 06, 07, 09) and `TRUE` is left aligned (PST-04).

## Same on both sides

- Copy and paste within the product: values, relative and absolute formulas, text, percent and date formats (PST-01).
- A multi-line cell, pasted into the editor and then copied (PST-03).
- Outside text pasted into the editor (PST-08 A4).
- The HTML table structure of a copy (PST-09).

Merged cells are not compared, so the merges of the pasted HTML table (PST-05) were not checked.

## Harness changes

- `paste` gained `values` and `edit` modes; `paste-text` gained `html` and `edit`.
- New step `clipboard`: copies, then compares `text/plain` exactly and the table structure.
- A `cross-paste` also pastes natively in the source product, so there is something to compare with.
- Paste values is sent with the browser's "paste and match style" command. A plain automated Cmd+Shift+V raised no paste event.
- The normaliser reads a dSheet rich text cell (`\r\n`, no value) like a multi-line value.
