import fs from 'node:fs';
import path from 'node:path';

export type TargetName = 'main' | 'branch' | 'known-bad';
export const PORTS: Record<TargetName, number> = {
  main: 5101,
  branch: 5102,
  'known-bad': 5103,
};
export type BuiltTarget = {
  name: TargetName;
  sha: string;
  dirty: boolean;
  dir: string;
  port: number;
};

export const TARGETS_DIR = path.resolve(__dirname, '.targets');
const MANIFEST = path.join(TARGETS_DIR, 'manifest.json');

export function loadManifest(): BuiltTarget[] {
  if (!fs.existsSync(MANIFEST))
    throw new Error('Run npm run build-targets first');
  return JSON.parse(fs.readFileSync(MANIFEST, 'utf8'));
}

export const baseUrl = (name: TargetName) => `http://localhost:${PORTS[name]}`;

export function webServers() {
  return loadManifest().map((t) => ({
    command: `npx vite preview --port ${t.port} --strictPort`,
    cwd: path.join(t.dir, 'demo'),
    url: `${baseUrl(t.name)}/e2e-build.json`,
    reuseExistingServer: true,
    timeout: 60_000,
  }));
}
