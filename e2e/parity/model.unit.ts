import { test, expect } from '@playwright/test';
import { parityCase } from './model';

test('a case defaults to the create phase', () => {
  const c = parityCase({
    id: 'X-01',
    title: 't',
    ticket: 'TEC-1',
    steps: [{ do: 'type', at: 'A1', text: '5' }],
    read: ['A1'],
  });
  expect(c.phase).toBe('create');
});

test('an explicit phase is kept', () => {
  const c = parityCase({
    id: 'X-02',
    title: 't',
    ticket: 'TEC-1',
    phase: 'modify',
    steps: [],
    read: ['A1'],
  });
  expect(c.phase).toBe('modify');
});
