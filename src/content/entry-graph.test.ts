// @vitest-environment node
import fs from 'fs';
import path from 'path';
import { build } from 'vite';
import { describe, expect, it } from 'vitest';

const SRC = path.resolve(__dirname, '..');
// As in vite.config.ts, so that a forbidden import resolves and is reported.
const alias = Object.fromEntries(
  ['core', 'react', 'formula-parser'].map((name) => [
    `@sheet-engine/${name}`,
    path.join(SRC, 'sheet-engine', name),
  ]),
);

/** Every module the entry pulls in, tree-shaken ones included. */
async function modulesOfEntry(entry: string): Promise<string[]> {
  const ids = new Set<string>();
  await build({
    configFile: false,
    logLevel: 'silent',
    resolve: { alias },
    build: {
      write: false,
      lib: { entry: path.join(SRC, entry), formats: ['es'], fileName: 'out' },
      rollupOptions: { external: ['yjs', /^yjs\//, 'lodash', 'immer'] },
    },
    plugins: [
      {
        name: 'collect-module-ids',
        moduleParsed: (module) => {
          ids.add(module.id.replace(/\\/g, '/'));
        },
      },
    ],
  });
  return [...ids];
}

describe('the ./content entry', () => {
  it('imports neither the engine, the binding nor React', async () => {
    const ids = await modulesOfEntry('content.ts');
    expect(ids.some((id) => id.endsWith('/src/content/move.ts'))).toBe(true);
    expect(
      ids.filter((id) =>
        /\/sheet-engine\/|\/sheet-binding\/|\/node_modules\/react(-dom)?\//.test(
          id,
        ),
      ),
    ).toEqual([]);
  }, 60_000);
});

describe('the ./content-read entry', () => {
  it('imports no React and no editor UI', async () => {
    const ids = await modulesOfEntry('content-read.ts');
    expect(ids.some((id) => id.endsWith('/src/content/read.ts'))).toBe(true);
    expect(
      ids.filter((id) =>
        /\/node_modules\/(react|react-dom|@fileverse\/ui)\/|\/src\/editor\/components\//.test(
          id,
        ),
      ),
    ).toEqual([]);
  }, 60_000);
});

describe('imports of lodash', () => {
  // lodash is CommonJS, so plain Node finds no named exports on it. The built
  // entries share chunks, so one such import in any module can reach them.
  it('use only the default export', () => {
    const named = fs
      .readdirSync(SRC, { recursive: true, encoding: 'utf8' })
      .filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file))
      .filter((file) =>
        /import\s+(?!type\b)[^;'"]*\{[^}]*\}\s*from\s+['"]lodash['"]/.test(
          fs.readFileSync(path.join(SRC, file), 'utf8'),
        ),
      );
    expect(named).toEqual([]);
  });
});
