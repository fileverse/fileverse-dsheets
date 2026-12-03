import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { resolveTargets, targetDirName } from './resolve';
import { PORTS, TARGETS_DIR, type BuiltTarget } from '../targets';

const repo = path.resolve(__dirname, '..', '..');
const run = (cmd: string, cwd: string) =>
  execSync(cmd, { cwd, stdio: 'inherit' });
const env = path.join(repo, 'demo', '.env');

fs.mkdirSync(TARGETS_DIR, { recursive: true });
const built: BuiltTarget[] = [];
for (const t of resolveTargets(repo)) {
  const dir = path.join(TARGETS_DIR, targetDirName(t.name, t.sha, t.dirty));
  const stamp = path.join(dir, 'demo', 'dist', 'e2e-build.json');
  const stampRef = fs.existsSync(stamp)
    ? JSON.parse(fs.readFileSync(stamp, 'utf8')).ref
    : undefined;
  const envChanged =
    fs.existsSync(stamp) &&
    fs.existsSync(env) &&
    fs.statSync(env).mtimeMs > fs.statSync(stamp).mtimeMs;
  if (t.dirty || stampRef !== t.ref || envChanged) {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    run(`git archive ${t.ref} | tar -x -C "${dir}"`, repo);
    run('npm ci --ignore-scripts --no-audit --no-fund', dir);
    run('npm ci --ignore-scripts --no-audit --no-fund', path.join(dir, 'demo'));
    if (fs.existsSync(env)) fs.symlinkSync(env, path.join(dir, 'demo', '.env'));
    else console.warn('demo/.env missing: collaboration rows will be BLOCKED');
    run('npx vite build', path.join(dir, 'demo'));
    fs.writeFileSync(
      stamp,
      JSON.stringify({
        name: t.name,
        sha: t.sha,
        dirty: t.dirty,
        ref: t.ref,
        builtAt: new Date().toISOString(),
      }),
    );
  }
  built.push({
    name: t.name,
    sha: t.sha,
    dirty: t.dirty,
    ref: t.ref,
    dir,
    port: PORTS[t.name],
  });
}
fs.writeFileSync(
  path.join(TARGETS_DIR, 'manifest.json'),
  JSON.stringify(built, null, 2),
);
console.log(
  built
    .map((b) => `${b.name} ${b.sha}${b.dirty ? ' (dirty)' : ''} -> ${b.port}`)
    .join('\n'),
);
