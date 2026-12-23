// PWA browser QA (PW_E2E=1): the app served under a GitHub-Pages-like subpath (/Physiotraining-/):
//   1. manifest (relative start_url/scope, icons incl. maskable reachable), SW scope = subpath
//   2. offline start: every route renders from the SW cache (precache complete), deep links included
//   3. update flow: a new sw.js → toast „Update verfügbar – neu laden“ → tap → one reload onto the new version;
//      during a training the toast waits until the training screen is left
//   4. a second tab that accepted the update (controllerchange without own tap) → this tab offers „neu laden“ too
//      instead of running old code against the new cache
// Run:  PW_E2E=1 node --test tests/pwa-e2e.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defaults } from '../js/store.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8000 + Math.floor(Math.random() * 900) + 50;
const SUB = 'Physiotraining-';
const URL0 = `http://127.0.0.1:${PORT}/${SUB}/`;

function seed() {
  const d = defaults();
  d.settings.surgeryDate = '2027-01-19';
  d.state.welcomeDone = true;
  d.state.whatsNew = '6.0.0';
  d.state.bandsConfirmed = true;
  d.state.seatNotice = 'seen';
  d.state.equipmentNotice = 'seen';
  return d;
}

const ROUTES = ['#/heute', '#/plan', '#/uebungen', '#/uebung/quad-set', '#/verlauf', '#/mehr', '#/ausruestung', '#/eigene', '#/eigene/neu',
  '#/auswertung', '#/profil', '#/folgetag', '#/mehr/training', '#/mehr/geraete', '#/mehr/op', '#/mehr/stimme', '#/mehr/darstellung', '#/mehr/daten'];

