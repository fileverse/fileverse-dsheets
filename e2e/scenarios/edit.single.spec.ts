import { test, expect } from '@playwright/test';
import { runLeg } from './legs';
import { EDIT_05 } from './edit';

test.describe('EDIT-05', () => {
  for (const leg of EDIT_05.legs as ('prop-off' | 'store-on')[]) {
    test(leg, async ({ browser }) => {
      test.setTimeout(180_000);
      const record = await runLeg(browser, EDIT_05, leg);
      expect(
        ['PASS', 'EXPECTED', 'KNOWN'],
        `${record.verdict}\n${[...record.unmet, ...record.diffs].join('\n')}`,
      ).toContain(record.verdict);
    });
  }
});
