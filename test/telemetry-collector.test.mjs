import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { runInNewContext } from 'node:vm';

import {
  UsageLedger,
  buildLiveTelemetryProbeExpression,
  buildQuotaAndHudFromProbe,
  formatResetCountdown,
  inferModelFamily,
  inferQuotaGroupFamily,
  inferQuotaStatus,
  isAntigravityMainProcess,
} from '../packages/core/dist/main.js';

async function probeRenderer(...values) {
  return probeRendererAt('/', ...values);
}

async function probeRendererAt(pathname, ...values) {
  const tree = values.reduceRight((child, value) => ({ memoizedProps: { value }, child }), null);
  const result = await runInNewContext(buildLiveTelemetryProbeExpression(), {
    document: {
      getElementById: () => ({ __reactContainer$test: tree }),
      querySelector: () => null,
    },
    location: { pathname },
  });
  return JSON.parse(result);
}

describe('core/telemetry: Antigravity quota providers', () => {
  const nowMs = Date.parse('2026-12-10T12:00:00Z');
  const ls = {
    getUserStatus: () => ({
      userStatus: {
        cascadeModelConfigData: {
          clientModelConfigs: [{ label: 'Gemini 4 Neon', quotaInfo: { remainingFraction: 0.95 } }],
        },
      },
    }),
    getCascadeTrajectory: () => ({}),
  };
  const groups = [
    {
      displayName: 'Gemini models',
      buckets: [
        {
          window: '5h',
          remaining: { case: 'remainingFraction', value: 0.95 },
          resetTime: { seconds: BigInt(nowMs / 1000 + 3600) },
        },
        {
          bucketId: 'gemini-weekly',
          remaining: { case: 'remainingFraction', value: 0.67 },
          resetTime: '2026-12-13T12:00:00Z',
        },
      ],
    },
    {
      displayName: 'Claude and GPT models',
      buckets: [
        { displayName: '5-hour limit', remainingFraction: 0.98, resetTimeMs: nowMs + 7200000 },
        { window: 'weekly', remainingFraction: 0.99, resetTime: { seconds: 1e30 } },
      ],
    },
  ];

  it('collects both windows from the usage panel service even after finding LS and AgentManager', async () => {
    const calls = [];
    const cloudCodeService = {
      retrieveUserQuotaSummary: async (forceRefresh) => {
        calls.push(forceRefresh);
        return { response: { groups, unrelated: 'never export' } };
      },
    };
    const probe = await probeRenderer(ls, { peek() {}, getAgentStates() {} }, { core: { cloudCodeService } });
    assert.deepEqual(calls, [false]);
    assert.equal(JSON.stringify(probe).includes('never export'), false);
    const { hud, accountQuota } = buildQuotaAndHudFromProbe(probe, { environment: 'local', nowMs });
    assert.deepEqual(hud.quotas.map((q) => [q.provider, q.window5hFraction, q.weeklyFraction]), [
      ['gemini', 0.95, 0.67],
      ['claude', 0.98, 0.99],
    ]);
    assert.equal(hud.quotas[0].window5hResetText, '1h 0m');
    assert.equal(hud.quotas[0].weeklyResetText, '3d 0h');
    assert.equal(hud.quotas[1].window5hResetText, '2h 0m');
    assert.equal(hud.quotas[1].weeklyResetText, null);
    assert.equal(accountQuota.models[0].effectiveRemainingFraction, 0.67);
  });

  it('falls through empty or unavailable responses to the wrapped GetUserQuotaSummary reply', async () => {
    const cloudCodeService = { retrieveUserQuotaSummary: async () => { throw Error('unavailable'); } };
    const probe = await probeRenderer(
      {
        ...ls,
        retrieveUserQuotaSummary: () => ({ response: { groups: [null, { buckets: [null, {}] }] } }),
        getUserQuotaSummary: () => ({ summary: { response: { groups } } }),
      },
      { core: { cloudCodeService } },
    );
    assert.equal(probe.quotaGroups.length, 2);
    assert.equal(probe.modelConfigs[0].remainingFraction, 0.95);
  });

  it('keeps exhausted windows at zero and leaves non-fractional amounts unknown on the legacy LS path', async () => {
    const probe = await probeRenderer({
      ...ls,
      retrieveUserQuotaSummary: () => ({
        groups: [{
          displayName: 'Third-party models',
          buckets: [
            { window: '5h', remaining: { case: 'remainingFraction', value: 0 } },
            { window: 'weekly', remaining: { case: 'remainingAmount', value: 100n } },
          ],
        }],
      }),
    });
    const { hud } = buildQuotaAndHudFromProbe(probe, { environment: 'local', nowMs });
    assert.equal(hud.quotas[0].provider, 'claude');
    assert.equal(hud.quotas[0].window5hFraction, 0);
    assert.equal(hud.quotas[0].weeklyFraction, null);
    assert.equal(hud.quotas[0].status, 'low');
  });

  it('uses only recent, successful, unscoped usage data when live reads fail', async () => {
    const probeWithCache = (entry) => probeRenderer(ls, {
      store: { getState: () => ({ modelQuotaApi: { queries: { all: entry } } }) },
    });
    const entry = { status: 'fulfilled', fulfilledTimeStamp: Date.now(), data: { groups } };
    assert.equal((await probeWithCache(entry)).quotaGroups.length, 2);
    for (const stale of [
      { ...entry, status: 'rejected' },
      { ...entry, fulfilledTimeStamp: 1 },
      { ...entry, data: { groups, readFailed: true } },
      undefined,
    ]) {
      const probe = await probeWithCache(stale);
      const { hud } = buildQuotaAndHudFromProbe(probe, { environment: 'local', nowMs });
      assert.equal(hud.quotas, undefined);
      assert.equal(probe.modelConfigs.length, 1);
    }
  });
});