test('PWA: subpath install, offline start, update flow', { skip: !process.env.PW_E2E, timeout: 240_000 }, async () => {
  const require = createRequire(import.meta.url);
  const { chromium } = require('playwright');
  const tmp = mkdtempSync(join(tmpdir(), 'pt-pwa-'));
  const site = join(tmp, SUB);
  execFileSync('mkdir', ['-p', site]);
  for (const f of ['index.html', 'sw.js', 'manifest.webmanifest', 'css', 'fonts', 'js', 'data', 'icons']) execFileSync('cp', ['-r', join(ROOT, f), site]);
  const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], { cwd: tmp, stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 800));
  const browser = await chromium.launch();
  const errors = [];
  try {
    const ctx = await browser.newContext({ viewport: { width: 412, height: 915 } });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|net::ERR_/.test(m.text())) errors.push(m.text()); });
    await page.addInitScript((d) => { try { if (!localStorage.getItem('pt.v1')) localStorage.setItem('pt.v1', JSON.stringify(d)); } catch { /* about:blank */ } }, seed());
    await page.goto(URL0 + '#/heute');
    await page.waitForSelector('.app-loading', { state: 'detached' });

    // ---- 1. manifest + SW scope
    const man = await page.evaluate(async () => {
      const href = document.querySelector('link[rel=manifest]').href;
      const m = await (await fetch(href)).json();
      const icons = await Promise.all(m.icons.map(async (i) => ({ ...i, ok: (await fetch(new URL(i.src, href))).ok })));
      return { m, icons, start: new URL(m.start_url, href).href, scope: new URL(m.scope, href).href };
    });
    assert.equal(man.start, URL0, 'start_url resolves to the subpath');
    assert.equal(man.scope, URL0, 'scope resolves to the subpath');
    assert.ok(man.icons.every((i) => i.ok), 'every manifest icon is reachable');
    assert.ok(man.icons.some((i) => i.purpose === 'maskable' && i.sizes === '512x512'), 'maskable 512 icon');
    assert.ok(man.icons.some((i) => i.purpose === 'any' && i.sizes === '192x192'), 'any 192 icon');
    const scope = await page.evaluate(async () => (await navigator.serviceWorker.ready).scope);
    assert.equal(scope, URL0);
    await page.reload();
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);

    // ---- 2. offline: every route from the cache
    await ctx.setOffline(true);
    for (const r of ROUTES) {
      await page.goto('about:blank');
      await page.goto(URL0 + r);
      await page.waitForSelector('.app-loading', { state: 'detached' });
      await page.waitForTimeout(250);
      assert.equal(await page.locator('[data-fatal], .card:has-text("Hoppla"), .card:has-text("Inhalte nicht geladen")').count(), 0, `offline route ${r} renders`);
    }
    await page.goto(URL0 + '#/session?workout=p1-a');
    await page.waitForSelector('[data-act="pre-go"]');
    await ctx.setOffline(false);

    // ---- 3. update flow (toast deferred during a training)
    const oldVersion = await page.evaluate(() => new Promise((res) => { const ch = new MessageChannel(); ch.port1.onmessage = (e) => res(e.data); navigator.serviceWorker.controller.postMessage({ type: 'GET_VERSION' }, [ch.port2]); }));
    const swPath = join(site, 'sw.js');
    writeFileSync(swPath, readFileSync(swPath, 'utf8').replace(/const CACHE_VERSION = '[^']+';/, "const CACHE_VERSION = 'test-next';"));
    await page.evaluate(async () => { const reg = await navigator.serviceWorker.getRegistration(); await reg.update(); });
    await page.waitForFunction(async () => !!(await navigator.serviceWorker.getRegistration()).waiting, null, { timeout: 15_000 });
    await page.waitForTimeout(300);
    assert.equal(await page.locator('.toast--update').count(), 0, 'no update toast during a training');
    await page.goto(URL0 + '#/heute');
    await page.waitForSelector('.toast--update [data-sw-reload]', { timeout: 5000 });
    assert.match(await page.textContent('.toast--update'), /Update verfügbar/);
    let loads = 0;
    page.on('load', () => { loads += 1; });
    const reloaded = page.waitForEvent('load');
    await page.click('[data-sw-reload]');
    await reloaded;
    await page.waitForSelector('.app-loading', { state: 'detached' });
    await page.waitForTimeout(1000);
    const newVersion = await page.evaluate(() => new Promise((res) => { const ch = new MessageChannel(); ch.port1.onmessage = (e) => res(e.data); navigator.serviceWorker.controller.postMessage({ type: 'GET_VERSION' }, [ch.port2]); }));
    assert.notEqual(newVersion, oldVersion);
    assert.equal(newVersion, 'test-next');
    assert.equal(loads, 1, 'exactly one reload');

    // ---- 4. second tab accepts → first tab is told to reload (no silent version mix)
    const page2 = await ctx.newPage();
    page2.on('pageerror', (e) => errors.push(String(e)));
    await page2.goto(URL0 + '#/plan');
    await page2.waitForSelector('.app-loading', { state: 'detached' });
    writeFileSync(swPath, readFileSync(swPath, 'utf8').replace(/const CACHE_VERSION = '[^']+';/, "const CACHE_VERSION = 'test-next-2';"));
    await page.evaluate(async () => { const reg = await navigator.serviceWorker.getRegistration(); await reg.update(); });
    await page.waitForSelector('.toast--update [data-sw-reload]', { timeout: 15_000 });
    await page2.waitForSelector('.toast--update [data-sw-reload]', { timeout: 15_000 });
    const p2loaded = page2.waitForEvent('load');
    await page2.click('[data-sw-reload]');
    await p2loaded;
    // tab 1 did not tap: it must still offer the reload (now for the active new version) and reload when tapped
    await page.waitForTimeout(800);
    await page.waitForSelector('.toast--update [data-sw-reload]', { timeout: 5000 });
    const p1loaded = page.waitForEvent('load');
    await page.click('[data-sw-reload]');
    await p1loaded;
    await page.waitForSelector('.app-loading', { state: 'detached' });
    const v1 = await page.evaluate(() => new Promise((res) => { const ch = new MessageChannel(); ch.port1.onmessage = (e) => res(e.data); navigator.serviceWorker.controller.postMessage({ type: 'GET_VERSION' }, [ch.port2]); }));
    assert.equal(v1, 'test-next-2');
    assert.deepEqual(errors, []);
    await ctx.close();
  } finally {
    await browser.close();
    server.kill();
    rmSync(tmp, { recursive: true, force: true });
  }
});
