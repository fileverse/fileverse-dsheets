// @vitest-environment node
import fs from 'fs';
import path from 'path';
import postcss from 'postcss';
import { describe, expect, it } from 'vitest';

const css = fs.readFileSync(path.join(__dirname, 'index.css'), 'utf8');

function declaration(selector: string, prop: string): string | undefined {
  let value: string | undefined;
  postcss.parse(css).walkRules((rule) => {
    if (rule.selector !== selector) return;
    rule.walkDecls(prop, (decl) => {
      value = decl.value;
    });
  });
  return value;
}

describe('change color palette', () => {
  it('stays attached to the sheet tab menu item so moving to a swatch does not leave the menu', () => {
    // The palette is positioned inside the menu item's relative content box.
    // A fixed px offset larger than the item leaves a gap; crossing it fires
    // the item's mouseleave and unmounts the palette before a swatch is hit.
    expect(declaration('#fortune-change-color', 'position')).toBe('absolute');
    expect(declaration('#fortune-change-color', 'left')).toBe('100%');
  });
});
