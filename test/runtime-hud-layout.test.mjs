import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { it } from 'node:test';
import { pathToFileURL } from 'node:url';

// Run the actual channel in a resizable frame. DOM mocks cannot detect clipping by transformed ancestors.
function exerciseHud(source) {
  const frame = document.querySelector('iframe');
  const win = frame.contentWindow;
  const doc = frame.contentDocument;
  const check = (ok, message) => { if (!ok) throw new Error(message); };
  doc.body.innerHTML = `<div style="position:fixed;bottom:8px;left:4px;display:flex;overflow:hidden;transform:translateZ(0)">
    <button data-testid="permissions-selector-trigger">Permissions</button></div>`;
  let channel;
  const config = { hud: { style: 'vial' }, visualBudget: 'silent-eco' };
  win.__antigravityOrbit = {
    registerChannel(ch) { channel = ch; ch.mount(doc); },
    getConfig() { return config; },
  };
  const script = doc.createElement('script');
  script.textContent = source;
  doc.body.append(script);
  const host = doc.querySelector('[data-hud-mode=toolbar]');
  const root = host.shadowRoot;
  const button = root.querySelector('#ao-trigger');
  const panel = root.querySelector('#pb-popover');
  const visible = selector => root.querySelector(selector).getBoundingClientRect().width > 0;
  const checkPanel = () => {
    const r = panel.getBoundingClientRect();
    check(panel.matches(':popover-open'), 'panel is clipped by the toolbar');
    check(r.left >= 0 && r.right <= win.innerWidth && r.top >= 0 && r.bottom <= win.innerHeight, 'panel exceeds viewport');
    check(panel.scrollWidth <= panel.clientWidth, 'panel content overflows');
    check(doc.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === host, 'panel is covered');
    return r;
  };
  check(!visible('#ao-pill-tps') && !visible('#ao-pill-cache') && visible('.mini-ring'), 'expected a compact ring');
  check(button.offsetWidth <= button.offsetHeight + 2, 'compact trigger is too wide');
  button.click();
  checkPanel();
  frame.width = '320';
  frame.height = '230';
  win.dispatchEvent(new win.Event('resize'));
  const narrow = checkPanel();
  check(Math.abs(narrow.left + narrow.right - win.innerWidth) < 2, 'panel is off-center');
  check(panel.scrollHeight > panel.clientHeight, 'short windows need a scrollable panel');
  frame.width = '900';
  frame.height = '600';
  win.dispatchEvent(new win.Event('resize'));
  checkPanel();
  check(visible('#ao-pill-tps') && visible('#ao-vial'), 'configured style was not restored');
  doc.body.click();
  check(!panel.matches(':popover-open'), 'outside click did not close panel');
  button.click();
  doc.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape' }));
  check(!panel.matches(':popover-open'), 'Escape did not close panel');
  button.click();
  channel.dispose();
  check(!panel.matches(':popover-open') && !host.isConnected, 'popover outlived the channel');
}

it('HUD fits narrow windows and opens above clipping ancestors', { skip: !process.env.CHROME_BIN }, t => {
  const dir = mkdtempSync(join(tmpdir(), 'orbit-hud-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const source = readFileSync(new URL('../packages/runtime/dist/channels/ch02-hud.js', import.meta.url), 'utf8');
  const page = join(dir, 'hud.html');
  writeFileSync(page, `<!doctype html><meta charset="utf-8"><body><iframe width="720" height="600"></iframe>
    <script>
      try {
        (${exerciseHud})(${JSON.stringify(source).replaceAll('<', '\\u003c')});
        document.body.textContent = 'Passed';
      } catch (err) { document.body.textContent = err.stack; }
    </script>`);
  const html = execFileSync(process.env.CHROME_BIN, [
    '--headless', '--no-first-run', '--disable-background-networking', '--disable-sync',
    '--user-data-dir=' + join(dir, 'profile'), '--dump-dom', pathToFileURL(page).href,
  ], { encoding: 'utf8', timeout: 30_000 });
  assert.match(html, /<body>Passed<\/body>/);
});
