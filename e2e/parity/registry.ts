import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { CellField } from '../read/diff';

export type Scalar = string | number | boolean | null;
export type RowClass = 'bug' | 'intended' | 'google-only';

export type RegistryRow = {
  case: string;
  tab: string;
  cell: string;
  field: CellField | 'edit'; // edit: the editor text of an `edit` step
  dsheet: Scalar;
  google: Scalar;
  class: RowClass;
  ref: string;
};

const FIELDS: readonly string[] = [
  'text',
  'formula',
  'value',
  'style',
  'align',
  'numberFormat',
  'clipboard',
  'edit',
];
const CLASSES: readonly string[] = ['bug', 'intended', 'google-only'];
const HEADER = [
  'case',
  'tab',
  'cell',
  'field',
  'dsheet',
  'google',
  'class',
  'ref',
];

const splitRow = (line: string): string[] =>
  line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split(/(?<!\\)\|/)
    .map((c) => c.replace(/\\\|/g, '|').trim());

const isSeparator = (cells: string[]) => cells.every((c) => /^:?-+:?$/.test(c));

function scalar(text: string, column: string, line: number): Scalar {
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    throw new Error(
      `PARITY.md line ${line}: ${column} must be a JSON value (e.g. "5", 5, null, true), got ${text}`,
    );
  }
  if (v === null || ['string', 'number', 'boolean'].includes(typeof v))
    return v as Scalar;
  throw new Error(
    `PARITY.md line ${line}: ${column} must be a string, number, boolean or null, got ${text}`,
  );
}

export function parseRegistry(markdown: string): RegistryRow[] {
  const rows: RegistryRow[] = [];
  let inTable = false;
  markdown.split('\n').forEach((raw, i) => {
    const line = i + 1;
    if (!raw.trim().startsWith('|')) {
      inTable = false;
      return;
    }
    const cells = splitRow(raw);
    if (
      cells.map((c) => c.toLowerCase()).join() ===
      'case,tab,cell,field,dsheet,google,class,ref'
    ) {
      inTable = true;
      return;
    }
    if (!inTable || isSeparator(cells)) return;
    if (cells.length !== HEADER.length)
      throw new Error(
        `PARITY.md line ${line}: expected ${HEADER.length} columns, found ${cells.length}`,
      );
    const [c, tab, cell, field, dsheet, google, cls, ref] = cells;
    if (!FIELDS.includes(field))
      throw new Error(`PARITY.md line ${line}: unknown field ${field}`);
    if (!CLASSES.includes(cls))
      throw new Error(
        `PARITY.md line ${line}: unknown class ${cls} (bug, intended or google-only)`,
      );
    if (!ref)
      throw new Error(`PARITY.md line ${line}: the ref column is empty`);
    rows.push({
      case: c,
      tab,
      cell,
      field: field as RegistryRow['field'],
      dsheet: scalar(dsheet, 'dSheet', line),
      google: scalar(google, 'Google', line),
      class: cls as RowClass,
      ref,
    });
  });
  return rows;
}

export const REGISTRY_FILE = path.resolve(__dirname, '..', 'PARITY.md');

export const loadRegistry = (file: string = REGISTRY_FILE): RegistryRow[] =>
  parseRegistry(readFileSync(file, 'utf8'));
