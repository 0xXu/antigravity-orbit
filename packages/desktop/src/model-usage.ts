import type { ModelUsageAggregate } from '@antigravity-orbit/shared';

export const MODEL_SORT_OPTIONS = [
  { id: 'totalTokens', label: 'Token 总量' },
  { id: 'estimatedCostUsd', label: '等效费用' },
  { id: 'cacheSavedUsd', label: '缓存节省' },
  { id: 'requests', label: '调用次数' },
] as const;

export type ModelSort = (typeof MODEL_SORT_OPTIONS)[number]['id'];

export function rankModelUsage(models: readonly ModelUsageAggregate[], metric: ModelSort) {
  // Stable sorting keeps the ledger's Token order for equal values.
  const sorted = [...models].sort((a, b) => b[metric] - a[metric]);
  const max = sorted[0]?.[metric] ?? 0;
  return sorted.map((entry) => ({
    entry,
    percent: max > 0 ? (entry[metric] / max) * 100 : 0,
  }));
}
