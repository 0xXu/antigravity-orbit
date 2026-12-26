import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type {
  HeatmapDay,
  ModelUsageAggregate,
  TokenUsageTuple,
  UsageFilter,
  UsageRecordInput,
  UsageSummary,
} from '@antigravity-orbit/shared';
import { ensurePrivateDir } from '../platform/paths.js';
import { calculateUsageCost, foldModelFamily, LEGACY_CARBON_PRICING } from './pricing.js';

function hasNoTokens(tokens: TokenUsageTuple): boolean {
  return tokens.inputUncached === 0 && tokens.cacheRead === 0 && tokens.cacheWrite === 0 &&
    tokens.outputThinking === 0 && tokens.outputReply === 0;
}

// A context size can appear before a turn has any measured usage.
export function isEmptyUsage(tokens: TokenUsageTuple, durationMs: number, ttftMs?: number | null): boolean {
  return hasNoTokens(tokens) && durationMs === 0 && (ttftMs ?? 0) === 0;
}

// Apply the same rule to historical data, preserving any recorded monetary value.
const UNMETERED_ROW = `input_uncached = 0 AND cache_read = 0 AND cache_write = 0
  AND output_thinking = 0 AND output_reply = 0
  AND cost_usd = 0 AND cache_saved_usd = 0`;
const NO_TIMING = 'duration_ms = 0 AND COALESCE(ttft_ms, 0) = 0';
const EMPTY_ROW = `${UNMETERED_ROW} AND ${NO_TIMING}`;

interface LedgerRow {
  raw_model: string;
  environment: string;
  timestamp_ms: number;
  context_tokens: number;
  input_uncached: number;
  cache_read: number;
  cache_write: number;
  output_thinking: number;
  output_reply: number;
  cost_usd: number;
  cache_saved_usd: number;
  day_key: string;
}

export class UsageLedger {
  private readonly db: DatabaseSync;
  private readonly isMemory: boolean;
  private readonly insertStmt: ReturnType<DatabaseSync['prepare']>;
  private insertsSinceCheckpoint = 0;

