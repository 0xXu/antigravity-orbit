import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { CHANNEL_IDS } from '../packages/shared/dist/index.js';
import { DiskChannelLoader } from '../packages/core/dist/main.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CHANNELS_DIR = path.resolve(__dirname, '../packages/runtime/dist/channels');

const CHANNEL_BUDGET_BYTES = {
  'ch01-core': 850 * 1024,
  'ch02-hud': 80 * 1024,
  'ch03-i18n': 550 * 1024,
  'ch04-workbench': 150 * 1024,
  'ch05-translator': 60 * 1024,
  'ch06-omni': 60 * 1024,
  'ch07-inline-diff': 60 * 1024,
  'ch08-chat-mode': 60 * 1024,
  'ch09-optics-picker': 1500 * 1024,
  'ch11-optics-wallpaper': 60 * 1024,
  'ch12-settings': 80 * 1024,
};

describe('runtime/channels: build manifest and DiskChannelLoader', () => {
  it('compiles all 11 channels with valid SHA-256 hashes under strict size budgets', () => {
    const loader = new DiskChannelLoader(CHANNELS_DIR);
    const manifest = loader.loadManifest();
    assert.ok(manifest, 'manifest.json must exist');
    assert.equal(Object.keys(manifest.channels).length, CHANNEL_IDS.length);

    for (const id of CHANNEL_IDS) {
      const entry = manifest.channels[id];
      assert.ok(entry, `Missing channel entry in manifest: ${id}`);
      assert.equal(entry.id, id);
      assert.equal(entry.codeHash.length, 16);
      assert.ok(entry.bytes > 500, `${id} must be a compiled bundle (got ${entry.bytes}B)`);
      assert.ok(
        entry.bytes <= CHANNEL_BUDGET_BYTES[id],
        `${id} exceeded budget: ${entry.bytes} > ${CHANNEL_BUDGET_BYTES[id]}`,
      );

      const loaded = loader.readChannelCode(id);
      assert.ok(loaded, `Failed to read compiled code for ${id}`);
      assert.equal(loaded.codeHash, entry.codeHash);
      const computedHash = crypto.createHash('sha256').update(loaded.code).digest('hex').slice(0, 16);
      assert.equal(computedHash, entry.codeHash);
    }
  });

  it('returns null when manifest directory or channel id does not exist', () => {
    const missingLoader = new DiskChannelLoader(path.join(CHANNELS_DIR, 'nonexistent-dir'));
    assert.equal(missingLoader.loadManifest(), null);
    assert.equal(missingLoader.readChannelCode('ch01-core'), null);

    const loader = new DiskChannelLoader(CHANNELS_DIR);
    assert.equal(loader.readChannelCode('ch99-missing'), null);
  });

  it('includes Orbit effort slider main-world bundle and runs cleanly in window sandbox', async () => {
    const loader = new DiskChannelLoader(CHANNELS_DIR);
    const workbench = loader.readChannelCode('ch04-workbench');
    assert.ok(workbench, 'ch04-workbench must exist');
    assert.equal(workbench.world, 'isolated');
    const picker = loader.readChannelCode('ch09-optics-picker');
    assert.ok(picker, 'ch09-optics-picker must exist');
    assert.equal(picker.world, 'main');

    const effortAux = loader.readAuxiliaryCode('effort-slider');
    assert.ok(effortAux, 'effort-slider auxiliary main-world bundle must exist');
    assert.match(effortAux.code, /AntigravityCodexEffortSlider/);
    assert.match(effortAux.code, /__agOrbitEffortSlider/);
    assert.doesNotMatch(effortAux.code, new RegExp('pri' + 'sm', 'i'));

    const vm = await import('node:vm');
    const win = {
      setTimeout,
      clearTimeout,
      addEventListener() {},
      removeEventListener() {},
    };
    const sandbox = {
      window: win,
      globalThis: win,
      self: win,
      document: {
        readyState: 'complete',
        documentElement: {
          setAttribute() {},
          getAttribute() { return null; },
          removeAttribute() {},
        },
        querySelector() { return null; },
        querySelectorAll() { return []; },
        getElementById() { return null; },
        addEventListener() {},
        removeEventListener() {},
      },
      navigator: { language: 'zh-CN' },
    };
    win.window = win;
    win.globalThis = win;
    win.document = sandbox.document;
    vm.runInNewContext(effortAux.code, sandbox);

    const coexist = win.__agOrbitEffortSlider;
    assert.ok(coexist, 'effort-slider bundle must expose window.__agOrbitEffortSlider');
    assert.equal(typeof win.AntigravityCodexEffortSlider?.mountCodexEffortSlider, 'function');
    assert.equal(coexist.normalizeEffortToken('Extra'), 'xhigh');
    assert.equal(coexist.normalizeEffortToken('超高思考'), 'xhigh');
    assert.deepEqual({ ...coexist.parseLocalizedModelLabel('Gemini 4 Flash (Extra)') }, {
      base: 'Gemini 4 Flash',
      rawBase: 'Gemini 4 Flash',
      effort: 'xhigh',
      effortLabel: 'Extra',
      canonicalLabel: 'Gemini 4 Flash (Extra)',
      isThinking: false,
    });
    assert.equal(coexist.getState().mountedOrbit, false);
  });

  it('preserves optics engine motion, spinner, crystal slider, and selector perf invariants', () => {
    const opticsDir = path.resolve(__dirname, '../packages/runtime/src/optics-engine');
    const styleCss = fs.readFileSync(path.join(opticsDir, 'style.css'), 'utf8');
    const uiRuntime = fs.readFileSync(path.join(opticsDir, 'ui-runtime.js'), 'utf8');
    const crystalJs = fs.readFileSync(path.join(opticsDir, 'model-glyph-crystal.js'), 'utf8');
    const convAuraJs = fs.readFileSync(path.join(opticsDir, 'conv-aura.js'), 'utf8');
    const choreoJs = fs.readFileSync(path.join(opticsDir, 'stream-choreography.js'), 'utf8');

    assert.ok(
      styleCss.includes('@keyframes ag-cs-orbit-spin{0%{transform:rotate(0deg);}to{transform:rotate(360deg);}}'),
      'spinner keyframes must declare explicit 0% -> 360deg rotation',
    );
    assert.ok(
      styleCss.includes('button:not(.agy-scroll-bottom)'),
      'subtle motion transform reset must exclude .agy-scroll-bottom',
    );
    assert.equal(styleCss.includes('ag-cs-glide-item'), false);
    assert.equal(choreoJs.includes('data-ag-cs-glide-item'), false);
    assert.equal(convAuraJs.includes('!switchedPane'), false);

    const panelFnStart = crystalJs.indexOf('const syncModelSelectorPanel');
    const panelFnEnd = crystalJs.indexOf('isEffortSliderOff()', panelFnStart);
    assert.ok(panelFnStart > 0 && panelFnEnd > panelFnStart);
    const panelHead = crystalJs.slice(panelFnStart, panelFnEnd);
    assert.equal(panelHead.includes('if (!isComposerRestyleEnabled() || !panel)'), false);
    assert.ok(panelHead.includes('if (isComposerRestyleEnabled()) syncPanelRowGlyphs(panel);'));

    assert.ok(uiRuntime.includes("const DIRTY_KEYS = 'f|t|r|s|a|c|b|o|l|tk|cf|g|m|mp'.split('|');"));
    assert.ok(uiRuntime.includes('/color|opacity|shadow|fill|stroke|filter|outline/i.test(pn)'));
    assert.ok(uiRuntime.includes('smoothCaretCtl.sync(false, false, false);'));
    assert.ok(uiRuntime.includes('if (flags.mp) modelGlyphCtl.syncModelSelectorPanel(latestPrimaryModelInfo);'));
  });
});
