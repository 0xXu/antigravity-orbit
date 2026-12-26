import type { ModelPricingEntry, PricingTier, TokenUsageTuple } from '@antigravity-orbit/shared';

const THINKING_SUFFIX_RE = /-(?:low|medium|med|high|xhigh|max|minimal|tiered|thinking)$/i;

export function foldModelFamily(rawModel: string): string {
  const trimmed = rawModel.trim().toLowerCase();
  if (!trimmed) return 'unknown';
  // Desktop and the public API use different IDs for the same model.
  let current = trimmed;
  if (/^gemini[ _-]+(?:4[ _-]+(?:helium|carbon)|helium)(?=$|[ _-])/.test(trimmed)) {
    current = trimmed.replace(/[ _]+/g, '-').replace(/^gemini-helium/, 'gemini-4-helium');
  }
  while (THINKING_SUFFIX_RE.test(current)) {
    current = current.replace(THINKING_SUFFIX_RE, '');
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
  const folded = foldModelFamily(rawModel).replace(/[ _]+/g, '-').replace(/^(claude-(?:opus|sonnet)-5)\.5\b/, '$1-5');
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
