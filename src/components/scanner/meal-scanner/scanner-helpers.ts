import { generateId } from '@/lib/db/opencalory-db';
import { RDA_MICRONUTRIENT_METADATA } from '@/lib/nutrition/daily-summary';
import type { AiDraftItem } from '@/stores/logger-store';
import type { FoodSource } from '@/types/nutrition';

export const STAGE3_EXTENDED_NUTRIENTS = [
  { key: 'sugarG', name: 'Sugar', unit: 'g' },
  { key: 'addedSugarG', name: 'Added Sugar', unit: 'g' },
  { key: 'saturatedFatG', name: 'Sat. Fat', unit: 'g' },
  { key: 'cholesterolMg', name: 'Cholesterol', unit: 'mg' },
  { key: 'caffeineMg', name: 'Caffeine', unit: 'mg' },
  { key: 'alcoholG', name: 'Alcohol', unit: 'g' },
] as const;

export const ALL_STAGE3_MICROS = [
  ...Object.values(RDA_MICRONUTRIENT_METADATA),
  ...STAGE3_EXTENDED_NUTRIENTS,
];

export const TEXT_MEAL_EXAMPLES = [
  '2 boiled eggs, 150g white rice, and 1 cup black coffee',
  '200g chicken adobo with 150g garlic rice',
  '60g rolled oats, 1 banana, and 1 scoop whey protein',
] as const;

export const MEAL_SCAN_MAX_DIMENSION = 640;
export const MEAL_SCAN_JPEG_QUALITY = 0.72;
export const CLIENT_SCAN_CACHE_LIMIT = 16;
export const SPECULATIVE_SCAN_DEBOUNCE_MS = 600;
export const MAX_SCAN_RETRY_ATTEMPTS = 2;
export const DEFAULT_CLIENT_SCAN_TIMEOUT_MS = 250_000;
export const CLIENT_TIMEOUT_GRACE_MS = 10_000;
export const MIN_SERVER_TIMEOUT_HEADER_MS = 5_000;
export const MAX_SERVER_TIMEOUT_HEADER_MS = 3_600_000;
export const CLIENT_RETRY_BASE_DELAY_MS = 1500;
export const CLIENT_RETRY_MAX_DELAY_MS = 8000;
export const RETRYABLE_SCAN_STATUSES = new Set([408, 422, 429, 500, 502, 503]);
export const VALID_VERIFIED_SOURCES = new Set<FoodSource>([
  'staple', 'usda', 'off', 'custom_barcode', 'custom_food', 'quick_add', 'recipe',
]);
const QUALITATIVE_REFINE_PATTERN =
  /\b(and|or|then|plus|with|instead|swap|replace|trimmed|boneless|skinless|fried|grilled|steamed|boiled|baked|roasted|raw|cooked)\b/i;

export function parseServerTimeoutHeaderMs(headers: Headers | undefined): number | null {
  const raw = typeof headers?.get === 'function' ? headers.get('x-ai-timeout-ms') : null;
  if (!raw) return null;
  const parsed = Number(raw.trim());
  if (!Number.isFinite(parsed) || parsed < MIN_SERVER_TIMEOUT_HEADER_MS) return null;
  return Math.min(MAX_SERVER_TIMEOUT_HEADER_MS, Math.round(parsed));
}

export function parseClientRetryDelayMs(headers: Headers | undefined, attemptIndex: number): number {
  if (process.env.NODE_ENV === 'test') return 0;
  const raw = typeof headers?.get === 'function' ? headers.get('retry-after') : null;
  if (raw) {
    const seconds = Number(raw.trim());
    if (Number.isFinite(seconds) && seconds > 0) {
      return Math.min(CLIENT_RETRY_MAX_DELAY_MS, Math.max(500, Math.round(seconds * 1000)));
    }
  }
  const base = CLIENT_RETRY_BASE_DELAY_MS * Math.pow(2, attemptIndex);
  return Math.min(CLIENT_RETRY_MAX_DELAY_MS, base + Math.round(Math.random() * 300));
}