describe('core/telemetry: collector normalization and UsageLedger ingestion', () => {
  it('formats reset countdowns and infers quota status & model families accurately', () => {
    const now = Date.parse('2026-11-26T12:00:00Z');
    assert.equal(formatResetCountdown('2026-11-26T12:00:30Z', now), '<1m');
    assert.equal(formatResetCountdown('2026-11-26T12:45:00Z', now), '45m');
    assert.equal(formatResetCountdown('2026-11-26T15:30:00Z', now), '3h 30m');
    assert.equal(formatResetCountdown('2026-11-28T16:00:00Z', now), '2d 4h');
    assert.equal(formatResetCountdown(null, now), null);

    assert.equal(inferQuotaStatus(0.8), 'abundant');
    assert.equal(inferQuotaStatus(0.35), 'moderate');
    assert.equal(inferQuotaStatus(0.1), 'low');
    assert.equal(inferQuotaStatus(null), 'unknown');

    assert.equal(inferModelFamily('Gemini 4 Neon (High)'), 'gemini');
    assert.equal(inferModelFamily('Claude and GPT models'), 'claude');
    assert.equal(inferModelFamily('Gemini 4 Argon'), 'argon');
  });

  it('transforms a live Antigravity probe into fused quotas, HUD metrics, and deduplicated SQLite ledger rows', () => {
    const now = Date.parse('2026-11-26T12:00:00Z');
    const ledger = new UsageLedger(':memory:');
    try {
      const probe = {
        email: 'dev@example.com',
        name: 'Dev User',
        activeCid: '74b3ede6-5cbb-4d23-a687-aa5ee776bb1c',
        activity: 'thinking',
        activeSubagents: 2,
        activeSubagentNames: ['Researcher', 'Reviewer'],
        contextUsed: 420_000,
        contextLimit: 512_000,
        contextEstimated: false,
        compactionCount: 1,
        modelConfigs: [
          {
            label: 'Gemini 4 Neon (High)',
            modelId: 'gemini-4-neon-high',
            remainingFraction: 0.93,
            resetIso: '2026-11-26T17:00:00Z',
          },
        ],
        quotaGroups: [
          {
            displayName: 'Gemini Models',
            buckets: [
              { displayName: 'Five Hour Limit', window: '5h', remainingFraction: 0.97, resetIso: '2026-11-26T17:00:00Z' },
              { displayName: 'Weekly Limit', window: 'weekly', remainingFraction: 0.78, resetIso: '2026-12-03T12:00:00Z' },
            ],
          },
          {
            displayName: 'Claude and GPT models',
            buckets: [
              { displayName: 'Five Hour Limit', window: '5h', remainingFraction: 1, resetIso: null },
              { displayName: 'Weekly Limit', window: 'weekly', remainingFraction: 1, resetIso: null },
            ],
          },
        ],
        generatorUsages: [
          {
            index: 0,
            model: 'gemini-4-neon-high',
            inputUncached: 10_000,
            cacheRead: 90_000,
            cacheWrite: 0,
            outputThinking: 500,
            outputReply: 500,
            ttftMs: 420,
            durationMs: 10_000,
            timestampMs: now - 5_000,
            contextTokens: 100_000,
          },
        ],
      };

      const { accountQuota, hud } = buildQuotaAndHudFromProbe(probe, {
        environment: 'local',
        ledger,
        nowMs: now,
      });

      assert.ok(accountQuota);
      assert.equal(accountQuota.accountEmail, 'dev@example.com');
      // Effective fraction is min(own=0.93, 5h=0.97, weekly=0.78) = 0.78
      assert.equal(accountQuota.models[0].effectiveRemainingFraction, 0.78);
      assert.equal(accountQuota.recommendedScore, 78);

      assert.equal(hud.turns, 1);
      assert.equal(hud.avgTps, 100);
      assert.equal(hud.ttftMs, 420);
      assert.equal(hud.cacheHitRate, 0.9);
      assert.equal(hud.contextUsed, 420_000);
      assert.equal(hud.compactionCount, 1);
      assert.equal(hud.activeSubagents, 2);
      assert.equal(hud.quotas?.length, 2);
      assert.equal(hud.quotas?.[0].window5hResetText, '5h 0m');
      assert.equal(hud.quotas?.[0].weeklyResetText, '7d 0h');

      // Re-processing the same probe deduplicates SQLite ledger rows
      buildQuotaAndHudFromProbe(probe, { environment: 'local', ledger, nowMs: now });
      const summary = ledger.summarize({ foldThinkingLevels: true });
      assert.equal(summary.totalRequests, 1);
      assert.equal(summary.models[0].model, 'gemini-4-neon');
      assert.ok(summary.estimatedCostUsd > 0);
    } finally {
      ledger.close();
    }
  });

  it('classifies unified Gemini quota pools mentioning Argon in description as gemini while preserving dedicated Argon pools', () => {
    const unifiedGeminiPool = {
      id: 'gemini',
      name: 'Gemini Models',
      displayName: 'Gemini Models',
      description:
        'Models within this group: Gemini 4 Neon, Gemini 4 Carbon, Gemini 4 Argon, Orchestrator (Argon)',
      buckets: [
        { id: 'gemini-5h', displayName: 'Five Hour Limit', window: '5h', remainingFraction: 0.85, resetIso: null },
        { id: 'gemini-weekly', displayName: 'Weekly Limit', window: 'weekly', remainingFraction: 0.7, resetIso: null },
      ],
    };
    const dedicatedArgonPool = {
      id: 'gemini-argon-wtu',
      name: 'Gemini (Argon)',
      displayName: 'Gemini (Argon)',
      description: 'Models within this group: Gemini 4 Argon',
      buckets: [
        { id: 'gemini-argon-wtu-weekly', displayName: 'Weekly Limit', window: 'weekly', remainingFraction: 0.4, resetIso: null },
      ],
    };
    const argonByWindowId = {
      id: 'group-3',
      name: 'Quota Group 3',
      buckets: [
        { id: 'gemini-argon-wtu-weekly', displayName: 'Weekly Limit', window: 'weekly', remainingFraction: 0.5, resetIso: null },
      ],
    };

    assert.equal(inferQuotaGroupFamily(unifiedGeminiPool), 'gemini');
    assert.equal(inferQuotaGroupFamily(dedicatedArgonPool), 'argon');
    assert.equal(inferQuotaGroupFamily(argonByWindowId), 'argon');

    const { hud, accountQuota } = buildQuotaAndHudFromProbe(
      {
        email: 'pool@example.com',
        name: 'Pool User',
        activeCid: null,
        activity: 'idle',
        activeSubagents: 0,
        activeSubagentNames: [],
        contextUsed: 0,
        contextLimit: 512_000,
        contextEstimated: false,
        compactionCount: 0,
        modelConfigs: [
          { label: 'Gemini 4 Argon', modelId: 'gemini-4-argon', remainingFraction: 0.9, resetIso: null },
        ],
        quotaGroups: [unifiedGeminiPool],
        generatorUsages: [],
      },
      { environment: 'local', nowMs: Date.parse('2026-11-26T12:00:00Z') },
    );
    assert.equal(hud.quotas?.[0]?.provider, 'gemini');
    assert.equal(hud.quotas?.[0]?.label, 'Gemini');
    assert.equal(accountQuota?.models?.[0]?.effectiveRemainingFraction, 0.7);
  });

  it('keeps aggregate-only outputs when the renderer defaults split counters to zero', async (t) => {
    const ledger = new UsageLedger(':memory:');
    t.after(() => ledger.close());
    const usages = [
      { outputTokens: 100, responseOutputTokens: 0, thinkingOutputTokens: 0 },
      { outputTokens: 80, responseOutputTokens: 60, thinkingOutputTokens: 20 },
      { outputTokens: 50, thinkingOutputTokens: 10 },
      { outputTokens: 0, responseOutputTokens: 30, thinkingOutputTokens: 5 },
    ];
    const probe = await probeRendererAt('/c/74b3ede6-5cbb-4d23-a687-aa5ee776bb1c', {
      getUserStatus: () => ({}),
      getCascadeTrajectory: () => ({
        trajectory: { generatorMetadata: usages.map(usage => ({ chatModel: { usage } })) },
      }),
    });
    assert.deepEqual(probe.generatorUsages.map(g => [g.outputThinking, g.outputReply]), [
      [0, 100], [20, 60], [10, 40], [5, 30],
    ]);
    const { hud } = buildQuotaAndHudFromProbe(probe, { environment: 'local', ledger });
    assert.equal(hud.turns, 4);
    assert.equal(hud.totalTokens, 265);
    assert.equal(ledger.summarize().totalTokens, 265);
  });

  it('ignores context-only samples without losing the conversation context or a later completed turn', (t) => {
    const ledger = new UsageLedger(':memory:');
    t.after(() => ledger.close());
    const sample = {
      index: 0, model: 'Gemini Helium (Low)', inputUncached: 0, cacheRead: 0, cacheWrite: 0,
      outputThinking: 0, outputReply: 0, ttftMs: 0, durationMs: 0,
      timestampMs: Date.UTC(2026, 11, 25), contextTokens: 12_000,
    };
    const complete = { ...sample, model: 'gemini-4-helium', cacheRead: 1000, outputReply: 50, durationMs: 2000, ttftMs: 70 };
    const observe = (activeCid, generatorUsages) => buildQuotaAndHudFromProbe({
      activeCid, generatorUsages, email: 'dev@example.com', activity: 'idle',
      contextUsed: sample.contextTokens, contextLimit: 512_000, modelConfigs: [], quotaGroups: [],
    }, { environment: 'local', ledger }).hud;

    observe('another-session', [complete]);
    const overview = observe(null, []);
    assert.equal(overview.turns, 1);
    assert.equal(overview.totalTokens, 1050);
    assert.equal(overview.cacheHitRate, 1);
    for (const usages of [[], [sample]]) {
      const pending = observe('current', usages);
      assert.equal(pending.turns, 0);
      assert.equal(pending.totalTokens, 0);
      assert.equal(pending.cacheHitRate, 0);
      assert.equal(pending.contextUsed, sample.contextTokens);
    }
    assert.equal(ledger.summarize().totalRequests, 1);
    const live = observe('current', [complete, { ...sample, index: 1 }]);
    assert.equal(live.turns, 1);
    assert.equal(live.ttftMs, complete.ttftMs);
    assert.equal(live.currentTurnMs, complete.durationMs);
    assert.equal(live.currentModel, complete.model);
    assert.equal(live.totalTokens, 1050);
    observe('current', [complete]);
    assert.equal(ledger.summarize().totalRequests, 2);
    assert.equal(ledger.summarize().totalTokens, 2100);
  });

  it('preserves previous HUD turn metrics when trajectory polling is skipped on idle ticks', () => {
    const previousHud = {
      conversationId: 'cid-123',
      activity: 'idle',
      turns: 4,
      currentTurnMs: 2200,
      avgTps: 88.5,
      ttftMs: 310,
      activeSubagents: 0,
      activeSubagentNames: [],
      totalTokens: 54000,
      cacheHitRate: 0.85,
      estimatedCostUsd: 0.12,
      cacheSavedUsd: 0.45,
      contextUsed: 120000,
      contextLimit: 512000,
      contextEstimated: false,
      compactionCount: 0,
      currentModel: 'Gemini 4 Neon (High)',
      currentRole: 'executor',
      pastModels: [],
      isRemoteSsh: false,
    };

    const { hud } = buildQuotaAndHudFromProbe(
      {
        email: 'idle@example.com',
        name: 'Idle User',
        activeCid: 'cid-123',
        activity: 'idle',
        activeSubagents: 1,
        activeSubagentNames: ['Researcher'],
        contextUsed: 125000,
        contextLimit: 512000,
        contextEstimated: false,
        compactionCount: 0,
        modelConfigs: [],
        quotaGroups: [],
        generatorUsages: [],
        trajectorySkipped: true,
      },
      { environment: 'local', previousHud, nowMs: Date.parse('2026-11-26T12:00:00Z') },
    );

    assert.equal(hud.turns, 4);
    assert.equal(hud.avgTps, 88.5);
    assert.equal(hud.ttftMs, 310);
    assert.equal(hud.currentModel, 'Gemini 4 Neon (High)');
    assert.equal(hud.activeSubagents, 1);
    assert.equal(hud.contextUsed, 125000);
  });
});

describe('core/platform: Antigravity main process classification', () => {
  it('excludes renderer/gpu/language_server helpers and identifies main process args', () => {
    assert.equal(isAntigravityMainProcess('/Applications/Antigravity.app/Contents/Frameworks/Helper --type=renderer'), false);
    assert.equal(isAntigravityMainProcess('/Applications/Antigravity.app/Contents/Resources/bin/language_server --standalone'), false);
    if (process.platform === 'darwin') {
      assert.equal(isAntigravityMainProcess('/Applications/Antigravity.app/Contents/MacOS/Antigravity'), true);
    }
  });
});
