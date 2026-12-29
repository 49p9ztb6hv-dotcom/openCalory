import { test, expect } from '@playwright/test';

test.describe('Core nutrition logging & kJ display', () => {
  test('quick-adds a meal, persists across reload, and switches energy display to kJ', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();

    // Open Quick Actions -> Quick Add
    await page.getByRole('button', { name: /open quick actions|log food/i }).first().click();
    await page.getByRole('button', { name: /quick add macros/i }).click();
    await expect(page.getByTestId('quick-add-drawer')).toBeVisible();

    await page.getByLabel(/meal name|food name/i).fill('Greek Yogurt Bowl');
    await page.getByLabel(/calories/i).fill('350');
    await page.getByLabel(/protein/i).fill('28');
    await page.getByRole('button', { name: /log quick add/i }).click();

    await expect(page.getByText('Greek Yogurt Bowl')).toBeVisible();

    // Persists in IndexedDB across full reload
    await page.reload();
    await expect(page.getByText('Greek Yogurt Bowl')).toBeVisible();

    // Switch Energy Unit to kJ in Settings
    await page.goto('/settings');
    await page.getByRole('radio', { name: /kJ/i }).click();
    await page.getByRole('button', { name: /save nutrition goals/i }).click();
    await expect(page.getByText(/goals & preferences saved/i)).toBeVisible();

    await page.goto('/');
    await expect(page.getByText(/\bkJ\b/).first()).toBeVisible();
  });
});
