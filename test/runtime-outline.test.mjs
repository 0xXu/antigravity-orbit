import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { it } from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../packages/runtime/src/optics-engine/host-workbench-enhancer.js', import.meta.url), 'utf8');

function element(attrs = {}) {
  const listeners = {};
  return {
    children: [],
    get firstChild() { return this.children[0]; },
    appendChild(node) { this.children.push(node); node.parentElement = this; },
    removeChild(node) { this.children.splice(this.children.indexOf(node), 1); },
    getAttribute(key) { return attrs[key] ?? null; },
    setAttribute(key, value) { attrs[key] = String(value); },
    removeAttribute(key) { delete attrs[key]; },
    addEventListener(key, handler) { listeners[key] = handler; },
    fire(key) { listeners[key]?.({ target: this }); },
    click() { this.fire('click'); },
    querySelectorAll() { return []; },
    querySelector() { return null; },
  };
}

function mount(count) {
  const timers = new Set();
  const sandbox = {
    setTimeout(fn) { timers.add(fn); return fn; },
    clearTimeout(fn) { timers.delete(fn); },
  };
  vm.runInNewContext(source, sandbox);
  const view = element({ 'data-cascade-id': 'alpha' });
  const rail = element({ 'data-turn-count': String(count) });
  const dots = Array.from({ length: count }, (_, i) => element({
    'aria-label': `Turn ${i + 1} of ${count}`, 'data-turn-index': String(i),
  }));
  let mounted = [];
  const nodes = new Map();
  const doc = {
    createElement() {
      const node = element();
      Object.defineProperty(node, 'className', { set(name) { nodes.set(name, node); } });
      return node;
    },
    querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null; },
    querySelectorAll(selector) {
      if (selector === '[data-testid="conversation-navigator"]') return [rail];
      if (selector === '[data-testid="conversation-view"]') return [view];
      return [];
    },
  };
  rail.closest = selector => selector === '[data-testid="conversation-view"]' ? view : null;
  rail.querySelectorAll = selector => selector === '[data-testid="conversation-navigator-turn"]' ? dots : [];
  view.querySelectorAll = selector => selector === '[data-testid="user-input-step"]' ? mounted : [];
  const controller = sandbox.__agOrbitHostEnhancer.createHostEnhancerController({ doc, win: {}, getLang: () => 'zh-CN' });
  const rows = () => nodes.get('ag-cs-nav-outline-list').children;
  return {
    controller, view, rail, dots, timers, nodes, rows,
    row(n) { return rows().find(el => el.getAttribute('data-turn-num') === String(n)); },
    title(n) { return this.row(n)?.children[1].textContent; },
    show(start, prompts, indexed = false) {
      for (const step of mounted) step.isConnected = false;
      for (const dot of dots) dot.removeAttribute('aria-current');
      dots[start + prompts.length - 2]?.setAttribute('aria-current', 'true');
      mounted = prompts.map((textContent, i) => {
        const el = element(indexed ? { 'data-turn-index': String(start - 1 + i) } : {});
        el.textContent = textContent;
        el.scrollIntoView = () => { el.scrolled = true; };
        return el;
      });
      return mounted;
    },
    flush() { for (const fn of Array.from(timers)) { timers.delete(fn); fn(); } },
  };
}

it('indexes the native rail while only two turns are mounted and backfills titles after a virtual jump', () => {
  const ui = mount(24);
  ui.show(23, ['near the end', 'last prompt']);
  ui.controller.openNavOutline();
  assert.equal(ui.rows().length, ui.dots.length);
  assert.equal(ui.title(24), 'last prompt');
  assert.match(ui.title(1), /1/);
  let clicks = 0;
  ui.dots[0].addEventListener('click', () => { clicks++; });
  ui.row(1).click();
  assert.equal(clicks, 1);
  ui.show(1, ['first prompt']);
  ui.flush();
  assert.equal(ui.title(1), 'first prompt');
  assert.equal(ui.title(24), 'last prompt');
  assert.equal(ui.row(1).getAttribute('data-active'), '1');
  const search = ui.nodes.get('ag-cs-nav-outline-search');
  search.value = 'last prompt';
  search.fire('input');
  assert.equal(ui.rows().length, 1);
  assert.ok(ui.row(24));
  ui.controller.destroy();
});

it('honors explicit indices and isolates titles across conversations, even during a pending jump', () => {
  const ui = mount(9);
  ui.show(4, ['private A'], true);
  ui.dots[3].removeAttribute('aria-current');
  ui.controller.openNavOutline();
  assert.equal(ui.title(4), 'private A');
  ui.row(1).click();
  ui.view.setAttribute('data-cascade-id', 'beta');
  ui.show(8, ['private B'], true);
  ui.controller.openNavOutline();
  ui.flush();
  assert.notEqual(ui.title(4), 'private A');
  assert.equal(ui.title(8), 'private B');
  ui.view.setAttribute('data-cascade-id', 'alpha');
  ui.show(5, ['prompt five'], true);
  ui.controller.openNavOutline();
  assert.equal(ui.title(4), 'private A');
  assert.notEqual(ui.title(8), 'private B');
  ui.row(2).click();
  ui.controller.destroy();
  assert.equal(ui.timers.size, 0);
});

it('keeps direct jumps on hosts with no native turn dots', () => {
  const ui = mount(0);
  const [first] = ui.show(1, ['alpha', 'beta']);
  ui.controller.openNavOutline();
  assert.equal(ui.rows().length, 2);
  ui.row(1).click();
  assert.equal(first.scrolled, true);
  ui.controller.destroy();
});

