import path from 'node:path';
import { loadManifest } from './targets';
import { branchBuildIsCurrent } from './scripts/resolve';

export default function globalSetup() {
  if (process.env.E2E_NO_SERVERS) return;
  const branch = loadManifest().find((t) => t.name === 'branch');
  const repo = path.resolve(__dirname, '..');
  if (!branch?.ref || !branchBuildIsCurrent(repo, branch.ref))
    throw new Error(
      'The branch build does not match this checkout outside e2e/. Run npm run build-targets.',
    );
}
