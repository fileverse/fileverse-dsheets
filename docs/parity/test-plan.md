# dSheet ↔ Google Sheets parity: test plan (topics only)

Topic names only. Details, pools and fixtures are in [test-cases.md](test-cases.md). Rules and scoring are in [gsheets-parity.md](gsheets-parity.md). Status: 0 test cases written.

Data types used across the grid: number, date, time, date-time, duration, currency, percentage, string, boolean, error, empty, hyperlink.

## 1. Base grid (operation × data type × scope)

1. Enter and edit: type samples, retype over another type, pre-formatted cell
2. Format: cell, row, column, range
3. Conditional format: column, range
4. Formula on each type: cell reference, range reference
5. Sort: column, range
6. Filter: column, range
7. Data validation: cell, column, range
8. Copy and paste: cell, row, column, range
9. Autofill: down, right
10. Find and replace: find in column, replace in range
11. Insert and delete: reference shifting, multiple rows, cross-sheet, named ranges, rules, merges, frozen and filter, whole sheet
12. Import and export: xlsx round trip, csv round trip

## 2. Variants

### Typing and type detection
- Leading zeros, apostrophe text, thousands separators, Indian grouping
- Leading and trailing dot, plus sign, parenthesis negatives
- Large and small exponents, over 15 digits, float precision
- Surrounding spaces, currency space and suffix, rupee, negative euro (de_DE), spaced percent
- Slash dates, dash dates, three-part dates, month-day, day-month-year, impossible dates, non-leap day
- Invalid time, short time, mixed fractions
- TRUE and yes words, lone equals, plus and minus formulas, broken formulas
- Error literals, N/A text, multiline, email, URL, very long text

### Number formats
- Automatic, plain text, number, percent, scientific, accounting, financial
- Currency, currency rounded, date, time, date-time, duration
- Custom: negative red, leading zeros, hash decimals, fraction, day-month, elapsed hours, text prefix, four sections
- Custom: scientific, parentheses negatives, conditional sections, colour sections, text section, `@`, thousands scaling, millions suffix, ISO date, locale tag, pad and repeat, invalid pattern
- Increase and decrease decimals, zero decimals, General reset

### Cell style
- Bold, italic, underline, strikethrough
- Font family and size, text colour, fill colour
- Clear formatting, borders (each type), border style and colour
- Horizontal and vertical alignment, wrap modes, rotation
- Rich text partial styling
- Paint format (once, larger range)
- Merge all, horizontally, vertically, unmerge, merge cells that hold data

### Conditional format rules
- Empty, not empty
- Text: contains, does not contain, starts, ends, exactly
- Date: is, before, after
- Number: greater, greater or equal, less, less or equal, equal, not equal, between, not between
- Custom formula: relative, absolute
- Color scale: 2 points, 3 points
- Overlapping rules and priority, reorder, edit, delete
- Rule on merged cells, after row insert, carried by copy and paste
- Duplicate values, top 10

### Validation rules
- Dropdown: from list, from range, multiple selection
- Checkbox: default, custom values
- Text: contains, does not contain, exactly, valid email, valid URL
- Date: valid, equal, before, on or before, after, on or after, between, not between
- Number: greater, greater or equal, less, less or equal, equal, not equal, between, not between
- Custom formula
- Warning versus reject, custom help text
- Paste over rule, autofill over rule, remove rule, dropdown source edited

### Sort
- Mixed types ascending and descending
- Two and three sort keys
- With and without header, sort sheet by column
- Ties keep order, case differences, numbers stored as text
- Formulas with relative refs, formulas referencing outside the range
- Merged cells, hidden rows, filter on
- Formats and notes move with rows

### Filter
- By value: clear all and pick one, search list, blanks
- By condition: empty, text contains, number greater than, date before, custom formula
- By fill colour, by text colour
- Two columns, remove filter
- Add row under filter, edit cell so it no longer matches
- Copy filtered range, fill down in filtered range, delete visible rows
- SUM and SUBTOTAL over filtered rows
- Saved filter views: create, switch
- Sort from the filter menu

### Copy, cut, paste
- Paste all, values only, format only, formula only
- Paste validation only, conditional format only, column widths only
- Paste transposed, all except borders
- Cut and paste, cut onto overlapping range, copy onto overlapping range
- Single cell onto a range, non-multiple range size, past the sheet edge
- Into another sheet, multiple selection
- External sources: tab-separated text, CSV text, multi-line quoted text, HTML table, Excel, Google Sheets, image
- Split pasted text to columns

### Autofill
- Numeric: single number, step, step down, decimal step, growth
- Text and calendar: weekday short and full, month short and full, quarter, text with number, ordinal
- Dates and times: month-end, weekly dates, times
- Text repeat, mixed number and text
- Formulas: relative, absolute, mixed
- Merged cell, formatted cell
- Direction: up, left
- Double-click handle, Ctrl/Cmd+D, Ctrl/Cmd+R, drag back to clear

### Find and replace
- Match case, match entire cell
- Regular expression, regex capture group replacement
- Search within formulas, search shown values
- This sheet, all sheets, specific range
- Replace one then next, replace all
- No match, special characters, replace with empty

### Rows, columns and cells
- Insert N rows above and below, N columns left and right
- Insert cells shift down and right, delete cells shift up and left
- Delete non-adjacent rows
- Move row and column by drag
- Hide and unhide rows and columns
- Resize by drag, fit to data, exact size
- Freeze rows and columns, unfreeze
- Group rows and collapse, ungroup
- Add more rows at the bottom

