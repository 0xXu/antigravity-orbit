import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { rankModelUsage } from '../packages/desktop/src/model-usage.ts';

describe('desktop/model-usage: model family ranking', () => {
  const models = Object.freeze([
    { model: 'A', totalTokens: 4000, estimatedCostUsd: 0.002, cacheSavedUsd: 0, requests: 2 },
    { model: 'B', totalTokens: 2000, estimatedCostUsd: 0.008, cacheSavedUsd: 0.001, requests: 1 },
    { model: 'C', totalTokens: 1000, estimatedCostUsd: 0.004, cacheSavedUsd: 0.004, requests: 4 },
    { model: 'D', totalTokens: 40, estimatedCostUsd: 0, cacheSavedUsd: 0.002, requests: 8 },
  ]);

  it('ranks by each metric and scales bars to the leader without mutating the summary', () => {
    const shuffled = Object.freeze([models[2], models[0], models[3], models[1]]);
    for (const [metric, order, widths] of [
      ['totalTokens', 'ABCD', [100, 50, 25, 1]],
      ['estimatedCostUsd', 'BCAD', [100, 50, 25, 0]],
      ['cacheSavedUsd', 'CDBA', [100, 50, 25, 0]],
      ['requests', 'DCAB', [100, 50, 25, 12.5]],
    ]) {
      const rows = rankModelUsage(shuffled, metric);
      assert.equal(rows.map(({ entry }) => entry.model).join(''), order);
      assert.deepEqual(rows.map(({ percent }) => percent), widths);
    }
  });

  it('rescales to the filtered summary and handles empty data, ties and zero savings', () => {
    const filtered = rankModelUsage(models.slice(0, 2), 'cacheSavedUsd');
    assert.deepEqual(filtered.map(({ percent }) => percent), [100, 0]);
    assert.deepEqual(rankModelUsage([], 'totalTokens'), []);
    const noSavings = models.map((m) => ({ ...m, cacheSavedUsd: 0 }));
    assert.deepEqual(rankModelUsage(noSavings, 'cacheSavedUsd'), noSavings.map((entry) => ({ entry, percent: 0 })));
  });
});
