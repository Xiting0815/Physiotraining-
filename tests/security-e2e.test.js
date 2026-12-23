// Security / privacy browser QA (PW_E2E=1): poisoned user data (as it could arrive from an imported backup or the
// Drive sync file) is rendered on every screen without executing script or loading external resources, and the
// Content-Security-Policy of index.html does not break the app (no violations on any route, GIS script allowed).
// Run:  PW_E2E=1 node --test tests/security-e2e.test.js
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

const P = `"><img src=x onerror="window.__xss=(window.__xss||0)+1">'<svg onload="window.__xss=(window.__xss||0)+1"></svg>`;
const LEAK = 'https://leak.example.invalid/x.png';

function poisoned() {
  const d = defaults();
  const now = new Date();
  const iso = (ms) => new Date(now.getTime() - ms).toISOString();
  d.settings.surgeryDate = '2027-01-19';
  d.settings.ownedEquipment = ['rowing-machine', 'sling-trainer', 'chair-fixed'];
  d.settings.bands = d.settings.bands.map((b, i) => (i === 0 ? { ...b, label: P, color: `red;background-image:url(${LEAK})` } : b));
  d.settings.sync = { ...d.settings.sync, deviceName: P, clientId: P, lastError: P };
  d.state.welcomeDone = true;
  d.state.whatsNew = '6.0.0';
  d.state.bandsConfirmed = true;
  d.state.seatNotice = 'seen';
  d.state.equipmentNotice = 'seen';
  d.state.badges = { [P]: iso(1000) };
  d.state.exerciseLevels = { [P]: 1 };
  d.state.remoteActiveSession = { deviceName: P, workoutName: P, startedAt: iso(60e3) };
  d.state.nextDayReminder = { sessionId: 's-x', dueAt: iso(1000), text: P };
  d.state.customWorkouts = [{
    id: 'cw-evil', name: P, kind: 'custom', createdAt: iso(1e6), updatedAt: iso(1e6),
    warmup: [{ exerciseId: 'ankle-pumps', note: P }],
    blocks: [{ id: 'knee', title: P, items: [{ exerciseId: 'quad-set', note: P }, { exerciseId: P }] }, { id: 'archery', title: P, items: [] }],
    cooldown: [],
  }];
  d.sessions = [{
    id: 's-evil', workoutId: 'cw-evil', workoutName: P, phaseId: 'p1-basis', kind: 'custom', status: 'done',
    startedAt: iso(30 * 3600e3), endedAt: iso(29.5 * 3600e3), taper: false,
    pre: { pain: 1, swelling: 0, mechanical: { locking: false, givingWay: false }, nightPain: false, swellingOver48h: false },
    exercises: [
      { exerciseId: 'quad-set', section: 'knee', level: 0, painDuring: 1, sharpPain: false, rpe: null, skipped: false, sets: [{ done: true, reps: 10, hold: 5, band: d.settings.bands[0].id, at: iso(29.8 * 3600e3) }] },
      { exerciseId: P, section: 'knee', level: 0, painDuring: 1, sharpPain: false, rpe: null, skipped: false, sets: [{ done: true, reps: 10, band: P, at: iso(29.8 * 3600e3) }] },
    ],
    post: { pain: 1, swelling: 0, rpe: 5, note: P },
    nextDay: null,
    traffic: { provisional: 'green', final: null, reasons: [P] },
    recommendations: [{ exerciseId: P, action: 'progress', fromLevel: 0, toLevel: 1, toExerciseId: P, reason: P, status: 'pending' }],
    xpEarned: 10, score: { points: 1, max: 2 },
  }];
  d.state.records = { longestHold: { exerciseId: P, seconds: 30, sessionId: 's-evil', at: iso(1e6) }, mostReps: null, strongestBand: { exerciseId: P, band: P, rank: 1, at: iso(1e6) } };
  return d;
}

const ROUTES = ['#/heute', '#/plan', '#/uebungen', `#/uebung/${encodeURIComponent(P)}`, '#/uebung/quad-set', '#/verlauf', '#/mehr',
  '#/mehr?focus=sync', '#/mehr/training', '#/mehr/geraete', '#/mehr/op', '#/mehr/stimme', '#/mehr/darstellung', '#/mehr/daten', '#/ausruestung', '#/eigene', '#/eigene/cw-evil', `#/eigene/${encodeURIComponent(P)}`, '#/auswertung', '#/profil',
  '#/folgetag', '#/session?workout=cw-evil', `#/session?workout=${encodeURIComponent(P)}`];

