export const MAX_AI_IMAGE_BYTES = 3_500_000;

export type AllowedAiImageMime = 'image/jpeg' | 'image/png' | 'image/webp';

export type ImageValidationResult =
  | { ok: true; mime: AllowedAiImageMime; byteLength: number }
  | { ok: false; status: 400 | 413; error: string };

const DATA_URL_RE = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/i;

/**
 * Strips ASCII control characters, normalizes excessive whitespace, and caps length
 * for untrusted user text interpolated into LLM prompts.
 */
export function sanitizeAiUserText(input: string, maxLength: number): string {
  if (typeof input !== 'string') return '';
  return input
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, Math.max(0, maxLength));
}

/**
 * Strictly validates that an uploaded image is a base64 JPEG, PNG, or WebP data URL
 * (rejecting SVG, HTML, remote URLs, and arbitrary schemes) within the byte budget.
 */
export function validateImageDataUrl(
  dataUrl: string,
  maxBytes = MAX_AI_IMAGE_BYTES
): ImageValidationResult {
  if (typeof dataUrl !== 'string' || !dataUrl.trim()) {
    return {
      ok: false,
      status: 400,
      error: 'Missing or invalid imageDataUrl: must be a JPEG, PNG, or WebP base64 data URL',
    };
  }
  const trimmed = dataUrl.trim();
  const match = DATA_URL_RE.exec(trimmed);
  if (!match) {
    return {
      ok: false,
      status: 400,
      error:
        'Unsupported image format. Only base64 JPEG, PNG, and WebP data URLs are accepted.',
    };
  }

  const mime = match[1]!.toLowerCase() as AllowedAiImageMime;
  const base64Body = match[2]!.replace(/\s+/g, '');
  if (!base64Body.length) {
    return {
      ok: false,
      status: 400,
      error: 'Image payload is empty.',
    };
  }

  const padding = base64Body.endsWith('==') ? 2 : base64Body.endsWith('=') ? 1 : 0;
  const byteLength = Math.floor((base64Body.length * 3) / 4) - padding;
  if (byteLength <= 0) {
    return {
      ok: false,
      status: 400,
      error: 'Image payload is empty.',
    };
  }
  if (byteLength > maxBytes) {
    return {
      ok: false,
      status: 413,
      error: `Image exceeds the maximum allowed size (${Math.round(maxBytes / 1_000_000)} MB). Please use a smaller photo.`,
    };
  }

  return { ok: true, mime, byteLength };
}

const ALLERGEN_SYNONYMS: Record<string, readonly string[]> = {
  dairy: [
    'dairy', 'milk', 'butter', 'cheese', 'cheddar', 'mozzarella', 'parmesan',
    'feta', 'ricotta', 'cream', 'yogurt', 'yoghurt', 'whey', 'casein', 'ghee',
    'lactose', 'kefir', 'buttermilk', 'paneer', 'condensed milk', 'evaporated milk',
  ],
  milk: [
    'milk', 'dairy', 'butter', 'cheese', 'cream', 'yogurt', 'yoghurt', 'whey',
    'casein', 'ghee', 'buttermilk', 'paneer',
  ],
  peanut: ['peanut', 'peanuts', 'peanut butter', 'groundnut', 'arachis'],
  peanuts: ['peanut', 'peanuts', 'peanut butter', 'groundnut', 'arachis'],
  'tree nut': [
    'almond', 'almonds', 'walnut', 'walnuts', 'cashew', 'cashews', 'pecan',
    'pecans', 'pistachio', 'pistachios', 'hazelnut', 'hazelnuts', 'macadamia',
    'brazil nut', 'pine nut', 'chestnut', 'praline', 'marzipan',
  ],
  'tree nuts': [
    'almond', 'almonds', 'walnut', 'walnuts', 'cashew', 'cashews', 'pecan',
    'pecans', 'pistachio', 'pistachios', 'hazelnut', 'hazelnuts', 'macadamia',
    'brazil nut', 'pine nut', 'chestnut', 'praline', 'marzipan',
  ],
  nuts: [
    'peanut', 'peanuts', 'almond', 'almonds', 'walnut', 'walnuts', 'cashew',
    'cashews', 'pecan', 'pecans', 'pistachio', 'pistachios', 'hazelnut',
    'hazelnuts', 'macadamia', 'pine nut',
  ],
  gluten: [
    'gluten', 'wheat', 'barley', 'rye', 'spelt', 'couscous', 'seitan',
    'semolina', 'farro', 'bulgur', 'bread', 'pasta', 'flour tortilla', 'soy sauce',
  ],
  wheat: ['wheat', 'gluten', 'semolina', 'couscous', 'seitan', 'farro', 'bulgur'],
  egg: ['egg', 'eggs', 'egg white', 'egg yolk', 'mayonnaise', 'mayo', 'meringue', 'aioli'],
  eggs: ['egg', 'eggs', 'egg white', 'egg yolk', 'mayonnaise', 'mayo', 'meringue', 'aioli'],
  soy: ['soy', 'soya', 'tofu', 'tempeh', 'edamame', 'miso', 'soy sauce', 'tamari', 'shoyu', 'tvp'],
  shellfish: [
    'shellfish', 'shrimp', 'prawn', 'prawns', 'crab', 'lobster', 'clam', 'clams',
    'mussel', 'mussels', 'oyster', 'oysters', 'scallop', 'scallops', 'squid',
    'calamari', 'crawfish', 'crayfish', 'bagoong', 'oyster sauce',
  ],
  fish: [
    'fish', 'salmon', 'tuna', 'cod', 'tilapia', 'mackerel', 'sardine', 'sardines',
    'anchovy', 'anchovies', 'trout', 'halibut', 'bangus', 'milkfish', 'galunggong',
    'fish sauce', 'patis', 'worcestershire',
  ],
  sesame: ['sesame', 'tahini', 'sesame oil', 'halva', 'gomashio'],
};

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function stripNegatedAllergenMentions(text: string, term: string): string {
  const escaped = escapeRegExp(term);
  return text
    .replace(new RegExp(`\\b${escaped}\\s*-\\s*free\\b`, 'gi'), ' ')
    .replace(new RegExp(`\\b(?:free\\s+of|without|no)\\s+${escaped}\\b`, 'gi'), ' ');
}

