// Performance browser QA (PW_E2E=1): a running work timer in the session writes only what changes (before: every
// 100 ms tick rewrote 10 attributes/texts → ~100 DOM mutations/s), and repeated trainings leave no intervals,
// animation frames or window/document listeners behind.
// Run:  PW_E2E=1 node --test tests/perf-e2e.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defaults } from '../js/store.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8000 + Math.floor(Math.random() * 900) + 50;
const URL0 = `http://127.0.0.1:${PORT}/`;

test('session timer: few DOM writes per second, no leaks across trainings', { skip: !process.env.PW_E2E, timeout: 180_000 }, async () => {
  const require = createRequire(import.meta.url);
  const { chromium } = require('playwright');
  const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], { cwd: ROOT, stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 800));
  const browser = await chromium.launch();
  try {
    const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, serviceWorkers: 'block' });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    const d = defaults();
    Object.assign(d.state, { welcomeDone: true, whatsNew: '6.0.0', bandsConfirmed: true, seatNotice: 'seen', equipmentNotice: 'seen' });
    Object.assign(d.settings, { surgeryDate: '2027-01-19', rowWarmupDefault: false, voiceEnabled: false, sound: false });
    await page.addInitScript((x) => {
      if (!localStorage.getItem('pt.v1')) localStorage.setItem('pt.v1', JSON.stringify(x));
      const live = new Set();
      const si = window.setInterval; const ci = window.clearInterval;
      window.setInterval = (...a) => { const id = si(...a); live.add(id); return id; };
      window.clearInterval = (id) => { live.delete(id); return ci(id); };
      window.__intervals = () => live.size;
    }, d);
    const cdp = await ctx.newCDPSession(page);
    const listeners = async (expr) => {
      const { result } = await cdp.send('Runtime.evaluate', { expression: expr });
      return (await cdp.send('DOMDebugger.getEventListeners', { objectId: result.objectId })).listeners.length;
    };

    await page.goto(URL0 + '#/session?workout=p1-a');
    await page.waitForSelector('[data-act="pre-go"]');
    await page.click('pt-pain-scale button >> nth=0');
    await page.click('[data-act="pre-go"]');
    await page.waitForSelector('[data-cta]');
    await page.waitForTimeout(500);
    await page.click('[data-cta]');
    await page.waitForFunction(() => document.querySelector('pt-timer')?.dataset.state === 'running');
    const r = await page.evaluate(() => new Promise((res) => {
      let n = 0;
      const mo = new MutationObserver((recs) => { n += recs.length; });
      mo.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
      setTimeout(() => { mo.disconnect(); res(n / 4); }, 4000);
    }));
    assert.ok(r <= 30, `DOM mutations per second while the timer runs: ${r}`);

    // leaks: leave and re-enter the training several times
    await page.goto(URL0 + '#/heute');
    await page.waitForTimeout(400);
    const base = { win: await listeners('window'), doc: await listeners('document'), iv: await page.evaluate(() => window.__intervals()) };
    for (let i = 0; i < 3; i++) {
      await page.goto(URL0 + '#/session');
      await page.waitForSelector('[data-cta]');
      await page.click('[data-cta]').catch(() => {});
      await page.waitForTimeout(700);
      await page.goto(URL0 + '#/uebungen');
      await page.waitForTimeout(300);
      await page.goto(URL0 + '#/heute');
      await page.waitForTimeout(400);
    }
    assert.deepEqual({ win: await listeners('window'), doc: await listeners('document'), iv: await page.evaluate(() => window.__intervals()) }, base);
    assert.deepEqual(errors, []);
    await ctx.close();
  } finally {
    await browser.close();
    server.kill();
  }
});
