import { spawn } from 'node:child_process';
import path from 'node:path';
import { loadManifest } from '../targets';

for (const t of loadManifest()) {
  spawn('npx', ['vite', 'preview', '--port', String(t.port), '--strictPort'], {
    cwd: path.join(t.dir, 'demo'),
    stdio: 'inherit',
  });
  console.log(
    `${t.name} ${t.sha}${t.dirty ? ' (dirty)' : ''}: http://localhost:${t.port}`,
  );
}
