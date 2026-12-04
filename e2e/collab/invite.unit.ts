import { test, expect } from '@playwright/test';
import { inviteSheet, joinUrl } from './invite';

test('an invite names its sheet, and joining can set or clear the store flag and the self-check delay', () => {
  const invite =
    'http://localhost:5102/?store=1&collaborationId=r&sheet=s1#key=K';
  expect(inviteSheet(invite)).toBe('s1');
  expect(
    inviteSheet('http://localhost:5102/?collaborationId=r#key=K'),
  ).toBeNull();
  expect(joinUrl(invite, 'http://localhost:5101', { store: false })).toBe(
    'http://localhost:5101/?collaborationId=r&sheet=s1#key=K',
  );
  expect(joinUrl(invite, 'http://localhost:5102', { selfCheckMs: 2000 })).toBe(
    'http://localhost:5102/?store=1&collaborationId=r&sheet=s1&selfCheckMs=2000#key=K',
  );
  expect(
    joinUrl(
      'http://localhost:5102/?collaborationId=r&sheet=s1#key=K',
      'http://localhost:5102',
      { store: true },
    ),
  ).toBe('http://localhost:5102/?collaborationId=r&sheet=s1&store=1#key=K');
});