it('never attributes old prompts to a new conversation while the host replaces its messages', () => {
  for (const open of [false, true]) {
    const ui = mount(9);
    const [old] = ui.show(4, ['only in the first conversation'], true);
    if (open) ui.controller.openNavOutline();
    else ui.controller.sync({ c: true });
    ui.view.setAttribute('data-cascade-id', 'second');
    ui.controller.sync({ c: true });
    ui.controller.openNavOutline();
    assert.notEqual(ui.title(4), old.textContent);
    ui.show(8, ['second conversation'], true);
    ui.controller.openNavOutline();
    assert.notEqual(ui.title(4), old.textContent);
    assert.equal(ui.title(8), 'second conversation');
    ui.controller.destroy();
  }
});

it('keeps mounted titles on their original turns if the active dot changes before the viewport', () => {
  const ui = mount(24);
  ui.show(23, ['earlier', 'last']);
  ui.controller.openNavOutline();
  ui.row(1).click();
  ui.dots[23].removeAttribute('aria-current');
  ui.dots[0].setAttribute('aria-current', 'true');
  ui.controller.sync({ c: true });
  ui.show(1, ['first']);
  ui.flush();
  assert.equal(ui.title(1), 'first');
  assert.notEqual(ui.title(2), 'last');
  assert.equal(ui.title(24), 'last');
  ui.controller.destroy();
});

it('learns previously mounted titles while closed and resolves recycled native dots when clicked', () => {
  const ui = mount(8);
  ui.show(2, ['visited while closed'], true);
  ui.controller.sync({ c: true });
  ui.show(8, ['latest'], true);
  ui.controller.openNavOutline();
  assert.equal(ui.title(2), 'visited while closed');
  const last = ui.row(8);
  ui.show(1, ['oldest'], true);
  const replacement = ui.dots[7] = element();
  let clicked = false;
  replacement.addEventListener('click', () => { clicked = true; });
  last.click();
  assert.ok(clicked);
  ui.controller.destroy();
});

it('waits for a pending native jump if new messages arrive before the selected dot', () => {
  const ui = mount(24);
  ui.show(23, ['earlier', 'last']);
  ui.controller.openNavOutline();
  ui.row(1).click();
  ui.show(1, ['first']);
  ui.dots[0].removeAttribute('aria-current');
  ui.dots[23].setAttribute('aria-current', 'true');
  ui.controller.sync({ c: true });
  assert.equal(ui.title(24), 'last');
  // A slow host can still report the previous dot after all scheduled refreshes.
  ui.flush();
  ui.controller.sync({ c: true });
  assert.equal(ui.title(24), 'last');
  ui.dots[23].removeAttribute('aria-current');
  ui.dots[0].setAttribute('aria-current', 'true');
  ui.controller.sync({ c: true });
  assert.equal(ui.title(1), 'first');
  assert.equal(ui.title(24), 'last');
  ui.controller.destroy();
});

it('uses rail order for non-numeric and repeated localized labels, without inventing unreachable turns', () => {
  const ui = mount(6);
  for (const dot of ui.dots) {
    dot.setAttribute('aria-label', '2026 Q1');
    dot.removeAttribute('data-turn-index');
  }
  ui.show(5, ['recent', 'latest']);
  ui.controller.openNavOutline();
  assert.deepEqual(ui.rows().map(el => el.getAttribute('data-turn-num')), ['1', '2', '3', '4', '5', '6']);
  assert.equal(ui.title(6), 'latest');
  ui.controller.destroy();
});

it('uses the native index for a partial rail and delegates ambiguous virtual jumps to the host', () => {
  const ui = mount(12);
  ui.show(12, ['at end']);
  const last = ui.dots[11];
  ui.dots.splice(1, 10);
  // Neither dot advertises a total. Only the native zero-based indices survive.
  ui.rail.removeAttribute('data-turn-count');
  for (const dot of ui.dots) dot.removeAttribute('aria-label');
  let clicks = 0;
  last.addEventListener('click', () => { clicks++; });
  ui.controller.openNavOutline();
  assert.deepEqual(ui.rows().map(el => el.getAttribute('data-turn-num')), ['1', '12']);
  assert.equal(ui.title(12), 'at end');
  ui.row(12).click();
  assert.equal(clicks, 1);
  ui.controller.destroy();
});

it('preserves chapter navigation and refreshes the newly expanded turns on demand', () => {
  const ui = mount(8);
  const firstChapter = ui.dots.splice(0, 4);
  const chapter = element({ 'data-group-key': '72', 'aria-label': 'Introduction' });
  const getDots = ui.rail.querySelectorAll;
  ui.rail.querySelectorAll = s => s === '[data-testid="conversation-navigator-group"]' ? [chapter] : getDots(s);
  let clicks = 0;
  chapter.addEventListener('click', () => { clicks++; });
  ui.controller.openNavOutline();
  assert.equal(clicks, 0);
  ui.nodes.get('ag-cs-nav-outline-chapter').click();
  assert.equal(clicks, 1);
  ui.dots.splice(0, ui.dots.length, ...firstChapter);
  ui.show(1, ['introduction']);
  ui.flush();
  assert.equal(ui.title(1), 'introduction');
  assert.equal(clicks, 1);
  ui.controller.destroy();
});
