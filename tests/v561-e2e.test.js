// v5.6.1 browser QA (PW_E2E=1): button contrast in all themes, pain card, big side label, spoken side + rep count,
// rest phase after the operation. Screenshots go to $PW_SHOTS (default: OS temp dir).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defaults } from '../js/store.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8000 + Math.floor(Math.random() * 900) + 50;
const SHOTS = process.env.PW_SHOTS || tmpdir();
const URL0 = `http://127.0.0.1:${PORT}/`;
const E2E = { skip: !process.env.PW_E2E, timeout: 180_000 };
let server, browser;

before(async () => {
  if (!process.env.PW_E2E) return;
  const { chromium } = createRequire(import.meta.url)('playwright');
  server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], { cwd: ROOT, stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 800));
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); server?.kill(); });

const MOCK = () => {
  window.__utter = [];
  const synth = {
    speaking: false, paused: false, pending: false,
    getVoices: () => [{ name: 'Mock Deutsch', lang: 'de-DE', localService: true, default: true }],
    addEventListener() {}, removeEventListener() {},
    speak(u) { if (String(u.text).trim()) window.__utter.push({ text: u.text, t: Date.now() }); setTimeout(() => u.onend?.(), 350); },
    cancel() {}, resume() {},
  };
  Object.defineProperty(window, 'speechSynthesis', { value: synth, configurable: true });
  window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
};

function user(patch = () => {}) {
  const d = defaults();
  d.settings.ownedEquipment = ['office-chair', 'rowing-machine', 'sling-trainer', 'door-anchor', 'band-handles', 'balance-pad', 'swing-platform'];
  Object.assign(d.state, { welcomeDone: true, bandsConfirmed: true, seatNotice: 'seen', equipmentNotice: 'seen' });
  patch(d);
  return d;
}

/** Open the app with stored data; `scheme` = system theme, `now` = frozen start date. */
async function open(data, hash, { scheme = 'light', now, width = 412, height = 855 } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, colorScheme: scheme, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') page.errors.push(m.text()); });
  if (now) await page.clock.install({ time: new Date(now) });
  await page.addInitScript(MOCK);
  await page.addInitScript((d) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('pt.v1', JSON.stringify(d)); sessionStorage.setItem('seeded', '1'); } }, data);
  await page.goto(URL0 + hash);
  return { page, ctx };
}
const stored = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('pt.v1')));

/** Worst contrast of an element's text against its background colour / gradient stops. */
const contrastOf = (page, sel) => page.$eval(sel, (el) => {
  const nums = (c) => c.match(/[\d.]+/g).map(Number);
  const lum = ([r, g, b]) => { const f = (v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const cs = getComputedStyle(el);
  const stops = cs.backgroundImage.match(/rgba?\([^)]+\)/g) || [cs.backgroundColor];
  const t = lum(nums(cs.color));
  return Math.min(...stops.map((s) => { const b = lum(nums(s)); return (Math.max(t, b) + 0.05) / (Math.min(t, b) + 0.05); }));
});

test('rowing start button: contrast ≥ 4.5:1 in light, dark, auto-light and auto-dark', E2E, async () => {
  for (const [theme, scheme] of [['light', 'dark'], ['dark', 'light'], ['system', 'light'], ['system', 'dark']]) {
    const { page, ctx } = await open(user((d) => { d.settings.theme = theme; }), '#/session?workout=p1-row', { scheme });
    await page.waitForSelector('[data-act="pre-go"].btn--accent');
    const c = await contrastOf(page, '[data-act="pre-go"]');
    assert.ok(c >= 4.5, `theme ${theme} / system ${scheme}: ${c.toFixed(2)}`);
    await page.evaluate(() => { document.body.insertAdjacentHTML('beforeend', '<button id="chk" class="set-check set-check--archery is-done"><svg class="set-check__icon"></svg></button><button id="shp" class="btn btn--danger ses-sharp" aria-pressed="true">x</button>'); });
    await page.waitForTimeout(400);
    const tick = await page.evaluate(() => { const b = document.getElementById('chk'); b.style.color = getComputedStyle(b.firstElementChild).stroke; return b.style.color; });
    assert.ok(tick);
    for (const s of ['#chk', '#shp']) assert.ok(await contrastOf(page, s) >= 4.5, `${s} theme ${theme} / system ${scheme}: ${(await contrastOf(page, s)).toFixed(2)}`);
    await page.screenshot({ path: join(SHOTS, `v561-row-${theme}-${scheme}.png`) });
    await ctx.close();
  }
});
