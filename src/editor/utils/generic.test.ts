import { describe, expect, it } from 'vitest';
import { isHexValue } from './generic';

// Run 040 row 11: `'007` got the Plain text format because "007" read as a
// hex address (0 then hex digits). A string of digits only is a number, as in
// Google Sheets, never a hex address.
describe('isHexValue', () => {
  it.each(['0x1F', '0xabcdef', '0abc123', '0a'])('%s is hex', (v) => {
    expect(isHexValue(v)).toBe(true);
  });

  it.each(['007', '05', '00', '0123456789', '0', '12', 'apple', '', '1.5'])(
    '%s is not hex',
    (v) => {
      expect(isHexValue(v)).toBe(false);
    },
  );
});
