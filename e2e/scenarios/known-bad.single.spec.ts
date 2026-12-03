import { test, expect } from '@playwright/test';
import { runLeg } from './legs';
import { EDIT_05 } from './edit';

test('the oracle reports "NaN ETH" on the known-bad commit', async ({
  browser,
}) => {
  test.setTimeout(180_000);
  const record = await runLeg(browser, EDIT_05, 'prop-off', 'known-bad');
  expect(record.verdict, 'oracle broken: known-bad did not regress').toBe(
    'REGRESSION',
  );
  expect(record.unmet).toEqual([
    'Sheet1!E3 text: want "small" / "small", got "small" / "NaN ETH"',
    'Sheet1!E4 text: want "Total: 4.5" / "Total: 4.5", got "Total: 4.5" / "NaN ETH"',
  ]);
});