### Undo and redo
- Typing, delete contents, formatting
- Paste, cut and paste, sort, filter, autofill
- Insert rows, delete columns, merge, replace all
- Conditional rule add, validation add
- Sheet add, sheet delete, sheet rename, column resize

### Import and export (file level)
- xlsx import and export
- ods import and export
- csv import: new sheet, replace current, quotes and commas, non-UTF-8
- tsv import
- json export
- 100,000-cell file
- Unsupported function in file
- Charts and pivots in file
- Frozen panes and hidden rows
- PDF export, print selection

## 3. Other features

### Sheets
- Add, rename (used in formula), duplicate, delete (referenced), reorder
- Hide and unhide, tab colour
- Names with spaces and quotes
- Cross-sheet cell reference, cross-sheet range reference

### Named ranges
- Define, use in formula, rename, change range, delete
- Insert rows inside, invalid names, jump from name box

### Notes and comments
- Add note, edit and delete note
- Add comment, reply, resolve
- Note moves with sort, note carried by copy

### Links and images
- Insert link on text, link to sheet or range, edit and remove link
- Two links in one cell
- Image in cell, image over cells, move and resize image

### Data tools
- Split text to columns, custom separator
- Remove duplicates: one column, many columns with header
- Trim whitespace, randomize range, alternating colours
- Convert range to table, table column types
- Slicer, column statistics
- Protect range, protect sheet

### Charts
- Create: line, column, bar, stacked column, area, pie, scatter, combo, histogram, scorecard
- Edit data range, titles, legend and axis options
- Updates on data change, move and resize, xlsx export of charts

### Pivot tables
- One row field sum, row and column fields
- Count, average, min, max, count unique
- Filter, sort, date grouping, calculated field, show as percent of total
- Source data changes, double-click value for detail

### Array behaviour
- Spill, spill blocked, spill unblocked
- Reference a spilled cell, array literal
- Ctrl+Shift+Enter, spill resize

### Formula engine behaviour
- Operator precedence and unary minus
- Compare text and number, join string and number
- Divide by zero, error chain, circular reference
- Long dependency chain, recalculation after edit, volatile functions
- Whole column, whole row, open range
- Absolute and mixed references
- Lower-case names, whitespace, locale separators, quote escaping
- Iterative calculation

### Locale and settings
- Type date by locale, decimal number by locale
- Currency format by locale, formula separators by locale
- Time zone and TODAY
- Gridlines, zoom, show formulas

### Scale
- Open 100,000 cells, paste 50,000 cells
- Sort 10,000 rows, recalculate 10,000 dependent formulas

## 4. Interaction (UI, browser-driven)

### Data entry
- Typing replaces, F2 edit, double-click edit
- Delete and Backspace
- Enter, Shift+Enter, Tab, Shift+Tab
- Escape cancels, arrow commits, click away commits
- F2 arrows move cursor, Tab run then Enter
- Ctrl/Cmd+Enter fill selection, line break
- Insert date and time shortcuts
- Undo while typing, column autocomplete
- Double-click fill, smart fill, smart cleanup
- Drag-move cells, checkbox toggle, dropdown pick, date picker

### Writing a formula
- Equals starts edit, function list, accept suggestion, arrows and Escape in list
- Argument help, next argument highlight
- Click, replace, add and drag references
- Ctrl/Cmd-click multi-range
- Arrow, Shift+arrow and Ctrl+Shift+arrow reference picking
- Column and row header references, cross-sheet pick
- F4 cycle, F4 on a range, reference colours, F2 point and edit toggle
- Auto-close parenthesis, result preview, syntax error, error hover
- Suggested formula, fill column offer, resize formula bar, multiline formula

### Changing a formula
- Open shows ranges, bar and cell sync, edit mid-text
- Drag range to move and to resize
- Replace one reference, Escape keeps old
- Insert row above, inside and below
- Delete referenced row, delete row in range
- Cut-paste follows, copy relative, copy absolute, drag-move follows
- Sheet rename, sheet delete, sort referenced, named range rename

### Selection and navigation
- Click cell, drag range, Shift+click, Ctrl/Cmd+click
- Click column header, click row header, drag across headers
- Select all, arrow keys, Ctrl/Cmd+arrow, Ctrl/Cmd+Shift+arrow
- Home, End, Ctrl/Cmd+Home, Ctrl/Cmd+End, Page Up and Page Down
- Ctrl+Space, Shift+Space, name box range, Tab through selection
- Next and previous sheet shortcuts
- Status bar: sum, average, min, max, count, mixed types

### Menus, mouse and shortcuts
- Right-click: cell, row header, column header, sheet tab
- Filter menu from header cell, paint format by toolbar
- Drag freeze line, double-click column edge, drag-resize several columns
- Hover link, hover note, scroll with frozen panes, drag selection past screen edge
- Menu search, keyboard shortcuts list
- Shortcuts:
  - Bold, italic, underline, strikethrough
  - Align, borders, insert link
  - Number, currency, percent, date, time and exponent formats
  - Clear formatting
  - Copy, cut, paste, paste values only
  - Undo and redo
  - Find, find and replace
  - Fill down and fill right
  - Insert and delete rows or columns
  - Hide and unhide, group and ungroup
  - Show all formulas
  - Insert note and comment
  - New sheet, print, save

## 5. Functions (515 names × 10 kinds)

Kinds: typical, boundary, wrong-type, blanks-errors, argument-count, array-input, reference-forms, result-format, nested, locale.

Categories: Date, Engineering, Filter, Financial, Google, Info, Logical, Lookup, Math, Operator, Statistical, Text, Database, Parser, Array, Web, AI.
