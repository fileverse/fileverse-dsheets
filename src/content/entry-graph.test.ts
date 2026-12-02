// @vitest-environment node
import path from 'path';
import { build } from 'vite';
import { describe, expect, it } from 'vitest';

const SRC = path.resolve(__dirname, '..');
const ENTRY = path.join(SRC, 'content.ts');
// As in vite.config.ts, so that a forbidden import resolves and is reported.
const alias = Object.fromEntries(
  ['core', 'react', 'formula-parser'].map((name) => [
    `@sheet-engine/${name}`,
    path.join(SRC, 'sheet-engine', name),
  ]),
);

/** Every module the entry pulls in, tree-shaken ones included. */
async function modulesOfEntry(): Promise<string[]> {
  const ids = new Set<string>();
  await build({
    configFile: false,
    logLevel: 'silent',
    resolve: { alias },
    build: {
      write: false,
      lib: { entry: ENTRY, formats: ['es'], fileName: 'content' },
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
    const ids = await modulesOfEntry();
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
