import { describe, expect, it } from 'vitest';
import {
  filterAllergenViolations,
  MAX_AI_IMAGE_BYTES,
  sanitizeAiUserText,
  validateImageDataUrl,
} from '@/lib/ai/safety';
import {
  AiLabelOcrResponseSchema,
  AiMealScanResponseSchema,
} from '@/lib/ai/schemas';

describe('Task 6: AI safety validation, schema bounds, and allergen filtering', () => {
  it('rejects SVG, HTML, and remote image URLs with 400 and >3.5MB images with 413', () => {
    expect(validateImageDataUrl('data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=')).toMatchObject({
      ok: false,
      status: 400,
    });
    expect(validateImageDataUrl('data:text/html;base64,PGh0bWw+')).toMatchObject({
      ok: false,
      status: 400,
    });
    expect(validateImageDataUrl('https://evil.example/a.jpg')).toMatchObject({
      ok: false,
      status: 400,
    });

    const overCapBase64Len = Math.ceil((MAX_AI_IMAGE_BYTES + 10_000) / 3) * 4;
    const huge = `data:image/jpeg;base64,${'A'.repeat(overCapBase64Len)}`;
    expect(validateImageDataUrl(huge)).toMatchObject({ ok: false, status: 413 });

    expect(validateImageDataUrl('data:image/webp;base64,UklGRh4AAABXRUJQVlA4')).toMatchObject({
      ok: true,
      mime: 'image/webp',
    });
  });

  it('sanitizes control characters and enforces maxLength on untrusted user text', () => {
    const dirty = '  Grilled\u0000\u0007 Chicken\n\nwith\t\tRice  ';
    const cleaned = sanitizeAiUserText(dirty, 20);
    expect(cleaned).not.toMatch(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/);
    expect(cleaned.length).toBeLessThanOrEqual(20);
  });

  it('rejects hallucinated 99999 kcal/100g, >100g macro per 100g, or >10000g portions in AI schemas', () => {
    expect(() =>
      AiMealScanResponseSchema.parse({
        items: [
          {
            name: 'Rice',
            grams: 150,
            per100g: { calories: 99999, protein: 2, carbs: 28, fat: 0.3, fiber: 0.4 },
          },
        ],
      })
    ).toThrow();

    expect(() =>
      AiMealScanResponseSchema.parse({
        items: [
          {
            name: 'Magic Powder',
            grams: 50,
            per100g: { calories: 400, protein: 150, carbs: 0, fat: 0, fiber: 0 },
          },
        ],
      })
    ).toThrow();

    expect(() =>
      AiMealScanResponseSchema.parse({
        items: [
          {
            name: 'Giant Pile',
            grams: 25000,
            per100g: { calories: 130, protein: 2, carbs: 28, fat: 0.3, fiber: 0.4 },
          },
        ],
      })
    ).toThrow();

    expect(() =>
      AiLabelOcrResponseSchema.parse({
        servingSize: 30,
        servingUnit: 'g',
        calories: 50000,
        protein: 5,
        carbs: 10,
        fat: 2,
      })
    ).toThrow();
  });

  it('filterAllergenViolations strips dairy synonyms (butter, whey, mozzarella) when dairy allergy declared', () => {
    const res = filterAllergenViolations(
      [
        {
          title: 'Garlic Butter Salmon',
          items: [{ name: 'salmon fillet' }, { name: 'unsalted butter' }],
        },
        {
          title: 'Whey Berry Shake',
          items: [{ name: 'whey protein isolate' }, { name: 'blueberries' }],
        },
        {
          title: 'Grilled Chicken Rice Bowl',
          items: [{ name: 'chicken breast' }, { name: 'steamed white rice' }],
        },
      ],
      ['dairy']
    );
    expect(res.filteredCount).toBe(2);
    expect(res.safe.map((i) => i.title)).toEqual(['Grilled Chicken Rice Bowl']);
  });
});
