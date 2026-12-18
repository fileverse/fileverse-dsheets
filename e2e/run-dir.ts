import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

export function runDir(): string | undefined {
  if (process.env.E2E_NO_SERVERS) return undefined;
  if (process.env.E2E_RUN_DIR) {
    fs.mkdirSync(path.join(process.env.E2E_RUN_DIR, 'verdicts'), {
      recursive: true,
    });
    return process.env.E2E_RUN_DIR;
  }
  const sha = execSync('git rev-parse --short HEAD', { cwd: __dirname })
    .toString()
    .trim();
  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
  const dir = path.resolve(__dirname, 'results', `${stamp}-${sha}`);
  fs.mkdirSync(path.join(dir, 'verdicts'), { recursive: true });
  process.env.E2E_RUN_DIR = dir;
  return dir;
}