  constructor(dbPath: string) {
    this.isMemory = dbPath === ':memory:';
    if (!this.isMemory) {
      ensurePrivateDir(path.dirname(dbPath));
    }
    this.db = new DatabaseSync(dbPath);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;
      PRAGMA wal_autocheckpoint = 200;
      CREATE TABLE IF NOT EXISTS usage_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        trajectory_id TEXT NOT NULL,
        execution_id TEXT NOT NULL,
        account_email TEXT NOT NULL,
        environment TEXT NOT NULL CHECK(environment IN ('local', 'ssh')),
        ssh_host TEXT NOT NULL DEFAULT '',
        raw_model TEXT NOT NULL,
        folded_model TEXT NOT NULL,
        timestamp_ms INTEGER NOT NULL,
        day_key TEXT NOT NULL,
        context_tokens INTEGER NOT NULL,
        input_uncached INTEGER NOT NULL,
        cache_read INTEGER NOT NULL,
        cache_write INTEGER NOT NULL,
        output_thinking INTEGER NOT NULL,
        output_reply INTEGER NOT NULL,
        duration_ms INTEGER NOT NULL,
        ttft_ms INTEGER,
        cost_usd REAL NOT NULL,
        cache_saved_usd REAL NOT NULL,
        UNIQUE(trajectory_id, execution_id)
      );
      CREATE INDEX IF NOT EXISTS idx_usage_env_acct_ts
        ON usage_events(environment, account_email, timestamp_ms);
      CREATE INDEX IF NOT EXISTS idx_usage_day
        ON usage_events(day_key);
    `);
    this.insertStmt = this.db.prepare(`
      INSERT OR IGNORE INTO usage_events (
        trajectory_id, execution_id, account_email, environment, ssh_host,
        raw_model, folded_model, timestamp_ms, day_key, context_tokens,
        input_uncached, cache_read, cache_write, output_thinking, output_reply,
        duration_ms, ttft_ms, cost_usd, cache_saved_usd
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(trajectory_id, execution_id) DO UPDATE SET
        account_email = excluded.account_email, environment = excluded.environment, ssh_host = excluded.ssh_host,
        raw_model = excluded.raw_model, folded_model = excluded.folded_model,
        timestamp_ms = excluded.timestamp_ms, day_key = excluded.day_key, context_tokens = excluded.context_tokens,
        input_uncached = excluded.input_uncached, cache_read = excluded.cache_read, cache_write = excluded.cache_write,
        output_thinking = excluded.output_thinking, output_reply = excluded.output_reply,
        duration_ms = COALESCE(NULLIF(excluded.duration_ms, 0), duration_ms),
        ttft_ms = COALESCE(NULLIF(excluded.ttft_ms, 0), ttft_ms, excluded.ttft_ms),
        cost_usd = excluded.cost_usd, cache_saved_usd = excluded.cache_saved_usd
      WHERE ${UNMETERED_ROW} AND ((${NO_TIMING}) OR ?)
    `);
  }

  /**
   * A legacy placeholder can receive timing, then tokens. Once tokens or a
   * charge exist, repeated polls and fork-clones cannot overwrite the row.
   */
  record(input: UsageRecordInput): boolean {
    if (isEmptyUsage(input.tokens, input.durationMs, input.ttftMs)) return false;
    const folded = foldModelFamily(input.rawModel);
    const { costUsd, cacheSavedUsd } = calculateUsageCost(
      input.rawModel,
      input.tokens,
      input.contextTokens,
      undefined,
      input.timestampMs,
    );
    const dayKey = new Date(input.timestampMs).toISOString().slice(0, 10);

    const info = this.insertStmt.run(
      input.trajectoryId,
      input.executionId,
      input.accountEmail,
      input.environment,
      input.sshHost ?? '',
      input.rawModel,
      folded,
      input.timestampMs,
      dayKey,
      input.contextTokens,
      input.tokens.inputUncached,
      input.tokens.cacheRead,
      input.tokens.cacheWrite,
      input.tokens.outputThinking,
      input.tokens.outputReply,
      input.durationMs,
      input.ttftMs ?? null,
      costUsd,
      cacheSavedUsd,
      Number(!hasNoTokens(input.tokens)),
    );

    const inserted = Number(info.changes) > 0;
    if (inserted && !this.isMemory) {
      this.insertsSinceCheckpoint += 1;
      if (this.insertsSinceCheckpoint >= 50) {
        this.insertsSinceCheckpoint = 0;
        this.checkpoint();
      }
    }
    return inserted;
  }

  checkpoint(): void {
    if (this.isMemory) return;
    try {
      this.db.exec('PRAGMA wal_checkpoint(PASSIVE);');
    } catch {
      // Ignore transient checkpoint busy errors
    }
  }

  summarize(filter: UsageFilter = {}): UsageSummary {
    const clauses = [`NOT (${EMPTY_ROW})`];
    const params: Array<string | number> = [];

    if (filter.environment && filter.environment !== 'all') {
      clauses.push('environment = ?');
      params.push(filter.environment);
    }
    if (filter.accountEmail && filter.accountEmail !== 'all') {
      clauses.push('account_email = ?');
      params.push(filter.accountEmail);
    }
    if (typeof filter.sinceMs === 'number') {
      clauses.push('timestamp_ms >= ?');
      params.push(filter.sinceMs);
    }

    const rows = this.db
      .prepare(
        `SELECT raw_model, environment, timestamp_ms, context_tokens,
                input_uncached, cache_read, cache_write, output_thinking, output_reply,
                cost_usd, cache_saved_usd, day_key
         FROM usage_events WHERE ${clauses.join(' AND ')}`,
      )
      .all(...params) as unknown as LedgerRow[];

    const fold = filter.foldThinkingLevels !== false;
    const modelMap = new Map<
      string,
      {
        requests: number;
        totalTokens: number;
        inputUncached: number;
        cacheRead: number;
        cacheWrite: number;
        outputTokens: number;
        estimatedCostUsd: number;
        cacheSavedUsd: number;
      }
    >();
    const dayMap = new Map<string, { tokens: number; requests: number; costUsd: number }>();

    let totalRequests = 0;
    let totalTokens = 0;
    let totalInputAll = 0;
    let totalCacheRead = 0;
    let estimatedCostUsd = 0;
    let cacheSavedUsd = 0;
    let localTokens = 0;
    let sshTokens = 0;

    for (const row of rows) {
      // Recompute the family for aliases that older daemons stored separately.
      const family = foldModelFamily(row.raw_model);
      const missing = row.cost_usd === 0 && row.cache_saved_usd === 0;
      if (missing || LEGACY_CARBON_PRICING.some(({ baseModel }) => family === baseModel || family.startsWith(`${baseModel}-`))) {
        const tokens = {
          inputUncached: row.input_uncached,
          cacheRead: row.cache_read,
          cacheWrite: row.cache_write,
          outputThinking: row.output_thinking,
          outputReply: row.output_reply,
        };
        // Only correct exact matches to the old rate, without rewriting SQLite.
        const legacy = missing ? null : calculateUsageCost(
          row.raw_model, tokens, row.context_tokens, LEGACY_CARBON_PRICING, row.timestamp_ms,
        );
        if (!legacy || (legacy.costUsd === row.cost_usd && legacy.cacheSavedUsd === row.cache_saved_usd)) {
          const estimate = calculateUsageCost(row.raw_model, tokens, row.context_tokens, undefined, row.timestamp_ms);
          row.cost_usd = estimate.costUsd;
          row.cache_saved_usd = estimate.cacheSavedUsd;
        }
      }
      const outTokens = row.output_thinking + row.output_reply;
      const rowTotal = row.input_uncached + row.cache_read + row.cache_write + outTokens;

      totalRequests += 1;
      totalTokens += rowTotal;
      totalInputAll += row.input_uncached + row.cache_read;
      totalCacheRead += row.cache_read;
      estimatedCostUsd += row.cost_usd;
      cacheSavedUsd += row.cache_saved_usd;

      if (row.environment === 'ssh') sshTokens += rowTotal;
      else localTokens += rowTotal;

      const modelKey = fold ? family : row.raw_model;
      const m = modelMap.get(modelKey) ?? {
        requests: 0,
        totalTokens: 0,
        inputUncached: 0,
        cacheRead: 0,
        cacheWrite: 0,
        outputTokens: 0,
        estimatedCostUsd: 0,
        cacheSavedUsd: 0,
      };
      m.requests += 1;
      m.totalTokens += rowTotal;
      m.inputUncached += row.input_uncached;
      m.cacheRead += row.cache_read;
      m.cacheWrite += row.cache_write;
      m.outputTokens += outTokens;
      m.estimatedCostUsd += row.cost_usd;
      m.cacheSavedUsd += row.cache_saved_usd;
      modelMap.set(modelKey, m);

      const d = dayMap.get(row.day_key) ?? { tokens: 0, requests: 0, costUsd: 0 };
      d.tokens += rowTotal;
      d.requests += 1;
      d.costUsd += row.cost_usd;
      dayMap.set(row.day_key, d);
    }

    const models: ModelUsageAggregate[] = Array.from(modelMap.entries())
      .map(([model, v]) => ({
        model,
        requests: v.requests,
        totalTokens: v.totalTokens,
        inputUncached: v.inputUncached,
        cacheRead: v.cacheRead,
        cacheWrite: v.cacheWrite,
        outputTokens: v.outputTokens,
        estimatedCostUsd: Number(v.estimatedCostUsd.toFixed(4)),
        cacheSavedUsd: Number(v.cacheSavedUsd.toFixed(4)),
      }))
      .sort((a, b) => b.totalTokens - a.totalTokens);

    const heatmap: HeatmapDay[] = Array.from(dayMap.entries())
      .map(([date, v]) => ({
        date,
        tokens: v.tokens,
        requests: v.requests,
        costUsd: Number(v.costUsd.toFixed(4)),
      }))
      .sort((a, b) => a.date.localeCompare(b.date));

    return {
      totalRequests,
      totalTokens,
      cacheHitRate: totalInputAll > 0 ? Number((totalCacheRead / totalInputAll).toFixed(4)) : 0,
      estimatedCostUsd: Number(estimatedCostUsd.toFixed(4)),
      cacheSavedUsd: Number(cacheSavedUsd.toFixed(4)),
      localTokens,
      sshTokens,
      models,
      heatmap,
    };
  }

  close(): void {
    this.checkpoint();
    this.db.close();
  }
}