test('poisoned data renders inertly on every screen; CSP causes no violations', { skip: !process.env.PW_E2E, timeout: 240_000 }, async () => {
  const require = createRequire(import.meta.url);
  const { chromium } = require('playwright');
  const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], { cwd: ROOT, stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 800));
  const browser = await chromium.launch();
  try {
    // ---- 1. CSP is present and strict
    const ctx = await browser.newContext({ viewport: { width: 412, height: 915 } });
    const page = await ctx.newPage();
    const external = [];
    const errors = [];
    page.on('request', (r) => { const u = r.url(); if (!u.startsWith(URL0) && !u.startsWith('data:') && !u.startsWith('blob:')) external.push(u); });
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.route('**/*', (route) => {
      const u = route.request().url();
      if (u.startsWith(URL0) || u.startsWith('data:') || u.startsWith('blob:')) return route.continue();
      return route.abort();
    });
    await page.addInitScript((d) => {
      window.__csp = [];
      document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(`${e.violatedDirective} ${e.blockedURI}`));
      if (!sessionStorage.getItem('seeded')) { localStorage.setItem('pt.v1', JSON.stringify(d)); sessionStorage.setItem('seeded', '1'); }
    }, poisoned());
    await page.goto(URL0 + '#/heute');
    const csp = await page.getAttribute('meta[http-equiv="Content-Security-Policy"]', 'content');
    assert.ok(csp, 'index.html carries a CSP meta tag');
    assert.match(csp, /default-src 'self'/);
    assert.match(csp, /script-src 'self' https:\/\/accounts\.google\.com/);
    assert.match(csp, /object-src 'none'/);
    assert.doesNotMatch(csp, /script-src[^;]*'unsafe-(inline|eval)'/, 'no inline/eval scripts allowed');

    // ---- 2. every route with poisoned data: no script execution, no external request, no CSP violation
    for (const r of ROUTES) {
      await page.goto(URL0 + r);
      await page.waitForTimeout(600);
      // open every <details> to render lazy content
      await page.$$eval('details', (els) => els.forEach((e) => { e.open = true; })).catch(() => {});
      await page.waitForTimeout(150);
      const xss = await page.evaluate(() => window.__xss || 0);
      assert.equal(xss, 0, `no script executed on ${r}`);
      const imgs = await page.$$eval('img[src="x"], svg[onload]', (els) => els.length);
      assert.equal(imgs, 0, `payload not parsed as markup on ${r}`);
      const v = await page.evaluate(() => window.__csp.splice(0));
      assert.deepEqual(v, [], `no CSP violations on ${r}`);
    }
    assert.deepEqual(external.filter((u) => u.includes('leak.example')), [], 'band colour cannot load external resources');

    // ---- 3. stored band colour was sanitised (only colour values survive)
    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('pt.v1')));
    assert.doesNotMatch(String(stored.settings.bands[0].color ?? ''), /url\(|;/);

    // ---- 4. the Google sign-in script is allowed by the CSP (mocked, never reaches Google)
    await page.unroute('**/*');
    await page.route('https://accounts.google.com/gsi/client', (route) => route.fulfill({
      status: 200, contentType: 'text/javascript', body: 'window.__gisLoaded = true;',
    }));
    await page.evaluate(() => new Promise((resolve) => {
      const s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client';
      s.onload = resolve; s.onerror = resolve;
      document.head.appendChild(s);
    }));
    assert.equal(await page.evaluate(() => window.__gisLoaded === true), true, 'GIS script loads under the CSP');
    const blocked = await page.evaluate(() => new Promise((resolve) => {
      const s = document.createElement('script');
      s.src = 'https://evil.example.invalid/x.js';
      s.onload = () => resolve(false); s.onerror = () => resolve(true);
      document.head.appendChild(s);
    }));
    assert.equal(blocked, true, 'foreign scripts are blocked');
    assert.ok((await page.evaluate(() => window.__csp)).some((x) => /script-src/.test(x) && /evil\.example/.test(x)), 'CSP reported the foreign script');
    assert.deepEqual(errors, [], 'no page errors');
    await ctx.close();
  } finally {
    await browser.close();
    server.kill();
  }
});
