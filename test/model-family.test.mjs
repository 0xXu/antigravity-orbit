import assert from 'node:assert/strict';
import { it } from 'node:test';
import { calculateUsageCost, foldModelFamily } from '../packages/core/dist/main.js';

it('folds Helium display names, API IDs, and desktop IDs into the same priced model', () => {
  const tokens = { inputUncached: 1000, cacheRead: 0, cacheWrite: 0, outputThinking: 0, outputReply: 0 };
  for (const raw of [
    'Gemini Helium (Low)', 'Gemini Helium (Medium)', 'Gemini Helium (High)',
    ' Gemini 4 Helium ( HIGH ) ', 'Gemini Helium(Low)', 'gemini-helium-low', 'GEMINI_4_HELIUM_HIGH',
  ]) {
    assert.equal(foldModelFamily(raw), 'gemini-4-helium', raw);
    assert.deepEqual(calculateUsageCost(raw, tokens, 1000, undefined, Date.UTC(2026, 11, 24)), {
      matchedModel: 'gemini-4-helium', costUsd: 0.0015, cacheSavedUsd: 0,
    }, raw);
  }
});

it('folds only recognized trailing effort levels and keeps distinct variants separate', () => {
  for (const [display, family] of [
    ['Gemini 4 Neon (High)', 'gemini-4-neon'],
    ['Gemini 4 Carbon (Low)', 'gemini-4-carbon'],
    ['Gemini 2.5 Pro (Medium)', 'gemini-2.5-pro'],
    ['Claude Opus 5.5 (Thinking)', 'claude-opus-5-5'],
    ['Claude Sonnet 5.5 (High)', 'claude-sonnet-5-5'],
    ['gemini-4-helium-preview (High)', 'gemini-4-helium-preview'],
    ['Gemini Helium Preview (High)', 'gemini-4-helium-preview'],
    ['Claude Opus 5.5-20261210 (Low)', 'claude-opus-5-5-20261210'],
    ['gemini-4-neon-high-tiered (Thinking)', 'gemini-4-neon'],
  ]) {
    assert.equal(foldModelFamily(display), family, display);
    assert.equal(foldModelFamily(family), family);
  }
  for (const variant of ['Gemini Helium (Preview)', 'Gemini Heliumx (Low)', 'Gemini Helium (Low) Preview']) {
    assert.notEqual(foldModelFamily(variant), 'gemini-4-helium', variant);
  }
  assert.notEqual(foldModelFamily('Claude Opus 5.51 (High)'), 'claude-opus-5-5');
  assert.notEqual(foldModelFamily('Gemini 5 Helium (Low)'), 'gemini-4-helium');
  assert.equal(foldModelFamily('Custom Model (Beta)'), 'custom model (beta)');
});

it('derives short names from the supplied catalog without guessing across generations', () => {
  const entry = baseModel => ({
    baseModel, effectiveFrom: '2026-01-01',
    tiers: [{ upToTokens: null, inputPerMillion: 1, outputPerMillion: 1, cacheReadPerMillion: 0, cacheWritePerMillion: 1 }],
  });
  const tokens = { inputUncached: 20, outputReply: 10, outputThinking: 0, cacheRead: 0, cacheWrite: 0 };
  const match = catalog => calculateUsageCost('Example Fast (Medium)', tokens, 20, catalog).matchedModel;
  const first = entry('example-7-fast');
  assert.equal(match([first, first]), first.baseModel);
  const ambiguous = [first, entry('example-8-fast')];
  assert.equal(match(ambiguous), null);
  assert.equal(match([...ambiguous, entry('example')]), null);
  assert.equal(match([...ambiguous, entry('example-fast')]), 'example-fast');
  const variants = [entry('example-fast'), entry('example-fast-max')];
  for (const name of ['example-fast-max', 'Example Fast Max', 'Example Fast Max (High)']) {
    assert.equal(calculateUsageCost(name, tokens, 20, variants).matchedModel, 'example-fast-max', name);
  }
});
