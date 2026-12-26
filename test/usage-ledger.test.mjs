import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, it } from 'node:test';

import {
  UsageLedger,
  calculateUsageCost,
  decodeWireFields,
  foldModelFamily,
  projectBytesField,
  projectStringField,
  projectUintField,
} from '../packages/core/dist/main.js';

describe('core/ledger/protobuf: wire decoder and field projectors', () => {
  it('decodes varint (0), fixed64 (1), length-delimited (2), and fixed32 (5) fields', () => {
    const textBytes = new TextEncoder().encode('gemini');
    const fixed64 = new Uint8Array(8);
    new DataView(fixed64.buffer).setBigUint64(0, 123_456_789n, true);
    const fixed32 = new Uint8Array(4);
    new DataView(fixed32.buffer).setUint32(0, 42_000, true);

    // field 1 (wire 0 -> 0x08): 150 (0x96 0x01)
    // field 2 (wire 2 -> 0x12): "gemini"
    // field 3 (wire 1 -> 0x19): fixed64 = 123_456_789
    // field 4 (wire 5 -> 0x25): fixed32 = 42_000
    const buf = new Uint8Array([
      0x08, 0x96, 0x01,
      0x12, textBytes.length, ...textBytes,
      0x19, ...fixed64,
      0x25, ...fixed32,
    ]);

    const fields = decodeWireFields(buf);
    assert.equal(fields.length, 4);
    assert.equal(projectUintField(fields, 1), 150);
    assert.equal(projectStringField(fields, 2), 'gemini');
    assert.deepEqual(projectBytesField(fields, 2), textBytes);
    assert.equal(projectUintField(fields, 3), 123_456_789);
    assert.equal(projectUintField(fields, 4), 42_000);

    // Missing field projections return safe defaults
    assert.equal(projectUintField(fields, 99), 0);
    assert.equal(projectStringField(fields, 99), '');
    assert.equal(projectBytesField(fields, 99), null);
  });

  it('fails closed without throwing on truncated, malformed, or unsupported wire data', () => {
    // Truncated length-delimited field
    assert.deepEqual(decodeWireFields(new Uint8Array([0x12, 0x20, 0x41, 0x42])), []);
    // Truncated varint
    assert.deepEqual(decodeWireFields(new Uint8Array([0x08, 0x80])), []);
    // Truncated fixed64 / fixed32
    assert.deepEqual(decodeWireFields(new Uint8Array([0x19, 0x01, 0x02])), []);
    assert.deepEqual(decodeWireFields(new Uint8Array([0x25, 0x01, 0x02])), []);
    // Unsupported wire type 3 (start group)
    assert.deepEqual(decodeWireFields(new Uint8Array([0x0b, 0x00])), []);
    // Field number 0
    assert.deepEqual(decodeWireFields(new Uint8Array([0x00, 0x01])), []);
  });
});

