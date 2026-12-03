import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import * as Y from 'yjs';
import { describe, expect, it } from 'vitest';
import { filledV2, V1_ROOT } from '../../content/testing/fixtures';
import { useSheetFormat } from './use-sheet-format';

/** The format the hook gives on a first render. */
function firstRender(doc: Y.Doc | null): string {
  const Probe = () => createElement('i', null, useSheetFormat(doc, V1_ROOT));
  return renderToStaticMarkup(createElement(Probe));
}

describe('useSheetFormat', () => {
  it('already has the stored format on the first render', () => {
    const doc = new Y.Doc();
    Y.applyUpdate(doc, filledV2());
    expect(firstRender(doc)).toBe('<i>2</i>');
  });

  it('is 1 without a doc', () => {
    expect(firstRender(null)).toBe('<i>1</i>');
  });
});
