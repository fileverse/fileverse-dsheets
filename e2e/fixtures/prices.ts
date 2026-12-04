import type { Page } from '@playwright/test';

export const FIXED_PRICE = 2;

export async function fixPrices(page: Page) {
  await page.route(
    'https://api.coingecko.com/api/v3/simple/price**',
    (route) => {
      const url = new URL(route.request().url());
      const fiats = (url.searchParams.get('vs_currencies') ?? '').split(',');
      const body = Object.fromEntries(
        (url.searchParams.get('ids') ?? '')
          .split(',')
          .map((id) => [
            id,
            Object.fromEntries(fiats.map((f) => [f, FIXED_PRICE])),
          ]),
      );
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(body),
      });
    },
  );
}
