import type { Page } from '@playwright/test';
import { readBuild, readFormat } from '../read/page';
import { buildMismatch, loadManifest, type TargetName } from '../targets';

export async function proveBuild(page: Page, target: TargetName) {
  const build = await readBuild(page);
  const expected = loadManifest().find((t) => t.name === target)!;
  return { build, blocked: buildMismatch(build, expected) ?? undefined };
}

export async function proveSide(
  page: Page,
  target: TargetName,
  store: boolean,
) {
  const { build, blocked } = await proveBuild(page, target);
  const format = await readFormat(page);
  const wrongMode =
    format === (store ? 2 : 1)
      ? undefined
      : `format ${format} on a ${store ? 'store' : 'v1'} side`;
  return { build, format, blocked: blocked ?? wrongMode };
}