function buildAllergenTerms(allergies: string[]): string[] {
  const terms = new Set<string>();
  for (const raw of allergies) {
    const normalized = raw.trim().toLowerCase();
    if (!normalized) continue;
    terms.add(normalized);
    if (normalized.endsWith('s') && normalized.length > 3) {
      terms.add(normalized.slice(0, -1));
    }
    const synonyms = ALLERGEN_SYNONYMS[normalized];
    if (synonyms) {
      for (const syn of synonyms) terms.add(syn);
    }
  }
  return Array.from(terms);
}

export interface AllergenFilterCandidate {
  title?: string;
  name?: string;
  summary?: string;
  items?: Array<{ name: string }>;
  ingredients?: Array<{ name: string }>;
}

/**
 * Deterministic post-generation allergen safety filter. Strips any generated meal idea
 * whose ingredient list contains a declared allergen or synonym, or whose title/summary
 * mentions it outside explicit negation phrases (e.g. "peanut-free", "dairy-free").
 */
export function filterAllergenViolations<T extends AllergenFilterCandidate>(
  ideas: T[],
  allergies: string[]
): { safe: T[]; filteredCount: number } {
  if (!allergies.length || !ideas.length) {
    return { safe: ideas, filteredCount: 0 };
  }
  const terms = buildAllergenTerms(allergies);
  if (terms.length === 0) {
    return { safe: ideas, filteredCount: 0 };
  }
  const termEntries = terms.map((term) => ({
    term,
    re: new RegExp(`\\b${escapeRegExp(term)}\\b`, 'i'),
  }));

  const safe: T[] = [];
  let filteredCount = 0;

  for (const idea of ideas) {
    const ingredientCorpus = [
      ...(idea.items ?? []).map((item) => item?.name ?? ''),
      ...(idea.ingredients ?? []).map((ing) => ing?.name ?? ''),
    ]
      .filter(Boolean)
      .join(' | ');

    const descriptiveCorpus = [idea.title ?? '', idea.name ?? '', idea.summary ?? '']
      .filter(Boolean)
      .join(' | ');

    const violated = termEntries.some(({ term, re }) => {
      if (ingredientCorpus && re.test(ingredientCorpus)) return true;
      if (!descriptiveCorpus) return false;
      const scrubbed = stripNegatedAllergenMentions(descriptiveCorpus, term);
      return re.test(scrubbed);
    });

    if (violated) {
      filteredCount += 1;
    } else {
      safe.push(idea);
    }
  }

  return { safe, filteredCount };
}
