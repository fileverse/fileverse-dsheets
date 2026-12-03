import { test, expect } from '@playwright/test';
import { connectOnOpen, needsRebuild } from './patches';

const main = [
  '      connection: {',
  '        roomId: collaborationId,',
  '        isOwner: collabIsOwner,',
  '        ownerEdSecret: x,',
  '',
].join('\n');

test('main gets the connect-on-open line once, right after isOwner', () => {
  const once = connectOnOpen(main);
  expect(once.applied).toBe(true);
  expect(once.text).toContain(
    '        isOwner: collabIsOwner,\n        livePresence: true,\n',
  );
  expect(connectOnOpen(once.text)).toEqual({ text: once.text, applied: false });
});

test('a demo without the anchor stops the build instead of building unpatched', () => {
  expect(() => connectOnOpen('const x = 1;\n')).toThrow('connect-on-open');
});

test('a build is redone when its tree or the env file changes, never otherwise', () => {
  const stamp = { ref: 'tree1', envStat: '10:1000' };
  expect(needsRebuild(null, 'tree1', '10:1000')).toBe(true);
  expect(needsRebuild(stamp, 'tree1', '10:1000')).toBe(false);
  expect(needsRebuild(stamp, 'tree2', '10:1000')).toBe(true);
  expect(needsRebuild(stamp, 'tree1', '11:1000')).toBe(true);
  expect(needsRebuild(stamp, 'tree1', null)).toBe(true);
});
