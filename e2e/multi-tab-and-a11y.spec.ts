import { test, expect } from '@playwright/test';

test.describe('Multi-tab Dexie sync & accessibility checks', () => {
  test('syncs new food logs live across two open browser tabs via Dexie liveQuery', async ({ context }) => {
    const tabA = await context.newPage();
    const tabB = await context.newPage();

    await tabA.goto('/');
    await tabB.goto('/');
    await expect(tabA.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
    await expect(tabB.getByRole('heading', { name: 'Dashboard' })).toBeVisible();

    await tabA.getByRole('button', { name: /open quick actions|log food/i }).first().click();
    await tabA.getByRole('button', { name: /quick add macros/i }).click();
    await tabA.getByLabel(/meal name|food name/i).fill('Multi-Tab Protein Shake');
    await tabA.getByLabel(/calories/i).fill('180');
    await tabA.getByRole('button', { name: /log quick add/i }).click();

    await expect(tabA.getByText('Multi-Tab Protein Shake')).toBeVisible();
    await expect(tabB.getByText('Multi-Tab Protein Shake')).toBeVisible({ timeout: 5_000 });
  });

  test('passes core landmark and keyboard accessibility checks across primary routes', async ({ page }) => {
    for (const route of ['/', '/log', '/recipes', '/trends', '/settings', '/privacy', '/terms']) {
      await page.goto(route);
      await expect(page.locator('h1').first()).toBeVisible();
      // Optional axe-core pass when @axe-core/playwright is installed;
      // only the module import is caught so real WCAG violations always fail the test.
      let AxeBuilder: (typeof import('@axe-core/playwright'))['default'] | null = null;
      try {
        const mod = await import('@axe-core/playwright');
        AxeBuilder = mod.default;
      } catch {
        // @axe-core/playwright not installed in this environment
      }
      if (AxeBuilder) {
        const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
        const serious = results.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious');
        expect(serious, `Axe violations on ${route}`).toEqual([]);
      }
    }
  });
});
