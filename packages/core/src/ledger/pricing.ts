import type { ModelPricingEntry, PricingTier, TokenUsageTuple } from '@antigravity-orbit/shared';

const THINKING_LEVEL = '(?:low|medium|med|high|xhigh|max|minimal|tiered|thinking)';
const THINKING_SUFFIX_RE = new RegExp(String.raw`(?:[ _-]${THINKING_LEVEL}|[-_]?\(\s*${THINKING_LEVEL}\s*\))$`);

export function foldModelFamily(rawModel: string): string {
  return resolveFamily(rawModel, MODEL_FAMILIES) ?? rawModel.trim().toLowerCase();
}

function resolveFamily(rawModel: string, families: ReadonlyMap<string, string | null>): string | null {
  let current = rawModel.trim().toLowerCase();
  let id = current.replace(/[\s_]+/g, '-');
  // A catalog ID can itself end with an effort word (e.g. "Max").
  while (!families.has(id) && THINKING_SUFFIX_RE.test(current)) {
    current = current.replace(THINKING_SUFFIX_RE, '').trimEnd();
    id = current.replace(/[\s_]+/g, '-');
  }
  if (!current) return 'unknown';
  // Prefer the longest matching ID and preserve variant suffixes (e.g. "-preview").
  for (let end = id.length; end > 0; end = id.lastIndexOf('-', end - 1)) {
    const prefix = id.slice(0, end);
    const family = families.get(prefix);
    if (family !== undefined) return family === null ? null : family + id.slice(end);
  }
  return current;
}

// Only used to identify estimates persisted by Orbit through v0.1.9.
export const LEGACY_CARBON_PRICING: readonly ModelPricingEntry[] = [{
  baseModel: 'gemini-4-carbon',
  effectiveFrom: '2026-06-01',
  tiers: [{
    upToTokens: null, inputPerMillion: 0.3, cacheReadPerMillion: 0.075,
    cacheWritePerMillion: 0.3, outputPerMillion: 1.2,
  }],
}];

export const DEFAULT_PRICING_CATALOG: readonly ModelPricingEntry[] = [
  // Standard global API estimates. Cache writes use the 5-minute price on Claude.
  // https://platform.claude.com/docs/en/about-claude/pricing
  {
    baseModel: 'claude-opus-5-5',
    effectiveFrom: '2026-09-22',
    tiers: [{
      upToTokens: null, inputPerMillion: 4, cacheReadPerMillion: 0.20,
      cacheWritePerMillion: 5, outputPerMillion: 20,
    }],
  },
  {
    baseModel: 'claude-sonnet-5-5',
    effectiveFrom: '2026-09-28',
    tiers: [{
      upToTokens: null, inputPerMillion: 2, cacheReadPerMillion: 0.10,
      cacheWritePerMillion: 2.5, outputPerMillion: 10,
    }],
  },
  // https://cloud.google.com/model-garden/pricing
  // Until the separate cache-write price takes effect, count writes as input.
  {
    baseModel: 'gemini-4-helium',
    effectiveFrom: '2026-12-18',
    tiers: [{
      upToTokens: null, inputPerMillion: 1.5, cacheReadPerMillion: 0.075,
      cacheWritePerMillion: 1.5, outputPerMillion: 7.5,
    }],
  },
  {
    baseModel: 'gemini-4-helium',
    effectiveFrom: '2027-01-12',
    tiers: [{
      upToTokens: null, inputPerMillion: 1.5, cacheReadPerMillion: 0.075,
      cacheWritePerMillion: 1.875, outputPerMillion: 7.5,
    }],
  },
  {
    baseModel: 'gemini-4-hydrogen',
    effectiveFrom: '2026-11-12',
    tiers: [{
      upToTokens: null, inputPerMillion: 1.5, cacheReadPerMillion: 0.075,
      cacheWritePerMillion: 1.5, outputPerMillion: 7.5,
    }],
  },
  {
    baseModel: 'gemini-4-hydrogen',
    effectiveFrom: '2027-01-12',
    tiers: [{
      upToTokens: null, inputPerMillion: 1.5, cacheReadPerMillion: 0.075,
      cacheWritePerMillion: 1.875, outputPerMillion: 7.5,
    }],
  },
  {
    baseModel: 'gemini-4-neon',
    effectiveFrom: '2026-06-01',
    tiers: [
      {
        upToTokens: 200_000,
        inputPerMillion: 1.5,
        cacheReadPerMillion: 0.375,
        cacheWritePerMillion: 1.5,
        outputPerMillion: 12.0,
      },
      {
        upToTokens: null,
        inputPerMillion: 3.0,
        cacheReadPerMillion: 0.75,
        cacheWritePerMillion: 3.0,
        outputPerMillion: 18.0,
      },
    ],
  },
  // Global introductory pricing through November 30. No separate Carbon
  // write rate is listed, so cache writes use the input price.
  {
    baseModel: 'gemini-4-carbon',
    effectiveFrom: '2026-11-10',
    tiers: [{
      upToTokens: null, inputPerMillion: 2, cacheReadPerMillion: 0.10,
      cacheWritePerMillion: 2, outputPerMillion: 10,
    }],
  },
  {
    baseModel: 'gemini-4-carbon',
    effectiveFrom: '2026-12-01',
    tiers: [{
      upToTokens: null, inputPerMillion: 4, cacheReadPerMillion: 0.20,
      cacheWritePerMillion: 4, outputPerMillion: 20,
    }],
  },
  {
    baseModel: 'gemini-4-argon',
    effectiveFrom: '2026-06-01',
    tiers: [
      {
        upToTokens: null,
        inputPerMillion: 5.0,
        cacheReadPerMillion: 1.25,
        cacheWritePerMillion: 5.0,
        outputPerMillion: 25.0,
      },
    ],
  },
  {
    baseModel: 'gemini-2.5-pro',
    effectiveFrom: '2025-04-01',
    tiers: [
      {
        upToTokens: 200_000,
        inputPerMillion: 1.25,
        cacheReadPerMillion: 0.3125,
        cacheWritePerMillion: 1.25,
        outputPerMillion: 10.0,
      },
      {
        upToTokens: null,
        inputPerMillion: 2.5,
        cacheReadPerMillion: 0.625,
        cacheWritePerMillion: 2.5,
        outputPerMillion: 15.0,
      },
    ],
  },
  {
    baseModel: 'gemini-2.5-flash',
    effectiveFrom: '2025-04-01',
    tiers: [
      {
        upToTokens: null,
        inputPerMillion: 0.15,
        cacheReadPerMillion: 0.0375,
        cacheWritePerMillion: 0.15,
        outputPerMillion: 0.6,
      },
    ],
  },
  {
    baseModel: 'claude-sonnet-4',
    effectiveFrom: '2025-05-01',
    tiers: [
      {
        upToTokens: 200_000,
        inputPerMillion: 3.0,
        cacheReadPerMillion: 0.3,
        cacheWritePerMillion: 3.75,
        outputPerMillion: 15.0,
      },
      {
        upToTokens: null,
        inputPerMillion: 6.0,
        cacheReadPerMillion: 0.6,
        cacheWritePerMillion: 7.5,
        outputPerMillion: 22.5,
      },
    ],
  },
  {
    baseModel: 'claude-opus-4',
    effectiveFrom: '2025-05-01',
    tiers: [
      {
        upToTokens: null,
        inputPerMillion: 15.0,
        cacheReadPerMillion: 1.5,
        cacheWritePerMillion: 18.75,
        outputPerMillion: 75.0,
      },
    ],
  },
];