describe('core/ledger/pricing: model folding and tiered cost calculation', () => {
  it('folds chained thinking suffixes case-insensitively and handles blank input', () => {
    assert.equal(foldModelFamily('gemini-2.5-pro-high-tiered'), 'gemini-2.5-pro');
    assert.equal(foldModelFamily('Claude-Sonnet-4-Max-Thinking'), 'claude-sonnet-4');
    assert.equal(foldModelFamily('   '), 'unknown');
  });

  it('applies >200K tiered rates and computes positive cache savings', () => {
    const tokens = {
      inputUncached: 100_000,
      cacheRead: 900_000,
      cacheWrite: 0,
      outputThinking: 5_000,
      outputReply: 5_000,
    };
    const lowTier = calculateUsageCost('gemini-2.5-pro-medium', tokens, 150_000);
    const highTier = calculateUsageCost('gemini-2.5-pro-high', tokens, 250_000);

    assert.equal(lowTier.matchedModel, 'gemini-2.5-pro');
    assert.equal(highTier.matchedModel, 'gemini-2.5-pro');
    assert.ok(highTier.costUsd > lowTier.costUsd, 'Context >200K must use higher tier pricing');
    assert.ok(lowTier.cacheSavedUsd > 0, 'Cache reads must compute positive savings');
  });

  it('returns zeroed breakdown for unknown models', () => {
    const result = calculateUsageCost(
      'custom-unlisted-model',
      { inputUncached: 1000, cacheRead: 0, cacheWrite: 0, outputThinking: 0, outputReply: 500 },
      1500,
    );
    assert.deepEqual(result, { costUsd: 0, cacheSavedUsd: 0, matchedModel: null });
  });

  it('prices Claude 5.5 and Gemini Hydrogen including cached and thinking tokens', () => {
    const tokens = {
      inputUncached: 1_000_000, cacheRead: 1_000_000, cacheWrite: 1_000_000,
      outputThinking: 100_000, outputReply: 900_000,
    };
    for (const [model, costUsd, cacheSavedUsd] of [
      ['claude-opus-5-5', 29.2, 3.8],
      ['claude-sonnet-5-5', 14.6, 1.9],
      ['gemini-4-hydrogen', 10.575, 1.425],
    ]) {
      const cost = calculateUsageCost(model + '-high', tokens, 250_000, undefined, Date.UTC(2026, 11, 10));
      assert.deepEqual(cost, { matchedModel: model, costUsd, cacheSavedUsd });
    }
    assert.equal(calculateUsageCost('gemini-4-hydrogen', tokens, 100, undefined, Date.UTC(2027, 0, 12)).costUsd, 10.95);
  });

  it('prices Carbon and both Helium IDs at the rate effective when the tokens were used', () => {
    const tokens = {
      inputUncached: 1_000_000, cacheRead: 1_000_000, cacheWrite: 1_000_000,
      outputThinking: 100_000, outputReply: 900_000,
    };
    const price = (model, date) => calculateUsageCost(model, tokens, 250_000, undefined, Date.parse(date));
    assert.deepEqual(price('gemini-4-carbon-high', '2026-12-01'), {
      matchedModel: 'gemini-4-carbon', costUsd: 28.2, cacheSavedUsd: 3.8,
    });
    assert.equal(price('Gemini 4 Carbon', '2026-11-30T23:59:59.999Z').costUsd, 14.1);
    for (const name of ['gemini-4-helium', 'gemini-helium-xhigh', 'Gemini Helium', 'GEMINI_4_HELIUM_HIGH']) {
      assert.deepEqual(price(name, '2027-01-11T23:59:59.999Z'), {
        matchedModel: 'gemini-4-helium', costUsd: 10.575, cacheSavedUsd: 1.425,
      });
      assert.equal(price(name, '2027-01-12').costUsd, 10.95);
    }
    assert.equal(price('gemini-heliumx', '2026-12-24').matchedModel, null);
  });
});

