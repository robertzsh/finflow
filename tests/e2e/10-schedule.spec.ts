import { test, expect } from '@playwright/test';
import { openApp } from './helpers';

// Schedule: planned events (appointments, loan installments…) listed month by month
// alongside recurring bills and standing income, and logged as expenses when they come due.
test.describe('Schedule / planned events', () => {
  test('lists what is coming up, month by month', async ({ page }) => {
    await openApp(page);
    await page.goto('/#/schedule');
    await expect(page.getByRole('heading', { name: 'Schedule', exact: true })).toBeVisible();
    await expect(page.getByText('Next month')).toBeVisible();
    // seeded planned events (dates are relative to today, all inside the default window)
    await expect(page.getByText('Dentist').first()).toBeVisible();
    await expect(page.getByText('Rată credit').first()).toBeVisible();

    // The filter narrows the list to one kind.
    await page.getByRole('button', { name: 'Bills', exact: true }).click();
    await expect(page.getByText(/^Planned( ·|$)/)).toHaveCount(0);
    await page.getByRole('button', { name: 'Planned events', exact: true }).click();
    await expect(page.getByText(/^Planned( ·|$)/).first()).toBeVisible();
    await expect(page.getByText(/^Recurring bill( ·|$)/)).toHaveCount(0);
  });

  test('a loan installment set to log itself posts on its day and counts down', async ({ page }) => {
    await openApp(page);
    await page.goto('/#/schedule');
    await page.getByRole('button', { name: /plan event/i }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: /loan installment/i }).click();
    await dialog.getByLabel('What is it?').fill('E2E Loan');
    await dialog.getByLabel(/expected cost/i).fill('1234');
    await dialog.getByLabel(/how many times/i).fill('3');
    await dialog.getByRole('button', { name: /add to schedule/i }).click();
    await expect(dialog).toBeHidden();

    // First installment is today → logged by itself; the summary shows what is left.
    await expect(page.getByText(/Monthly · 3 left/)).toBeVisible();
    await expect(page.getByText('logged', { exact: true }).first()).toBeVisible();

    await page.goto('/#/transactions');
    await expect(page.getByText('E2E Loan').first()).toBeVisible();
  });

  test('an appointment that came due waits for the amount to be confirmed', async ({ page }) => {
    await openApp(page);
    await page.goto('/#/schedule');
    await page.getByRole('button', { name: /plan event/i }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('What is it?').fill('E2E Checkup');
    await dialog.getByLabel(/expected cost/i).fill('350');
    await dialog.getByRole('button', { name: /add to schedule/i }).click();
    await expect(dialog).toBeHidden();

    await expect(page.getByText('Ready to log')).toBeVisible();
    await page.getByRole('textbox', { name: 'Amount for E2E Checkup' }).fill('420');
    await page.getByRole('button', { name: 'Log it' }).click();
    await expect(page.getByText('Ready to log')).toBeHidden();

    await page.goto('/#/transactions');
    await expect(page.getByText('E2E Checkup').first()).toBeVisible();
    await expect(page.getByText(/420/).first()).toBeVisible();
  });

  test('rejects an event without a name', async ({ page }) => {
    await openApp(page);
    await page.goto('/#/schedule');
    await page.getByRole('button', { name: /plan event/i }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: /add to schedule/i }).click();
    await expect(dialog.getByRole('alert')).toContainText(/name/i);
    await expect(dialog).toBeVisible();
  });
});
