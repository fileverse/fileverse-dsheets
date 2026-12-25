import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { CDP_URL, chromeApp, DEBUG_PORT, PROFILE_DIR } from './session';

async function alreadyUp(): Promise<boolean> {
  try {
    return (await fetch(`${CDP_URL}/json/version`)).ok;
  } catch {
    return false;
  }
}

async function main() {
  if (await alreadyUp()) {
    console.log(`Chrome already listening on port ${DEBUG_PORT}.`);
    return;
  }
  mkdirSync(PROFILE_DIR, { recursive: true });
  const child = spawn(
    chromeApp(),
    [
      `--user-data-dir=${PROFILE_DIR}`,
      `--remote-debugging-port=${DEBUG_PORT}`,
      '--lang=en-US',
      'https://accounts.google.com/',
    ],
    { detached: true, stdio: 'ignore' },
  );
  child.unref();
  console.log(
    `Chrome started on port ${DEBUG_PORT}. Sign in by hand with the test account, then run "npm run gsheets:check".`,
  );
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : String(e));
  process.exit(1);
});
