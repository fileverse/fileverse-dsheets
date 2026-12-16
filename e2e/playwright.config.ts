import path from 'node:path';
import { defineConfig } from '@playwright/test';
import { webServers } from './targets';
import { runDir } from './run-dir';

const dir = runDir();

export default defineConfig({
  testDir: '.',
  testIgnore: ['.targets/**', 'results/**', 'node_modules/**'],
  outputDir: 'results/.playwright',
  globalSetup: './global-setup.ts',
  retries: 1,
  reporter: [
    ['list'],
    [
      'json',
      {
        outputFile: dir
          ? path.join(dir, `playwright-${Date.now()}.json`)
          : 'results/.unit-run.json',
      },
    ],
    ['html', { outputFolder: 'results/.html', open: 'never' }],
  ],
  use: {
    viewport: { width: 1440, height: 900 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'unit', testMatch: /.*\.unit\.ts$/, retries: 0 },
    {
      name: 'single',
      testMatch: /scenarios\/.*\.single\.spec\.ts$/,
      use: { trace: 'off' },
    },
    { name: 'collab', testMatch: /scenarios\/.*\.collab\.spec\.ts$/ },
    { name: 'probe', testMatch: /probes\/.*\.probe\.spec\.ts$/, retries: 0 },
    {
      name: 'gsheets',
      testMatch: /gsheets\/.*\.gsheets\.spec\.ts$/,
      retries: 0,
    },
    {
      // One worker: the cases share the attached Chrome and the clipboard.
      name: 'parity',
      testMatch: /parity\/run\.spec\.ts$/,
      retries: 0,
      timeout: 180_000,
      fullyParallel: false,
      // Traces would hold Google sheet URLs; the cases keep their own evidence.
      use: {
        locale: 'en-GB',
        timezoneId: 'UTC',
        trace: 'off',
        screenshot: 'off',
        actionTimeout: 30_000,
      },
    },
  ],
  webServer: process.env.E2E_NO_SERVERS ? [] : webServers(),
});
