import { test, expect } from '@playwright/test';

test.describe('Offline PWA & Service Worker resilience', () => {
  test('serves /offline fallback, /privacy, /terms, and /api/health', async ({ page, request }) => {
    const health = await request.get('/api/health');
    expect(health.status()).toBe(200);
    const body = await health.json();
    expect(body.ok).toBe(true);

    await page.goto('/privacy');
    await expect(page.getByRole('heading', { name: /privacy policy/i })).toBeVisible();

    await page.goto('/terms');
    await expect(page.getByRole('heading', { name: /terms of use/i })).toBeVisible();

    await page.goto('/offline');
    await expect(page.getByRole('heading', { name: /offline/i })).toBeVisible();
  });

  test('continues logging when browser transitions offline', async ({ page, context }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();

    await context.setOffline(true);
    await page.getByRole('button', { name: /open quick actions|log food/i }).first().click();
    await page.getByRole('button', { name: /quick add macros/i }).click();
    await page.getByLabel(/meal name|food name/i).fill('Offline Trail Mix');
    await page.getByLabel(/calories/i).fill('240');
    await page.getByRole('button', { name: /log quick add/i }).click();
    await expect(page.getByText('Offline Trail Mix')).toBeVisible();

    await context.setOffline(false);
  });
});