// Display names can omit the generation between provider and family, or
// show a dotted version. Only use aliases that resolve to one catalog ID.
function indexFamilies(catalog: readonly ModelPricingEntry[]) {
  const ids = new Set(catalog.map(item => item.baseModel));
  const families = new Map<string, string | null>();
  for (const id of ids) {
    families.set(id, id);
    const shorthand = id.replace(/^([^-]+)-\d+-(?=[a-z])/, '$1-');
    const dotted = id.replace(/(\d)-(\d)/, '$1.$2');
    for (const alias of [shorthand, dotted]) {
      if (ids.has(alias)) continue;
      families.set(alias, families.has(alias) ? null : id);
    }
  }
  return families;
}
const MODEL_FAMILIES = indexFamilies(DEFAULT_PRICING_CATALOG);
const LEGACY_FAMILIES = indexFamilies(LEGACY_CARBON_PRICING);

export interface CostBreakdown {
  readonly costUsd: number;
  readonly cacheSavedUsd: number;
  readonly matchedModel: string | null;
}

function selectTier(tiers: readonly PricingTier[], contextTokens: number): PricingTier | null {
  for (const tier of tiers) {
    if (tier.upToTokens === null || contextTokens <= tier.upToTokens) {
      return tier;
    }
  }
  return tiers.at(-1) ?? null;
}

export function calculateUsageCost(
  rawModel: string,
  tokens: TokenUsageTuple,
  contextTokens: number,
  catalog: readonly ModelPricingEntry[] = DEFAULT_PRICING_CATALOG,
  timestampMs = Date.now(),
): CostBreakdown {
  const families = catalog === DEFAULT_PRICING_CATALOG ? MODEL_FAMILIES
    : catalog === LEGACY_CARBON_PRICING ? LEGACY_FAMILIES : indexFamilies(catalog);
  const folded = resolveFamily(rawModel, families)?.replace(/[ _]+/g, '-');
  if (!folded) return { costUsd: 0, cacheSavedUsd: 0, matchedModel: null };
  // Use the earliest known estimate for records predating the catalog.
  let entry: ModelPricingEntry | undefined;
  for (const item of catalog) {
    if (folded !== item.baseModel && !folded.startsWith(`${item.baseModel}-`)) continue;
    if (!entry || item.baseModel.length > entry.baseModel.length) {
      entry = item;
    } else if (item.baseModel === entry.baseModel) {
      const current = Date.parse(entry.effectiveFrom);
      const next = Date.parse(item.effectiveFrom);
      if (current > timestampMs ? next < current : next > current && next <= timestampMs) entry = item;
    }
  }
  if (!entry) {
    return { costUsd: 0, cacheSavedUsd: 0, matchedModel: null };
  }

  const tier = selectTier(entry.tiers, contextTokens);
  if (!tier) {
    return { costUsd: 0, cacheSavedUsd: 0, matchedModel: null };
  }

  const perM = 1_000_000;
  const outputTotal = tokens.outputThinking + tokens.outputReply;
  const costUsd =
    (tokens.inputUncached / perM) * tier.inputPerMillion +
    (tokens.cacheRead / perM) * tier.cacheReadPerMillion +
    (tokens.cacheWrite / perM) * tier.cacheWritePerMillion +
    (outputTotal / perM) * tier.outputPerMillion;

  const uncachedEquivalentForReads = (tokens.cacheRead / perM) * tier.inputPerMillion;
  const actualReadCost = (tokens.cacheRead / perM) * tier.cacheReadPerMillion;
  const cacheSavedUsd = Math.max(0, uncachedEquivalentForReads - actualReadCost);

  return {
    costUsd: Number(costUsd.toFixed(6)),
    cacheSavedUsd: Number(cacheSavedUsd.toFixed(6)),
    matchedModel: entry.baseModel,
  };
}