describe('core/ledger/store: UsageLedger', () => {
  const placeholder = {
    trajectoryId: 'pending', executionId: 'gm-0', accountEmail: 'dev@example.com', environment: 'local',
    rawModel: 'Gemini Helium (Low)', timestampMs: Date.UTC(2026, 11, 24), contextTokens: 42_000,
    tokens: { inputUncached: 0, cacheRead: 0, cacheWrite: 0, outputThinking: 0, outputReply: 0 },
    durationMs: 0, ttftMs: 0,
  };

  it('does not claim an execution ID for a context-only sample, regardless of model or index', (t) => {
    const ledger = new UsageLedger(':memory:');
    t.after(() => ledger.close());
    assert.equal(ledger.record(placeholder), false);
    assert.equal(ledger.record({ ...placeholder, executionId: 'other', rawModel: 'custom', ttftMs: undefined }), false);
    assert.deepEqual(ledger.summarize().models, []);
    const input = { ...placeholder, tokens: { ...placeholder.tokens, inputUncached: 1000 } };
    assert.equal(ledger.record(input), true);
    assert.equal(ledger.record(input), false);
    assert.equal(ledger.record({ ...input, executionId: 'other', rawModel: 'gemini-4-helium' }), true);
    const summary = ledger.summarize();
    assert.deepEqual(summary.models.map(m => [m.model, m.requests, m.totalTokens]), [['gemini-4-helium', 2, 2000]]);
    assert.equal(summary.estimatedCostUsd, 0.003);
    assert.equal(ledger.summarize({ foldThinkingLevels: false }).models.length, 2);
  });

  it('retains any individual token counter or timing signal, even when the cost is zero', (t) => {
    const ledger = new UsageLedger(':memory:');
    t.after(() => ledger.close());
    for (const key of Object.keys(placeholder.tokens)) {
      assert.equal(ledger.record({ ...placeholder, executionId: key, tokens: { ...placeholder.tokens, [key]: 1 } }), true);
    }
    for (const key of ['durationMs', 'ttftMs']) {
      assert.equal(ledger.record({ ...placeholder, executionId: key, [key]: 1 }), true);
    }
    assert.equal(ledger.summarize().totalRequests, 7);
    assert.equal(ledger.summarize().totalTokens, 5);
  });

  it('fills in tokens once when timing arrives first for the same execution', (t) => {
    const ledger = new UsageLedger(':memory:');
    t.after(() => ledger.close());
    const timed = { ...placeholder, ttftMs: 120 };
    const completed = { ...placeholder, tokens: { ...placeholder.tokens, inputUncached: 48_000 } };
    assert.equal(ledger.record(placeholder), false);
    assert.equal(ledger.record(timed), true);
    assert.equal(ledger.record(timed), false);
    assert.equal(ledger.summarize().totalRequests, 1);
    assert.equal(ledger.record(completed), true);
    assert.equal(ledger.record(completed), false);
    assert.equal(ledger.record(timed), false);
    const summary = ledger.summarize();
    assert.equal(summary.totalRequests, 1);
    assert.equal(summary.totalTokens, 48_000);
    assert.equal(summary.estimatedCostUsd, 0.072);
  });

  it('excludes legacy placeholders from all totals and only fills them with a real observation of the same turn', (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'orbit-context-only-'));
    const file = path.join(dir, 'ledger.sqlite');
    const ledger = new UsageLedger(file);
    const db = new DatabaseSync(file);
    t.after(() => {
      db.close();
      ledger.close();
      fs.rmSync(dir, { recursive: true, force: true });
    });
    for (const id of ['pending', 'empty', 'billed']) {
      ledger.record({ ...placeholder, trajectoryId: id, durationMs: 1 });
    }
    db.exec(`UPDATE usage_events SET duration_ms = 0, folded_model = lower(raw_model),
      ttft_ms = CASE WHEN trajectory_id = 'empty' THEN NULL ELSE 0 END,
      cost_usd = CASE WHEN trajectory_id = 'billed' THEN 1 ELSE 0 END`);
    const rows = () => db.prepare('SELECT * FROM usage_events ORDER BY id').all();
    const before = rows();
    assert.equal(ledger.summarize().totalRequests, 1);
    assert.equal(ledger.summarize().estimatedCostUsd, 1);
    assert.equal(ledger.summarize({ foldThinkingLevels: false }).heatmap[0].requests, 1);
    assert.deepEqual(rows(), before);
    const completed = {
      ...placeholder, rawModel: 'gemini-4-helium', environment: 'ssh', sshHost: 'host',
      timestampMs: Date.UTC(2026, 11, 25), tokens: { ...placeholder.tokens, cacheRead: 100_000 },
    };
    assert.equal(ledger.record({ ...placeholder, durationMs: 200, ttftMs: 80 }), true);
    assert.equal(ledger.record(completed), true);
    assert.equal(ledger.record({ ...completed, trajectoryId: 'billed' }), false);
    assert.equal(ledger.record({ ...completed, durationMs: 100 }), false);
    const summary = ledger.summarize({ environment: 'ssh', sinceMs: completed.timestampMs });
    assert.equal(summary.totalRequests, 1);
    assert.equal(summary.sshTokens, 100_000);
    assert.equal(summary.cacheSavedUsd, 0.1425);
    assert.deepEqual(summary.heatmap, [{ date: '2026-12-25', tokens: 100_000, requests: 1, costUsd: 0.0075 }]);
    assert.equal(rows()[0].id, before[0].id);
    assert.equal(rows()[0].duration_ms, 200);
    assert.equal(rows()[0].ttft_ms, 80);
    assert.deepEqual(rows().slice(1), before.slice(1));
  });

  it('corrects only legacy Carbon estimates and missing Helium costs in filtered summaries', (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'orbit-usage-gemini-'));
    const file = path.join(dir, 'ledger.sqlite');
    const ledger = new UsageLedger(file);
    const db = new DatabaseSync(file);
    t.after(() => {
      db.close();
      ledger.close();
      fs.rmSync(dir, { recursive: true, force: true });
    });
    for (const rawModel of ['gemini-4-carbon-high', 'gemini-4-carbon-low', 'gemini-4-helium', 'gemini-helium']) {
      ledger.record({
        trajectoryId: 't', executionId: rawModel, accountEmail: 'a@example.com',
        environment: rawModel.endsWith('low') ? 'ssh' : 'local',
        rawModel, timestampMs: Date.UTC(2026, 11, 24), contextTokens: 20_000, durationMs: 10,
        tokens: { inputUncached: 10_000, cacheRead: 10_000, cacheWrite: 0, outputThinking: 0, outputReply: 0 },
      });
    }
    db.exec(`
      UPDATE usage_events SET cost_usd = 0.00375, cache_saved_usd = 0.00225 WHERE raw_model = 'gemini-4-carbon-high';
      UPDATE usage_events SET cost_usd = 1, cache_saved_usd = 0.2 WHERE raw_model = 'gemini-4-carbon-low';
      UPDATE usage_events SET cost_usd = 0, cache_saved_usd = 0, folded_model = raw_model WHERE raw_model LIKE '%helium';
    `);
    const snapshot = () => db.prepare('SELECT * FROM usage_events ORDER BY id').all();
    const before = snapshot();
    const summary = ledger.summarize({ environment: 'local' });
    assert.equal(summary.estimatedCostUsd, 0.0735);
    assert.equal(summary.cacheSavedUsd, 0.0665);
    assert.equal(summary.heatmap[0].costUsd, summary.estimatedCostUsd);
    assert.equal(summary.models.find(m => m.model === 'gemini-4-carbon').estimatedCostUsd, 0.042);
    assert.equal(summary.models.find(m => m.model === 'gemini-4-helium').requests, 2);
    assert.equal(ledger.summarize({ foldThinkingLevels: false }).models.length, 4);
    assert.equal(ledger.summarize({ environment: 'ssh' }).estimatedCostUsd, 1);
    assert.deepEqual(snapshot(), before);
  });

  it('recalculates historical zeroes for summaries without rewriting the original ledger', (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'orbit-usage-history-'));
    const file = path.join(dir, 'ledger.sqlite');
    const ledger = new UsageLedger(file);
    for (const rawModel of ['claude-opus-5-5-high', 'gemini-4-hydrogen', 'unknown']) {
      ledger.record({
        trajectoryId: 't', executionId: rawModel, accountEmail: 'a@example.com', environment: 'local',
        rawModel, timestampMs: Date.UTC(2026, 11, 10), contextTokens: 2000, durationMs: 10,
        tokens: { inputUncached: 1000, cacheRead: 1000, cacheWrite: 0, outputThinking: 0, outputReply: 0 },
      });
    }
    const db = new DatabaseSync(file);
    t.after(() => {
      db.close();
      ledger.close();
      fs.rmSync(dir, { recursive: true, force: true });
    });
    db.exec("UPDATE usage_events SET cost_usd = CASE WHEN raw_model = 'gemini-4-hydrogen' THEN 1 ELSE 0 END, cache_saved_usd = 0");
    const summary = ledger.summarize();
    assert.equal(summary.totalRequests, 3);
    assert.equal(summary.estimatedCostUsd, 1.0042);
    assert.equal(summary.cacheSavedUsd, 0.0038);
    assert.equal(summary.heatmap[0].costUsd, 1.0042);
    assert.equal(summary.models.find(m => m.model === 'claude-opus-5-5').estimatedCostUsd, 0.0042);
    assert.equal(db.prepare('SELECT sum(cost_usd) AS total FROM usage_events').get().total, 1);
  });

  it('deduplicates BTW fork-clones and supports orthogonal environment, account, time, and folding filters', () => {
    const ledger = new UsageLedger(':memory:');
    try {
      const t1 = Date.parse('2026-11-25T10:00:00Z');
      const t2 = Date.parse('2026-11-26T10:00:00Z');
      const baseTokens = {
        inputUncached: 10_000,
        cacheRead: 90_000,
        cacheWrite: 5_000,
        outputThinking: 2_000,
        outputReply: 3_000,
      };

      const rec1 = {
        trajectoryId: 'traj-1',
        executionId: 'exec-1',
        accountEmail: 'alice@example.com',
        environment: 'local',
        rawModel: 'gemini-2.5-pro-high',
        timestampMs: t1,
        contextTokens: 120_000,
        tokens: baseTokens,
        durationMs: 4200,
      };

      assert.equal(ledger.record(rec1), true);
      assert.equal(ledger.record(rec1), false, 'Duplicate (trajectoryId, executionId) must be ignored');

      assert.equal(
        ledger.record({
          ...rec1,
          trajectoryId: 'traj-ssh-1',
          executionId: 'exec-2',
          accountEmail: 'bob@example.com',
          environment: 'ssh',
          sshHost: 'gpu-box-1',
          rawModel: 'gemini-2.5-pro-low',
          timestampMs: t2,
        }),
        true,
      );

      // Folded summary across all records
      const all = ledger.summarize({ foldThinkingLevels: true });
      assert.equal(all.totalRequests, 2);
      assert.equal(all.models.length, 1);
      assert.equal(all.models[0].model, 'gemini-2.5-pro');
      assert.equal(all.localTokens, 110_000);
      assert.equal(all.sshTokens, 110_000);
      assert.equal(all.cacheHitRate, 0.9);
      assert.deepEqual(
        all.heatmap.map((d) => d.date),
        ['2026-11-25', '2026-11-26'],
      );

      // Unfolded summary separates raw thinking levels
      const unfolded = ledger.summarize({ foldThinkingLevels: false });
      assert.equal(unfolded.models.length, 2);

      // Orthogonal filters: environment, accountEmail, sinceMs
      const sshOnly = ledger.summarize({ environment: 'ssh' });
      assert.equal(sshOnly.totalRequests, 1);
      assert.equal(sshOnly.localTokens, 0);
      assert.equal(sshOnly.sshTokens, 110_000);

      const aliceOnly = ledger.summarize({ accountEmail: 'alice@example.com' });
      assert.equal(aliceOnly.totalRequests, 1);
      assert.equal(aliceOnly.localTokens, 110_000);

      const recentOnly = ledger.summarize({ sinceMs: t2 });
      assert.equal(recentOnly.totalRequests, 1);
      assert.equal(recentOnly.heatmap[0].date, '2026-11-26');
    } finally {
      ledger.close();
    }
  });

  it('checkpoints WAL cleanly on file-backed usage databases without losing deduplication', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'antigravity-orbit-ledger-'));
    const dbPath = path.join(tmpDir, 'usage.sqlite');
    const ledger = new UsageLedger(dbPath);
    try {
      const inserted = ledger.record({
        trajectoryId: 'traj-wal',
        executionId: 'exec-1',
        accountEmail: 'wal@example.com',
        environment: 'local',
        rawModel: 'gemini-2.5-pro-high',
        timestampMs: Date.parse('2026-11-26T10:00:00Z'),
        contextTokens: 50_000,
        tokens: {
          inputUncached: 1_000,
          cacheRead: 9_000,
          cacheWrite: 0,
          outputThinking: 500,
          outputReply: 500,
        },
        durationMs: 2000,
      });
      assert.equal(inserted, true);
      ledger.checkpoint();
      assert.equal(ledger.summarize().totalRequests, 1);
    } finally {
      ledger.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
