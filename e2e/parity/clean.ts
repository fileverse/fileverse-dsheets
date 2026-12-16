import { readFileSync } from 'node:fs';
import { trash } from '../gsheets/api';
import { linksFile, parityDir, parseLinks } from './files';

// npm run parity:clean -- <run>: trash that run's Google sheets. Prints names,
// never ids.
async function main() {
  const run = Number(process.argv[2]);
  if (!run) throw new Error('Usage: npm run parity:clean -- <run number>');
  const links = parseLinks(readFileSync(linksFile(parityDir(run)), 'utf8'));
  let failed = 0;
  for (const { name, id } of links)
    try {
      await trash(id);
      console.log(`trashed ${name}`);
    } catch (e) {
      failed += 1;
      console.log(`could not trash ${name}: ${(e as Error).message}`);
    }
  if (failed) process.exit(1);
}

main().catch((e: Error) => {
  console.error(e.message);
  process.exit(1);
});
