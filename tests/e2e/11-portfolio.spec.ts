import { test, expect } from '@playwright/test';
import { openApp } from './helpers';
import { T212_SAMPLE, T212_MULTI_CURRENCY } from '../../src/lib/__tests__/fixtures/t212';

// ECB rates for a whole year, constant so the tax is predictable: 1 EUR = 5 lei, 1 USD = 4.6 lei.
function ecbYear(year: number) {
  const rates: Record<string, Record<string, number>> = {};
  for (let d = new Date(Date.UTC(year, 0, 1)); d.getUTCFullYear() === year; d.setUTCDate(d.getUTCDate() + 1)) {
    rates[d.toISOString().slice(0, 10)] = { RON: 5, USD: 5 / 4.6, GBP: 0.85 };
  }
  return { base: 'EUR', rates };
}

test.describe('Portfolio: Trading 212 import and tax summary', () => {
  // Let page.route() see every request (the PWA service worker would otherwise fetch them).
  test.use({ serviceWorkers: 'block' });

  for (const theme of ['dark', 'pink'] as const) {
    test(`imports a history export once and estimates the tax (${theme})`, async ({ page }) => {
      await page.addInitScript((t) => { try { localStorage.setItem('ff_theme', t); } catch { /* ignore */ } }, theme);
      const cors = { 'access-control-allow-origin': '*' };
      await page.route(/api\.coingecko\.com|finnhub\.io/, (r) => r.fulfill({ json: {}, headers: cors }));
      await page.route(/api\.frankfurter\.dev/, (r) => {
        const year = Number(new URL(r.request().url()).pathname.match(/(\d{4})-01-01/)?.[1] ?? 2025);
        return r.fulfill({ json: ecbYear(year), headers: cors });
      });

      await openApp(page);
      await page.getByRole('link', { name: /investments/i }).first().click();
      await expect(page.getByRole('heading', { name: /investments/i }).first()).toBeVisible();

      const importFile = async () => {
        await page.getByRole('button', { name: 'Import', exact: true }).click();
        const dialog = page.getByRole('dialog');
        await expect(dialog.getByText(/import from trading 212/i).first()).toBeVisible();
        await dialog.getByLabel('Trading 212 CSV file').setInputFiles({ name: 'trading212.csv', mimeType: 'text/csv', buffer: Buffer.from(T212_SAMPLE) });
        return dialog;
      };

      // The sample's Apple trades attach to the demo "Apple Inc." holding; VWCE and the cash are new.
      let dialog = await importFile();
      await expect(dialog.getByRole('status')).toContainText('Added 6 trades across 3 holdings (2 new)');
      await expect(dialog.getByRole('status')).toContainText('1 × Deposit');
      await dialog.getByRole('button', { name: 'Done' }).click();
      await expect(page.getByText('Vanguard FTSE All-World UCITS ETF (Acc)')).toBeVisible();
      await expect(page.getByText('Trading 212 cash')).toBeVisible();

      // The same file again adds nothing.
      dialog = await importFile();
      await expect(dialog.getByRole('status')).toContainText('Nothing new to add. 6 were already imported.');
      await dialog.getByRole('button', { name: 'Done' }).click();

      // 2025: 135 lei net gain × 10% + interest 6 lei × 10% (the dividend's US withholding covers its tax).
      await page.getByLabel('Tax year').selectOption('2025');
      await expect(page.getByTestId('tax-total')).toHaveText(/14,10/);
    });
  }

  test('reads the current multi-currency export ("Time (UTC)", RON and USD)', async ({ page }) => {
    await page.route(/api\.coingecko\.com|finnhub\.io|api\.frankfurter\.dev/, (r) => r.fulfill({ json: {}, headers: { 'access-control-allow-origin': '*' } }));
    await openApp(page);
    await page.getByRole('link', { name: /investments/i }).first().click();
    await page.getByRole('button', { name: 'Import', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Trading 212 CSV file').setInputFiles({ name: 'from_2026.csv', mimeType: 'text/csv', buffer: Buffer.from(T212_MULTI_CURRENCY) });
    await expect(dialog.getByRole('status')).toContainText('Added 5 trades across 4 holdings (4 new)');
    await expect(dialog.getByRole('status')).toContainText('import your earlier years too');
    await dialog.getByRole('button', { name: 'Done' }).click();
    // Holding rows (the Markets watchlist also lists NVIDIA and Microsoft, without an edit button).
    const holding = (name: string) => page.locator('div.group').filter({ hasText: name }).filter({ has: page.getByRole('button', { name: 'Edit holding' }) });
    await expect(holding('NVIDIA')).toContainText('1 @');
    await expect(holding('Microsoft')).toContainText('Older trades missing · import your earlier years'); // dividends only
    await expect(page.getByText('Trading 212 cash (USD)')).toBeVisible();
  });
});
