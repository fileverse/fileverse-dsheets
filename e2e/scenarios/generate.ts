import { test, expect } from '@playwright/test';
import { runLeg } from './legs';
import { runTwoWindowLeg } from './two-windows';
import { collabEnvLinked } from '../collab/session';
import type { Scenario } from './model';

export const GOOD_VERDICTS = ['PASS', 'EXPECTED', 'KNOWN'];

export const singleLegsOf = (s: Scenario) =>
  s.legs.filter((l): l is 'prop-off' | 'store-on' => l !== 'two-windows');

export function singleLegTests(scenarios: Scenario[]) {
  for (const s of scenarios)
    test.describe(s.id, () => {
      for (const leg of singleLegsOf(s))
        test(leg, async ({ browser }) => {
          test.setTimeout(s.timeoutMs ?? 240_000);
          const record = await runLeg(browser, s, leg);
          test.skip(record.verdict === 'BLOCKED', `BLOCKED: ${record.blocked}`);
          expect(
            GOOD_VERDICTS,
            `${record.verdict}\n${[...record.unmet, ...record.diffs].join('\n')}`,
          ).toContain(record.verdict);
        });
    });
}

export function twoWindowTests(scenarios: Scenario[]) {
  for (const s of scenarios.filter(
    (x) => x.twoWindows && x.legs.includes('two-windows'),
  ))
    test.describe(s.id, () => {
      test('two-windows', async ({ browser }) => {
        test.skip(!collabEnvLinked(), 'BLOCKED: demo/.env missing');
        test.setTimeout(s.timeoutMs ?? 300_000);
        const record = await runTwoWindowLeg(browser, s);
        test.skip(record.verdict === 'BLOCKED', `BLOCKED: ${record.blocked}`);
        expect(
          GOOD_VERDICTS,
          `${record.verdict}\n${[...record.unmet, ...record.diffs].join('\n')}`,
        ).toContain(record.verdict);
      });
    });
}
