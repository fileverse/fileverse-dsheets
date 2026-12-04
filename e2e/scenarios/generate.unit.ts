import { test, expect } from '@playwright/test';
import { singleLegsOf } from './generate';
import { EDIT_05 } from './edit';

test('single-window legs are the scenario legs other than two windows', () => {
  expect(
    singleLegsOf({ ...EDIT_05, legs: ['prop-off', 'store-on', 'two-windows'] }),
  ).toEqual(['prop-off', 'store-on']);
  expect(singleLegsOf({ ...EDIT_05, legs: ['two-windows'] })).toEqual([]);
});
