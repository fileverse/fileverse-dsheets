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
| NUM-01 | Sheet1 | A9 | align | "left" | "center" | bug | TEC-3480 |
| NUM-02 | Sheet1 | A5 | value | 1234 | "$1,234" | bug | TEC-3480 |
| NUM-02 | Sheet1 | A5 | align | "right" | "left" | bug | TEC-3480 |
| NUM-02 | Sheet1 | A5 | numberFormat | "\"$\"#,##0" | null | bug | TEC-3480 |
| NUM-02 | Sheet1 | A6 | align | "left" | "center" | bug | TEC-3480 |
| NUM-02 | Sheet1 | A7 | text | "1239" | "1234" | bug | TEC-3480 |
| NUM-02 | Sheet1 | A7 | value | 1239 | 1234 | bug | TEC-3480 |
| NUM-04 | Sheet1 | A4 | align | "left" | "center" | bug | TEC-3480 |
| PCT-01 | Sheet1 | A2 | text | "5.5%" | "5.50%" | bug | TEC-3480 |
| PCT-01 | Sheet1 | A2 | numberFormat | "0%" | "0.00%" | bug | TEC-3480 |
| PCT-03 | Sheet1 | A1 | text | "5%" | "5.00%" | bug | TEC-3480 |
| PCT-03 | Sheet1 | A1 | numberFormat | "0%" | "0.00%" | bug | TEC-3480 |
| PCT-03 | Sheet1 | A2 | text | "5.5%" | "5.50%" | bug | TEC-3480 |
| PCT-03 | Sheet1 | A2 | numberFormat | "0%" | "0.00%" | bug | TEC-3480 |
| PCT-03 | Sheet1 | A3 | text | "-2%" | "-2.00%" | bug | TEC-3480 |
| PCT-03 | Sheet1 | A3 | numberFormat | "0%" | "0.00%" | bug | TEC-3480 |
| PCT-03 | Sheet1 | A4 | numberFormat | "0%" | "0.00%" | bug | TEC-3480 |
| PCT-04 | Sheet1 | C1 | text | "#ERROR" | "105%" | bug | TEC-3480 |
| PCT-04 | Sheet1 | C1 | value | "#ERROR" | 1.05 | bug | TEC-3480 |
| PCT-04 | Sheet1 | C1 | align | "left" | "right" | bug | TEC-3480 |
| PCT-04 | Sheet1 | C1 | numberFormat | null | "0%" | bug | TEC-3480 |
| PCT-04 | Sheet1 | C2 | text | "#ERROR" | "0.1" | bug | TEC-3480 |
| PCT-04 | Sheet1 | C2 | value | "#ERROR" | 0.1 | bug | TEC-3480 |
| PCT-04 | Sheet1 | C2 | align | "left" | "right" | bug | TEC-3480 |
| PCT-04 | Sheet1 | C3 | text | "#ERROR" | "25%" | bug | TEC-3480 |
| PCT-04 | Sheet1 | C3 | value | "#ERROR" | 0.25 | bug | TEC-3480 |
| PCT-04 | Sheet1 | C3 | align | "left" | "right" | bug | TEC-3480 |
| PCT-04 | Sheet1 | C3 | numberFormat | null | "0%" | bug | TEC-3480 |
| PCT-04 | Sheet1 | C4 | text | "1500%" | "15%" | bug | TEC-3480 |
| PCT-04 | Sheet1 | C4 | value | 15 | 0.15000000000000002 | bug | TEC-3480 |
| PCT-05 | Sheet1 | A2 | text | "5.55%" | "5.6%" | bug | TEC-3480 |
| PCT-05 | Sheet1 | A2 | numberFormat | "0%" | "0.0%" | bug | TEC-3480 |
| PCT-05 | Sheet1 | A5 | text | "5.5%" | "5.50%" | bug | TEC-3480 |
| PCT-05 | Sheet1 | A5 | numberFormat | "0%" | "0.00%" | bug | TEC-3480 |
| PCT-05 | Sheet1 | A1 | edit | "5.0%" | "5%" | bug | TEC-3480 |
| NUM-01 | Sheet1 | A1 | value | "12" | 12 | bug | TEC-3480 |
| NUM-01 | Sheet1 | A2 | value | "12.5" | 12.5 | bug | TEC-3480 |
| NUM-01 | Sheet1 | A3 | value | "-3" | -3 | bug | TEC-3480 |
| NUM-01 | Sheet1 | A6 | value | " 7 " | 7 | bug | TEC-3480 |
| NUM-02 | Sheet1 | A1 | value | "1234" | 1234 | bug | TEC-3480 |
| NUM-03 | Sheet1 | A1 | value | "123456789012345" | 123456789012345 | bug | TEC-3480 |
| NUM-03 | Sheet1 | A4 | value | "123456789" | 123456789 | bug | TEC-3480 |
| NUM-03 | Sheet1 | A5 | value | "987654321" | 987654321 | bug | TEC-3480 |
| NUM-04 | Sheet1 | A2 | value | "5" | 5 | bug | TEC-3480 |
| NUM-06 | Sheet1 | A2 | value | "123456789012345" | 123456789012345 | bug | TEC-3480 |
| NUM-06 | Sheet1 | A4 | value | "123456789012345" | 123456789012345 | bug | TEC-3480 |
| NUM-06 | Sheet1 | A6 | value | "123456789012345" | 123456789012345 | bug | TEC-3480 |
| NUM-02 | Sheet1 | C1 | text | "6" | "6.00" | bug | TEC-3480 |
| NUM-02 | Sheet1 | C1 | value | 6 | "6.00" | bug | TEC-3480 |
| NUM-01 | Sheet1 | A10 | numberFormat | "@" | null | intended | dSheet sets Plain text on a cell typed as text with a leading apostrophe; display is the same (decided 2026-12-16) |
| PCT-01 | Sheet1 | A5 | numberFormat | "@" | null | intended | dSheet sets Plain text on unparsable input such as 5%%; display is the same (decided 2026-12-16) |
| PCT-01 | Sheet1 | A4 | value | 0.5 | "50 %" | intended | dSheet reads "50 %" (space before the sign) as 50%; more forgiving than Google (decided 2026-12-16) |
| PCT-01 | Sheet1 | A4 | align | "right" | "left" | intended | dSheet reads "50 %" (space before the sign) as 50%; more forgiving than Google (decided 2026-12-16) |
| PCT-01 | Sheet1 | A4 | numberFormat | "0%" | null | intended | dSheet reads "50 %" (space before the sign) as 50%; more forgiving than Google (decided 2026-12-16) |
| NUM-03 | Sheet1 | A2 | align | "right" | "left" | bug | TEC-3480 |
| NUM-03 | Sheet1 | A3 | align | "right" | "left" | bug | TEC-3480 |
| DEC-01 | Sheet1 | A1 | value | "5" | 5 | bug | TEC-3480 |
| DEC-01 | Sheet1 | A1 | numberFormat | null | "0.0" | bug | TEC-3480 |
| DEC-01 | Sheet1 | A2 | value | "5" | 5 | bug | TEC-3480 |
| DEC-01 | Sheet1 | A2 | numberFormat | null | "0.00" | bug | TEC-3480 |
| DEC-01 | Sheet1 | A3 | value | "5" | 5 | bug | TEC-3480 |
| DEC-01 | Sheet1 | A3 | numberFormat | null | "0.000" | bug | TEC-3480 |
| DEC-01 | Sheet1 | A4 | value | "1.5" | 1.5 | bug | TEC-3480 |
| DEC-01 | Sheet1 | A4 | numberFormat | null | "0" | bug | TEC-3480 |
| DEC-01 | Sheet1 | A5 | value | "1234" | 1234 | bug | TEC-3480 |
| DEC-01 | Sheet1 | A5 | numberFormat | null | "0" | bug | TEC-3480 |
| DEC-02 | Sheet1 | A1 | value | "1" | 1 | bug | TEC-3480 |
| DEC-02 | Sheet1 | A1 | numberFormat | null | "0.0" | bug | TEC-3480 |
| DEC-02 | Sheet1 | B1 | value | "1" | 1 | bug | TEC-3480 |
| DEC-02 | Sheet1 | B1 | numberFormat | null | "0" | bug | TEC-3480 |
| DEC-02 | Sheet1 | A2 | value | "1.25" | 1.25 | bug | TEC-3480 |
| DEC-02 | Sheet1 | A2 | numberFormat | null | "0.0" | bug | TEC-3480 |
| DEC-02 | Sheet1 | B2 | value | "1.25" | 1.25 | bug | TEC-3480 |
| DEC-02 | Sheet1 | B2 | numberFormat | null | "0" | bug | TEC-3480 |
| DEC-02 | Sheet1 | A3 | value | "1.125" | 1.125 | bug | TEC-3480 |
| DEC-02 | Sheet1 | A3 | numberFormat | null | "0.0" | bug | TEC-3480 |
| DEC-02 | Sheet1 | B3 | value | "1.125" | 1.125 | bug | TEC-3480 |
| DEC-02 | Sheet1 | B3 | numberFormat | null | "0" | bug | TEC-3480 |
| DEC-03 | Sheet1 | A1 | text | "123.36" | "123.37" | bug | TEC-3480 |
| DEC-03 | Sheet1 | A1 | value | "123.365" | 123.365 | bug | TEC-3480 |
| DEC-03 | Sheet1 | A1 | numberFormat | null | "0.00" | bug | TEC-3480 |
| DEC-03 | Sheet1 | A2 | value | "123.365" | 123.365 | bug | TEC-3480 |
| DEC-03 | Sheet1 | A2 | numberFormat | null | "0.0" | bug | TEC-3480 |
| DEC-03 | Sheet1 | A3 | value | "0.5" | 0.5 | bug | TEC-3480 |
| DEC-03 | Sheet1 | A3 | numberFormat | null | "0" | bug | TEC-3480 |
| DEC-03 | Sheet1 | A4 | value | "1.5" | 1.5 | bug | TEC-3480 |
| DEC-03 | Sheet1 | A4 | numberFormat | null | "0" | bug | TEC-3480 |
| DEC-03 | Sheet1 | A5 | value | "2.5" | 2.5 | bug | TEC-3480 |
| DEC-03 | Sheet1 | A5 | numberFormat | null | "0" | bug | TEC-3480 |
| DEC-03 | Sheet1 | A6 | text | "-1" | "-2" | bug | TEC-3480 |
| DEC-03 | Sheet1 | A6 | value | "-1.5" | -1.5 | bug | TEC-3480 |
| DEC-03 | Sheet1 | A6 | numberFormat | null | "0" | bug | TEC-3480 |
| DEC-04 | Sheet1 | A1 | value | "123.456" | 123.456 | bug | TEC-3480 |
| DEC-04 | Sheet1 | A1 | numberFormat | null | "0.00" | bug | TEC-3480 |
| DEC-04 | Sheet1 | A2 | value | "1.5" | 1.5 | bug | TEC-3480 |
| DEC-04 | Sheet1 | A2 | numberFormat | null | "0.00" | bug | TEC-3480 |
| DEC-04 | Sheet1 | A3 | value | "123.456" | 123.456 | bug | TEC-3480 |
| DEC-04 | Sheet1 | A3 | numberFormat | null | "0.00" | bug | TEC-3480 |
| DEC-04 | Sheet1 | A4 | value | "1.5" | 1.5 | bug | TEC-3480 |
| DEC-04 | Sheet1 | A4 | numberFormat | null | "0.000" | bug | TEC-3480 |
| DEC-05 | Sheet1 | A1 | value | "1.25" | 1.25 | bug | TEC-3480 |
| DEC-05 | Sheet1 | A1 | numberFormat | null | "0.000" | bug | TEC-3480 |
| DEC-05 | Sheet1 | A2 | value | "2.5" | 2.5 | bug | TEC-3480 |
| DEC-05 | Sheet1 | A2 | numberFormat | null | "0.00" | bug | TEC-3480 |
| DEC-05 | Sheet1 | A3 | text | "3.75" | "3.750" | bug | TEC-3480 |
| DEC-05 | Sheet1 | A3 | numberFormat | null | "0.000" | bug | TEC-3480 |
| DEC-05 | Sheet1 | A5 | text | "0.333333333" | "0.3333333333" | bug | TEC-3480 |
| DEC-05 | Sheet1 | A7 | text | "1.52416E+12" | "1524157877488" | bug | TEC-3480 |
| DEC-05 | Sheet1 | A8 | numberFormat | null | "0.00" | bug | TEC-3480 |
| DEC-05 | Sheet1 | A9 | text | "0.66666667" | "0.666666667" | bug | TEC-3480 |
| DEC-05 | Sheet1 | A9 | numberFormat | null | "0.000000000" | bug | TEC-3480 |
| DEC-06 | Sheet1 | A1 | numberFormat | null | "0.0" | bug | TEC-3480 |
| DEC-06 | Sheet1 | B1 | value | "1.5" | 1.5 | bug | TEC-3480 |
| DEC-06 | Sheet1 | B1 | numberFormat | null | "0.00" | bug | TEC-3480 |
| DEC-06 | Sheet1 | C1 | value | "1" | 1 | bug | TEC-3480 |
| DEC-06 | Sheet1 | C1 | numberFormat | null | "0.0" | bug | TEC-3480 |
| DEC-06 | Sheet1 | A2 | text | "7" | "7.0" | bug | TEC-3480 |
| DEC-06 | Sheet1 | A2 | value | "7" | 7 | bug | TEC-3480 |
| DEC-06 | Sheet1 | A2 | numberFormat | null | "0.0" | bug | TEC-3480 |
| DEC-06 | Sheet1 | B2 | value | "1.5" | 1.5 | bug | TEC-3480 |
| DEC-06 | Sheet1 | B2 | numberFormat | null | "0.00" | bug | TEC-3480 |
| DEC-06 | Sheet1 | C2 | value | "2" | 2 | bug | TEC-3480 |
| DEC-06 | Sheet1 | C2 | numberFormat | null | "0.0" | bug | TEC-3480 |
| DEC-06 | Sheet1 | B3 | value | "1.5" | 1.5 | bug | TEC-3480 |
| DEC-06 | Sheet1 | B3 | numberFormat | null | "0.00" | bug | TEC-3480 |
| DEC-06 | Sheet1 | C3 | text | "3" | "3.0" | bug | TEC-3480 |
| DEC-06 | Sheet1 | C3 | numberFormat | null | "0.0" | bug | TEC-3480 |
| DEC-06 | Sheet1 | C4 | text | "4" | "4.0" | bug | TEC-3480 |
| DEC-06 | Sheet1 | C4 | numberFormat | null | "0.0" | bug | TEC-3480 |
| DEC-02 | Sheet1 | A2 | text | "1.250" | "1.3" | bug | TEC-3480 |
| DEC-02 | Sheet1 | B2 | text | "1.3" | "1" | bug | TEC-3480 |
| DEC-02 | Sheet1 | A3 | text | "1.1250" | "1.1" | bug | TEC-3480 |
| DEC-02 | Sheet1 | B3 | text | "1.13" | "1" | bug | TEC-3480 |
| CUR-01 | Sheet1 | A2 | value | "£5" | 5 | bug | TEC-3480 |
| CUR-01 | Sheet1 | A2 | align | "left" | "right" | bug | TEC-3480 |
| CUR-01 | Sheet1 | A2 | numberFormat | null | "\"£\"#,##0" | bug | TEC-3480 |
| CUR-01 | Sheet1 | A5 | text | "$1,235" | "$1,234.5" | bug | TEC-3480 |
| CUR-03 | Sheet1 | A1 | value | "£5" | 5 | bug | TEC-3480 |
| CUR-03 | Sheet1 | A1 | align | "left" | "right" | bug | TEC-3480 |
| CUR-03 | Sheet1 | A1 | numberFormat | null | "\"£\"#,##0" | bug | TEC-3480 |
| CUR-03 | Sheet1 | C1 | text | "#ERROR" | "£6" | bug | TEC-3480 |
| CUR-03 | Sheet1 | C1 | value | "#ERROR" | 6 | bug | TEC-3480 |
| CUR-03 | Sheet1 | C1 | align | "left" | "right" | bug | TEC-3480 |
| CUR-03 | Sheet1 | C1 | numberFormat | null | "\"£\"#,##0" | bug | TEC-3480 |
| CUR-03 | Sheet1 | C2 | text | "#ERROR" | "£10" | bug | TEC-3480 |
| CUR-03 | Sheet1 | C2 | value | "#ERROR" | 10 | bug | TEC-3480 |
| CUR-03 | Sheet1 | C2 | align | "left" | "right" | bug | TEC-3480 |
| CUR-03 | Sheet1 | C2 | numberFormat | null | "\"£\"#,##0" | bug | TEC-3480 |
| CUR-03 | Sheet1 | E2 | text | "€3" | "€2.50" | bug | TEC-3480 |
| CUR-03 | Sheet1 | E2 | numberFormat | "\"€\"#,##0" | "\"€\"#,##0.00" | bug | TEC-3480 |
| CUR-03 | Sheet1 | A3 | value | "£2.50" | 2.5 | bug | TEC-3480 |
| CUR-03 | Sheet1 | A3 | align | "left" | "right" | bug | TEC-3480 |
| CUR-03 | Sheet1 | A3 | numberFormat | "@" | "\"£\"#,##0.00" | bug | TEC-3480 |
| CUR-03 | Sheet1 | C3 | text | "#ERROR" | "£8" | bug | TEC-3480 |
| CUR-03 | Sheet1 | C3 | value | "#ERROR" | 7.5 | bug | TEC-3480 |
| CUR-03 | Sheet1 | C3 | align | "left" | "right" | bug | TEC-3480 |
| CUR-03 | Sheet1 | C3 | numberFormat | null | "\"£\"#,##0" | bug | TEC-3480 |
| CUR-03 | Sheet1 | C4 | text | "#ERROR" | "#VALUE!" | bug | TEC-3480 |
| CUR-03 | Sheet1 | C4 | value | "#ERROR" | "#VALUE!" | bug | TEC-3480 |
| CUR-03 | Sheet1 | C4 | align | "left" | "center" | bug | TEC-3480 |
| CUR-03 | Sheet1 | F4 | text | "€2" | "2" | bug | TEC-3480 |
| CUR-03 | Sheet1 | F4 | numberFormat | "\"€\"#,##0" | null | bug | TEC-3480 |
| CUR-03 | Sheet1 | C5 | text | "$10" | "£8" | bug | TEC-3480 |
| CUR-03 | Sheet1 | C5 | value | 10 | 7.5 | bug | TEC-3480 |
| CUR-03 | Sheet1 | C5 | numberFormat | "\"$\"#,##0" | "\"£\"#,##0" | bug | TEC-3480 |
| CUR-03 | Sheet1 | C7 | text | "VALUE" | "2" | bug | TEC-3480 |
| CUR-03 | Sheet1 | C7 | value | "VALUE" | 2 | bug | TEC-3480 |
| CUR-03 | Sheet1 | C7 | align | "left" | "right" | bug | TEC-3480 |
| CUR-04 | Sheet1 | A1 | value | "£5" | 5 | bug | TEC-3480 |
| CUR-04 | Sheet1 | A1 | align | "left" | "right" | bug | TEC-3480 |
| CUR-04 | Sheet1 | A1 | numberFormat | null | "\"£\"#,##0" | bug | TEC-3480 |
| CUR-04 | Sheet1 | C1 | value | "£1" | 1 | bug | TEC-3480 |
| CUR-04 | Sheet1 | C1 | align | "left" | "right" | bug | TEC-3480 |
| CUR-04 | Sheet1 | C1 | numberFormat | null | "\"£\"#,##0" | bug | TEC-3480 |
| CUR-04 | Sheet1 | E1 | text | "#ERROR" | "£14" | bug | TEC-3480 |
| CUR-04 | Sheet1 | E1 | value | "#ERROR" | 14 | bug | TEC-3480 |
| CUR-04 | Sheet1 | E1 | align | "left" | "right" | bug | TEC-3480 |
| CUR-04 | Sheet1 | E1 | numberFormat | null | "\"£\"#,##0" | bug | TEC-3480 |
| CUR-04 | Sheet1 | A2 | value | "£5" | 5 | bug | TEC-3480 |
| CUR-04 | Sheet1 | A2 | align | "left" | "right" | bug | TEC-3480 |
| CUR-04 | Sheet1 | A2 | numberFormat | null | "\"£\"#,##0" | bug | TEC-3480 |
| CUR-04 | Sheet1 | C2 | value | "£2" | 2 | bug | TEC-3480 |
| CUR-04 | Sheet1 | C2 | align | "left" | "right" | bug | TEC-3480 |
| CUR-04 | Sheet1 | C2 | numberFormat | null | "\"£\"#,##0" | bug | TEC-3480 |
| CUR-04 | Sheet1 | A3 | value | "£5" | 5 | bug | TEC-3480 |
| CUR-04 | Sheet1 | A3 | align | "left" | "right" | bug | TEC-3480 |
| CUR-04 | Sheet1 | A3 | numberFormat | null | "\"£\"#,##0" | bug | TEC-3480 |
| CUR-04 | Sheet1 | C3 | value | "£3" | 3 | bug | TEC-3480 |
| CUR-04 | Sheet1 | C3 | align | "left" | "right" | bug | TEC-3480 |
| CUR-04 | Sheet1 | C3 | numberFormat | null | "\"£\"#,##0" | bug | TEC-3480 |
| CUR-04 | Sheet1 | C4 | value | "£4" | 4 | bug | TEC-3480 |
| CUR-04 | Sheet1 | C4 | align | "left" | "right" | bug | TEC-3480 |
| CUR-04 | Sheet1 | C4 | numberFormat | null | "\"£\"#,##0" | bug | TEC-3480 |
| CUR-04 | Sheet1 | D6 | value | "£7" | 7 | bug | TEC-3480 |
| CUR-04 | Sheet1 | D6 | align | "left" | "right" | bug | TEC-3480 |
| CUR-04 | Sheet1 | D6 | numberFormat | null | "\"£\"#,##0" | bug | TEC-3480 |
| CUR-01 | Sheet1 | A1 | value | 5 | "$5" | intended | dSheet has no sheet locale and reads a typed $ as currency; Google en_GB keeps it as text (decided 2026-12-16) |
| CUR-01 | Sheet1 | A1 | align | "right" | "left" | intended | dSheet has no sheet locale and reads a typed $ as currency; Google en_GB keeps it as text (decided 2026-12-16) |
| CUR-01 | Sheet1 | A1 | numberFormat | "\"$\"#,##0" | null | intended | dSheet has no sheet locale and reads a typed $ as currency; Google en_GB keeps it as text (decided 2026-12-16) |
| CUR-01 | Sheet1 | A5 | value | 1234.5 | "$1,234.5" | intended | dSheet has no sheet locale and reads a typed $ as currency; Google en_GB keeps it as text (decided 2026-12-16) |
| CUR-01 | Sheet1 | A5 | align | "right" | "left" | intended | dSheet has no sheet locale and reads a typed $ as currency; Google en_GB keeps it as text (decided 2026-12-16) |
| CUR-01 | Sheet1 | A5 | numberFormat | "\"$\"#,##0" | null | intended | dSheet has no sheet locale and reads a typed $ as currency; Google en_GB keeps it as text (decided 2026-12-16) |
| CUR-03 | Sheet1 | A2 | value | 10 | "$10" | intended | dSheet has no sheet locale and reads a typed $ as currency; Google en_GB keeps it as text (decided 2026-12-16) |
| CUR-03 | Sheet1 | A2 | align | "right" | "left" | intended | dSheet has no sheet locale and reads a typed $ as currency; Google en_GB keeps it as text (decided 2026-12-16) |
| CUR-03 | Sheet1 | A2 | numberFormat | "\"$\"#,##0" | null | intended | dSheet has no sheet locale and reads a typed $ as currency; Google en_GB keeps it as text (decided 2026-12-16) |
| CUR-03 | Sheet1 | C6 | text | "$11" | "#VALUE!" | intended | dSheet has no sheet locale and reads a typed $ as currency; Google en_GB keeps it as text (decided 2026-12-16) |
| CUR-03 | Sheet1 | C6 | value | 11 | "#VALUE!" | intended | dSheet has no sheet locale and reads a typed $ as currency; Google en_GB keeps it as text (decided 2026-12-16) |
| CUR-03 | Sheet1 | C6 | align | "right" | "center" | intended | dSheet has no sheet locale and reads a typed $ as currency; Google en_GB keeps it as text (decided 2026-12-16) |
| CUR-03 | Sheet1 | C6 | numberFormat | "\"$\"#,##0" | null | intended | dSheet has no sheet locale and reads a typed $ as currency; Google en_GB keeps it as text (decided 2026-12-16) |
| CUR-02 | Sheet1 | A1 | text | "$5.00" | "£5.00" | intended | dSheet has no sheet locale, so Currency defaults to $; Google en_GB uses £ (decided 2026-12-16) |
| CUR-02 | Sheet1 | A1 | numberFormat | "\"$\"#,##0.00" | "[$£-809]#,##0.00" | intended | dSheet has no sheet locale, so Currency defaults to $; Google en_GB uses £ (decided 2026-12-16) |
| CUR-02 | Sheet1 | A2 | text | "$5.00" | "£5.00" | intended | dSheet has no sheet locale, so Currency defaults to $; Google en_GB uses £ (decided 2026-12-16) |
| CUR-02 | Sheet1 | A2 | numberFormat | "\"$\"#,##0.00" | "[$£-809]#,##0.00" | intended | dSheet has no sheet locale, so Currency defaults to $; Google en_GB uses £ (decided 2026-12-16) |
| CUR-02 | Sheet1 | A3 | text | "$7.00" | "£7.00" | intended | dSheet has no sheet locale, so Currency defaults to $; Google en_GB uses £ (decided 2026-12-16) |
| CUR-02 | Sheet1 | A3 | numberFormat | "\"$\"#,##0.00" | "[$£-809]#,##0.00" | intended | dSheet has no sheet locale, so Currency defaults to $; Google en_GB uses £ (decided 2026-12-16) |
| CUR-02 | Sheet1 | A4 | text | "$5.00" | "£5.00" | intended | dSheet has no sheet locale, so Currency defaults to $; Google en_GB uses £ (decided 2026-12-16) |
| CUR-02 | Sheet1 | A4 | numberFormat | "\"$\"#,##0.00" | "[$£-809]#,##0.00" | intended | dSheet has no sheet locale, so Currency defaults to $; Google en_GB uses £ (decided 2026-12-16) |
| CUR-04 | Sheet1 | B1 | text | "$1.50" | "£1.50" | intended | dSheet has no sheet locale, so Currency defaults to $; Google en_GB uses £ (decided 2026-12-16) |
| CUR-04 | Sheet1 | B1 | numberFormat | "\"$\"#,##0.00" | "[$£-809]#,##0.00" | intended | dSheet has no sheet locale, so Currency defaults to $; Google en_GB uses £ (decided 2026-12-16) |
| CUR-04 | Sheet1 | B2 | text | "$1.50" | "£1.50" | intended | dSheet has no sheet locale, so Currency defaults to $; Google en_GB uses £ (decided 2026-12-16) |
| CUR-04 | Sheet1 | B2 | numberFormat | "\"$\"#,##0.00" | "[$£-809]#,##0.00" | intended | dSheet has no sheet locale, so Currency defaults to $; Google en_GB uses £ (decided 2026-12-16) |
| CUR-04 | Sheet1 | B3 | text | "$1.50" | "£1.50" | intended | dSheet has no sheet locale, so Currency defaults to $; Google en_GB uses £ (decided 2026-12-16) |
| CUR-04 | Sheet1 | B3 | numberFormat | "\"$\"#,##0.00" | "[$£-809]#,##0.00" | intended | dSheet has no sheet locale, so Currency defaults to $; Google en_GB uses £ (decided 2026-12-16) |