export function waitWithAbort(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.reject(new DOMException('Aborted', 'AbortError'));
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

export function normalizeDraftItem(
  it: Partial<AiDraftItem>,
  fallbackName: string,
  preserveVerified: boolean
): AiDraftItem {
  return {
    id: it.id || generateId(),
    name: it.name || fallbackName,
    grams: typeof it.grams === 'number' && it.grams > 0 ? it.grams : 100,
    per100g: {
      calories: it.per100g?.calories ?? 0,
      protein: it.per100g?.protein ?? 0,
      carbs: it.per100g?.carbs ?? 0,
      fat: it.per100g?.fat ?? 0,
      fiber: it.per100g?.fiber ?? 0,
    },
    microsPer100g: it.microsPer100g || {},
    verifiedSource: preserveVerified ? (it.verifiedSource ?? null) : null,
    ...(preserveVerified && it.verifiedFoodId ? { verifiedFoodId: it.verifiedFoodId } : {}),
  };
}

export function cloneDraftItems(items: AiDraftItem[]): AiDraftItem[] {
  return items.map((it) => ({
    ...it,
    per100g: { ...it.per100g },
    microsPer100g: it.microsPer100g ? { ...it.microsPer100g } : {},
  }));
}

function findSingleTargetIndex(items: AiDraftItem[], targetQuery: string): number {
  const q = targetQuery.trim().toLowerCase();
  if (!q) return -1;
  if (q === 'it' || q === 'this' || q === 'meal') return items.length === 1 ? 0 : -1;
  const exactIdx = items.findIndex((it) => it.name.trim().toLowerCase() === q);
  if (exactIdx !== -1) return exactIdx;
  const qTokens = q.split(/\s+/).filter(Boolean);
  const matched = items.reduce<number[]>((acc, it, idx) => {
    const low = it.name.toLowerCase();
    if (low.includes(q) || qTokens.every((t) => low.includes(t))) acc.push(idx);
    return acc;
  }, []);
  return matched.length === 1 ? (matched[0] ?? -1) : -1;
}

/** Resolves unambiguous single-intent portion/removal instructions locally in 0ms. */
export function tryDeterministicRefine(items: AiDraftItem[], instruction: string): AiDraftItem[] | null {
  const raw = instruction.trim().replace(/[.!]+$/, '').trim();
  if (!raw || items.length === 0 || QUALITATIVE_REFINE_PATTERN.test(raw)) return null;

  const removeMatch = raw.match(/^(?:please\s+)?(?:remove|delete|drop|omit|without|no)\s+(?:the\s+)?([a-z0-9\s()-]+)$/i);
  if (removeMatch?.[1] && items.length > 1) {
    const idx = findSingleTargetIndex(items, removeMatch[1]);
    if (idx !== -1) return items.filter((_, i) => i !== idx);
  }

  const gramMatch = raw.match(
    /^(?:please\s+)?(?:make|set|change|update)\s+(?:the\s+)?([a-z0-9\s()-]+?)\s+(?:to\s+)?(\d+(?:\.\d+)?)\s*(?:g|grams?)$/i
  );
  if (gramMatch?.[1] && gramMatch[2]) {
    const grams = parseFloat(gramMatch[2]);
    if (Number.isFinite(grams) && grams > 0) {
      const idx = findSingleTargetIndex(items, gramMatch[1]);
      if (idx !== -1) return items.map((it, i) => (i === idx ? { ...it, grams } : it));
    }
  }

  const scaleMatch = raw.match(/^(?:please\s+)?(double|triple|halve|half)\s+(?:the\s+)?([a-z0-9\s()-]+)$/i);
  if (scaleMatch?.[1] && scaleMatch[2]) {
    const verb = scaleMatch[1].toLowerCase();
    const factor = verb === 'double' ? 2 : verb === 'triple' ? 3 : 0.5;
    const idx = findSingleTargetIndex(items, scaleMatch[2]);
    if (idx !== -1) {
      return items.map((it, i) =>
        i === idx ? { ...it, grams: Math.max(1, Math.round(it.grams * factor * 10) / 10) } : it
      );
    }
  }

  return null;
}
