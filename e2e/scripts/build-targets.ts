import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { resolveTargets, targetDirName } from './resolve';
import {
  CONNECT_ON_OPEN,
  connectOnOpen,
  needsRebuild,
  reuseStamp,
  type Stamp,
} from './patches';
import { PORTS, TARGETS_DIR, type BuiltTarget } from '../targets';

const repo = path.resolve(__dirname, '..', '..');
const run = (cmd: string, cwd: string) =>
  execSync(cmd, { cwd, stdio: 'inherit' });
const env = path.join(repo, 'demo', '.env');
const envStat = fs.existsSync(env)
  ? `${fs.statSync(env).size}:${fs.statSync(env).mtimeMs}`
  : null;

fs.mkdirSync(TARGETS_DIR, { recursive: true });
const built: BuiltTarget[] = [];
for (const t of resolveTargets(repo)) {
  const dir = path.join(TARGETS_DIR, targetDirName(t.name, t.ref));
  const stampFile = path.join(dir, 'demo', 'dist', 'e2e-build.json');
  const stamp: Stamp | null = fs.existsSync(stampFile)
    ? JSON.parse(fs.readFileSync(stampFile, 'utf8'))
    : null;
  let patches = stamp?.patches ?? [];
  if (needsRebuild(stamp, t.ref, envStat)) {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    run(`git archive ${t.ref} | tar -x -C "${dir}"`, repo);
    patches = [];
    if (t.patches.includes(CONNECT_ON_OPEN)) {
      const app = path.join(dir, 'demo', 'src', 'App.tsx');
      const patched = connectOnOpen(fs.readFileSync(app, 'utf8'));
      if (patched.applied) {
        fs.writeFileSync(app, patched.text);
        patches.push(CONNECT_ON_OPEN);
      }
    }
    run('npm ci --ignore-scripts --no-audit --no-fund', dir);
    run('npm ci --ignore-scripts --no-audit --no-fund', path.join(dir, 'demo'));
    if (envStat) fs.symlinkSync(env, path.join(dir, 'demo', '.env'));
    else console.warn('demo/.env missing: collaboration rows will be BLOCKED');
    run('npx vite build', path.join(dir, 'demo'));
    fs.writeFileSync(
      stampFile,
      JSON.stringify({
        name: t.name,
        sha: t.sha,
        dirty: t.dirty,
        ref: t.ref,
        patches,
        envStat,
        builtAt: new Date().toISOString(),
      }),
    );
  } else if (stamp) {
    fs.writeFileSync(stampFile, JSON.stringify(reuseStamp(stamp, t)));
  }
  built.push({
    name: t.name,
    sha: t.sha,
    dirty: t.dirty,
    ref: t.ref,
    patches,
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
    .map(
      (b) =>
        `${b.name} ${b.sha}${b.dirty ? ' (dirty)' : ''}${b.patches.length ? ` [${b.patches.join(', ')}]` : ''} -> ${b.port}`,
    )
    .join('\n'),
);
