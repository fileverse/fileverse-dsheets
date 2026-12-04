import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { WORKBOOK_ARRAYS, WORKBOOK_MAPS, TAB_ARRAYS, TAB_MAPS } from './layout';
import { createSheetStore } from './store';
import { makePeers, ROOT } from './testing';

const sourceFiles = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.ts$/.test(entry.name) && !/\.test\.ts$/.test(entry.name)
      ? [path]
      : [];
  });

describe('sheet store layout', () => {
  it('every top-level type is workbook-level or belongs to exactly one tab', () => {
    const [a] = makePeers(1);
    a.store.apply([
      {
        op: 'addTab',
        tab: 'U',
        name: 'U',
        after: 'T',
        rows: ['x'],
        cols: ['y'],
      },
      {
        op: 'setCells',
        tab: 'U',
        cells: [{ row: 'x', col: 'y', content: { v: 1 } }],
      },
      {
        op: 'setWorkbookEntry',
        type: 'names',
        id: 'n1',
        value: { name: 'N', ref: null },
      },
    ]);
    const workbook = new Set<string>([...WORKBOOK_MAPS, ...WORKBOOK_ARRAYS]);
    const perTab = new Set<string>([...TAB_MAPS, ...TAB_ARRAYS]);
    for (const name of a.doc.share.keys()) {
      const tab = /^t\/([^/]+)\/([^/]+)$/.exec(name);
      if (tab) {
        expect(['T', 'U']).toContain(tab[1]);
        expect(perTab.has(tab[2])).toBe(true);
      } else {
        expect(name.startsWith(`${ROOT}/`)).toBe(true);
        expect(workbook.has(name.slice(ROOT.length + 1))).toBe(true);
      }
    }
  });

  it('opens a sheet written with the old per-tab names', () => {
    const doc = new Y.Doc();
    doc.getMap(`${ROOT}/meta`).set('format', 2);
    doc.getArray(`${ROOT}/tabOrder`).push(['T']);
    doc.getArray(`${ROOT}/t/T/rows`).push(['r0']);
    expect(() =>
      createSheetStore(doc, ROOT, { getFingerprint: () => '' }),
    ).not.toThrow();
  });

  it('store source imports only yjs and its own files', () => {
    for (const file of sourceFiles(__dirname)) {
      const text = readFileSync(file, 'utf8');
      for (const match of text.matchAll(
        /(?:import|export)[^'"]*from\s+['"]([^'"]+)['"]/g,
      )) {
        const spec = match[1];
        expect(
          spec === 'yjs' || spec.startsWith('./') || spec.startsWith('../'),
          `${file}: ${spec}`,
        ).toBe(true);
        if (spec.startsWith('../')) {
          expect(
            join(file, '..', spec).startsWith(__dirname),
            `${file}: ${spec}`,
          ).toBe(true);
        }
      }
    }
  });
});
