// 6.0.0 „Volle Passe“ (SPEC §23): Heute states, navigation and layers, every setting reachable, layout and contrast of
// all screens, „Neu in dieser Version“ and the update from 5.6.1. Run: PW_E2E=1 node --test tests/v6-e2e.test.js
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, extname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defaults } from '../js/store.js';

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const E2E = { skip: process.env.PW_E2E ? false : 'set PW_E2E=1', timeout: 900_000 };
const NOW = '2026-12-22T17:00:00Z'; // Tuesday
const V561 = 'bce2fe8';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };

/** Static server whose folder can be switched while it runs (= a deployment). */
function serve(dir) {
  const s = { dir };
  s.server = http.createServer((req, res) => {
    let p = normalize(decodeURIComponent(req.url.split('?')[0]));
    if (p.endsWith('/')) p += 'index.html';
    const file = join(s.dir, p);
    if (!file.startsWith(s.dir) || !existsSync(file)) { res.writeHead(404).end(); return; }
    try { const body = readFileSync(file); res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache' }).end(body); } catch { res.writeHead(404).end(); }
  });
  return new Promise((r) => s.server.listen(0, '127.0.0.1', () => { s.url = `http://127.0.0.1:${s.server.address().port}/`; r(s); }));
}

let browser, site;
before(async () => {
  if (!process.env.PW_E2E) return;
  const { chromium } = createRequire(import.meta.url)('playwright');
  site = await serve(ROOT);
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); site?.server.close(); site?.server.closeAllConnections(); });

const unit = (day, kind, workoutId, light = 'green', extra = {}) => ({
  id: `s-${day}-${kind}`, workoutId, phaseId: 'p1-basis', kind, status: 'done', startedAt: `${day}T16:00:00.000Z`, endedAt: `${day}T16:28:00.000Z`,
  pre: { pain: 1, swelling: 0 }, post: { pain: 1, swelling: 0, rpe: 7 }, nextDay: { pain: 1, swelling: 0, stiffness: 0 }, exercises: [],
  traffic: { provisional: light, final: light, reasons: [] }, recommendations: [], xpEarned: 60, ...(kind === 'cardio' ? { rowing: { durationSec: 960, distanceM: 3200 } } : {}), ...extra,
});
function user(patch = () => {}) {
  const d = defaults();
  Object.assign(d.settings, { surgeryDate: '2027-01-19', shoulderImpingement: true, prehabStart: '2026-10-20', ownedEquipment: ['office-chair', 'rowing-machine', 'sling-trainer', 'door-anchor', 'band-handles', 'balance-pad', 'massage-stick'] });
  d.settings._updatedAt = { surgeryDate: '2026-11-21T09:00:00.000Z' };
  Object.assign(d.state, { welcomeDone: true, bandsConfirmed: true, seatNotice: 'seen', equipmentNotice: 'seen', whatsNew: '6.0.0', nextWorkoutId: 'p1-b', xp: 900 });
  d.sessions = [unit('2026-12-14', 'strength', 'p1-a'), unit('2026-12-15', 'cardio', 'p1-row'), unit('2026-12-16', 'strength', 'p1-b'), unit('2026-12-18', 'strength', 'p1-c', 'yellow'), unit('2026-12-20', 'cardio', 'p1-row'), unit('2026-12-21', 'strength', 'p1-a')];
  patch(d);
  return d;
}
async function open(data, hash = '#/heute', { width = 412, height = 855, scheme = 'dark', now = NOW, url = site.url, ctxOpts = {} } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, colorScheme: scheme, serviceWorkers: 'block', timezoneId: 'Europe/Berlin', locale: 'de-DE', ...ctxOpts });
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') page.errors.push(m.text()); });
  if (now) await page.clock.setFixedTime(new Date(now));
  await page.addInitScript((d) => { if (!localStorage.getItem('pt.v1')) localStorage.setItem('pt.v1', JSON.stringify(d)); }, data);
  await page.goto(url + hash);
  await page.waitForFunction(() => document.querySelector('#app')?.innerText.length > 20);
  await page.waitForTimeout(150);
  return { page, ctx };
}
const stored = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('pt.v1')));
const go = async (page, hash) => { await page.evaluate((h) => { location.hash = h; }, hash); await page.waitForTimeout(350); };
const overflow = (page) => page.evaluate(() => [document.documentElement.scrollHeight - innerHeight, document.documentElement.scrollWidth - innerWidth]);

const ACTIVE = (d) => {
  const e = (exerciseId, section) => ({ exerciseId, section, level: 0, sets: [], painDuring: null, rpe: null, skipped: false, plannedSets: 2 });
  d.state.activeSession = { id: 'x', workoutId: 'p1-b', phaseId: 'p1-basis', status: 'active', kind: 'strength', startedAt: '2026-12-22T16:35:00Z', pausedMs: 0, pre: { pain: 1, swelling: 0 }, exercises: [e('quad-set', 'knee'), e('mini-squat', 'knee'), e('breathing-reset', 'cooldown')], cursor: { index: 1, set: 0, step: 'exercise' } };
};
const lastOpen = (d) => { const s = d.sessions.at(-1); s.nextDay = null; s.traffic.final = null; };
const afterOp = (daysAgo, cleared, phaseId) => (d) => {
  const t = new Date(`${NOW.slice(0, 10)}T12:00:00Z`); t.setUTCDate(t.getUTCDate() - daysAgo);
  d.settings.surgeryDate = t.toISOString().slice(0, 10);
  d.settings._updatedAt.surgeryDate = '2026-12-01T00:00:00.000Z';
  d.sessions = [];
  d.state.phaseHistory = [{ phaseId: 'p1-basis', startedAt: '2026-10-20' }];
  if (phaseId) d.state.phaseId = phaseId;
  if (cleared) d.state.postOpClearance = { confirmedAt: '2026-12-21T09:00:00Z', note: '' };
};

test('Heute: every state on one screen, one main button, the right message', E2E, async () => {
  /** @type {[string, (d: any) => void, string, RegExp, RegExp|null][]} */
  const states = [
    ['rowing day after strength', () => {}, 'train', /Heute: .*Rudern/, /Los geht’s/],
    ['strength day', (d) => { d.sessions.pop(); }, 'train', /Heute: Kraft B/, /Los geht’s/],
    ['trained today', (d) => { d.sessions.push(unit('2026-12-22', 'cardio', 'p1-row', 'green', { startedAt: '2026-12-22T08:00:00Z' })); }, 'done', /./, null],
    ['running training', ACTIVE, 'resume', /Kraft B läuft[\s\S]*Übung 2 von 3/, /Weiter trainieren/],
    ['running training beats the knee question', (d) => { lastOpen(d); ACTIVE(d); }, 'resume', /Kraft B läuft/, /Weiter trainieren/],
    ['only two strength goals', (d) => { d.settings.weeklyGoal = 2; }, 'train', /von 5 Pfeilen/, /Los geht’s/],
    ['operation day', afterOp(0, false), 'opday', /Heute ist die OP/, null],
    ['day 21 with clearance', afterOp(21, true, 'p4-entlastung'), 'postop', /21\s+von 42 Tagen\s+Entlastung/, /Los geht’s|Übungen/],
    ['day 43, clearance, phase still before the operation', afterOp(43, true), 'after', /nächste Plan|Physio/, null],
  ];
  for (const [name, patch, mode, text, cta] of states) {
    for (const [w, h] of [[412, 855], [800, 1280], [1280, 800]]) {
      const { page, ctx } = await open(user(patch), '#/heute', { width: w, height: h });
      const tag = `${name} ${w}×${h}`;
      const got = await page.getAttribute('.hd', 'data-mode');
      assert.ok(got === mode || (mode === 'done' && got !== 'train') , `${tag}: ${got}`);
      const t = await page.innerText('#app');
      assert.match(t, text, tag);
      assert.ok(await page.locator('.hd-cta').count() <= 1, `${tag}: at most one main button`);
      if (cta) assert.match(await page.innerText('.hd-cta'), cta, tag);
      const [sh, sw] = await overflow(page);
      assert.ok(sh <= 0 && sw <= 0, `${tag}: scroll ${sh}/${sw}`);
      if (mode === 'after') {
        assert.equal(await page.locator('a[href*="session?workout=p1"], a[href*="session?workout=p2"], a[href*="session?workout=p3"]').count(), 0, `${tag}: nothing from before the operation`);
        if (await page.locator('[data-act="other"]').count()) { await page.click('[data-act="other"]'); assert.equal(await page.locator('a[href*="session?workout=p1"]').count(), 0); }
      }
      assert.deepEqual(page.errors, [], tag);
      await ctx.close();
    }
  }
});

test('Heute: knee question first, the answer changes the recommendation, skipping works', E2E, async () => {
  {
    const { page, ctx } = await open(user((d) => { lastOpen(d); }));
    assert.match(await page.innerText('h1'), /Wie geht es dem Knie heute/);
    assert.equal(await page.locator('a[href*="session?workout="]').count(), 0, 'no recommendation before the answer');
    await page.click('pt-pain-scale button[data-v="7"]');
    await page.click('[data-act="nd-save"]');
    await page.waitForSelector('dialog[open]');
    assert.match(await page.innerText('dialog[open]'), /Rot/);
    await page.click('dialog[open] [data-close]');
    await page.waitForSelector('.hd:not([data-mode="ask"])');
    const s = (await stored(page)).sessions.at(-1);
    assert.equal(s.nextDay.pain, 7);
    assert.equal(s.traffic.final, 'red');
    assert.doesNotMatch(await page.innerText('#app'), /Heute: Kraft/);
    await ctx.close();
  }
  const { page, ctx } = await open(user((d) => { lastOpen(d); }));
  await page.click('[data-act="nd-skip"]');
  await page.waitForSelector('a.hd-cta[href*="session?workout="]');
  await page.reload();
  await page.waitForSelector('a.hd-cta', { timeout: 5000 }); // stays skipped today …
  await page.click('.hd-hint');
  assert.equal(await page.locator('dialog[open] a[href="#/folgetag"]').count(), 1, '… and can be made up for');
  await ctx.close();
});

test('„Etwas anderes machen“ holds everything that can be started today', E2E, async () => {
  const { page, ctx } = await open(user((d) => { d.state.customWorkouts = [{ id: 'cw-1', name: 'Mein Abend', createdAt: '2026-11-01T10:00:00Z', items: [{ exerciseId: 'quad-set', level: 0, sets: 1 }] }]; }));
  await page.click('[data-act="other"]');
  const kinds = await page.$$eval('dialog[open] a[data-start]', (as) => as.map((a) => a.dataset.start));
  for (const k of ['strength', 'cardio', 'short', 'relief', 'balance', 'breath', 'custom']) assert.ok(kinds.includes(k), `${k} missing: ${kinds}`);
  assert.equal(kinds.filter((k) => k === 'strength').length, 3, 'A, B and C');
  await page.click('dialog[open] a[href*="workout=p1-c"]');
  await page.waitForSelector('[data-act="pre-go"]');
  assert.equal(await page.locator('dialog[open]').count(), 0);
  assert.deepEqual(page.errors, []);
  await ctx.close();
});

test('navigation: three tabs and a gear, old addresses, Back closes the sheet first', E2E, async () => {
  const { page, ctx } = await open(user());
  assert.deepEqual(await page.$$eval('.tabbar__item', (a) => a.filter((x) => x.getBoundingClientRect().width).map((x) => x.textContent.trim())), ['Heute', 'Plan', 'Fortschritt']);
  await page.click('.gear');
  await page.waitForFunction(() => document.body.dataset.view === 'settings');
  await page.goBack();
  await page.waitForFunction(() => document.body.dataset.view === 'today');
  await page.click('[data-act="other"]');
  await page.waitForSelector('dialog[open]');
  await page.goBack();
  await page.waitForFunction(() => !document.querySelector('dialog[open]'));
  assert.equal(await page.evaluate(() => location.hash), '#/heute', 'still on Heute');
  await page.click('.tabbar__item[data-tab="plan"]');
  await page.waitForFunction(() => document.body.dataset.view === 'plan');
  await page.goBack();
  await page.waitForFunction(() => document.body.dataset.view === 'today');
  for (const [hash, view] of [['#/verlauf', 'history'], ['#/mehr', 'settings'], ['#/mehr?focus=sync', 'settings'], ['#/profil', 'settings'], ['#/auswertung', 'insights'], ['#/uebungen', 'exercises'], ['#/uebung/quad-set', 'exercise-detail'], ['#/ausruestung', 'equipment'], ['#/eigene', 'custom-workouts'], ['#/folgetag', 'next-day'], ['#/gibt-es-nicht', 'today']]) {
    await go(page, hash);
    await page.waitForFunction((v) => document.body.dataset.view === v, view, { timeout: 5000 }).catch(() => assert.fail(`${hash} → ${view}`));
  }
  const manifest = JSON.parse(readFileSync(join(ROOT, 'manifest.webmanifest'), 'utf8'));
  for (const s of manifest.shortcuts || []) { await page.goto(site.url + s.url.replace(/^\.\//, '')); await page.waitForTimeout(400); assert.equal(await page.locator('[data-fatal], [data-err]').count(), 0, s.url); }
  assert.deepEqual(page.errors, []);
  await ctx.close();
  const t = await open(user(), '#/heute', { width: 1280, height: 800 });
  const rail = await t.page.$eval('.tabbar', (e) => { const r = e.getBoundingClientRect(); return [r.left, r.width, r.height]; });
  assert.ok(rail[0] === 0 && rail[1] < 200 && rail[2] > 600, `rail on the left: ${rail}`);
  await t.ctx.close();
});

test('every setting of 5.6.1 can be reached and changed', E2E, async () => {
  for (const width of [412, 1280]) {
    const { page, ctx } = await open(user(), '#/mehr', { width, height: 855 });
    const val = async (path) => path.split('.').reduce((o, k) => o?.[k], (await stored(page)).settings);
    const page1 = async (id) => { await go(page, '#/mehr'); await page.click(`a[href="#/mehr/${id}"]`); await page.waitForTimeout(250); };
    const plus = async (key, path, step = 1, dir = 1) => { const a = await val(path); await page.click(`[data-stepper="${key}"] [data-delta="${dir}"]`); assert.equal(await val(path), a + step * dir, key); };
    const flip = async (name) => { const a = await val(name) !== false; await page.click(`input[name="${name}"]`); assert.equal(await val(name), !a, name); };
    const pick = async (name, v, want = v) => { await page.locator(`input[name="${name}"][value="${v}"]`).check({ force: true }); assert.equal(await val(name), want, name); };
    await page1('training');
    await plus('weeklyGoal', 'weeklyGoal'); await plus('cardioGoalPerWeek', 'cardioGoalPerWeek');
    await flip('autoAdvance'); await flip('rowWarmupDefault');
    await page.click('input[name="rowFinisherDefault"]'); assert.equal(await val('rowFinisherDefault'), true);
    await page.selectOption('[name="restDefault"]', { index: 2 }); assert.equal(typeof await val('restDefault'), 'number');
    await page.fill('[name="weightKg"]', '84,5'); await page.press('[name="weightKg"]', 'Tab'); assert.equal(await val('profile.weightKg'), 84.5);
    await page1('geraete');
    assert.equal(await page.locator('[data-my-equipment][href="#/ausruestung"]').count(), 1);
    const bands = (await val('bands')).map((b) => b.id).join();
    await page.locator('[data-band][data-dir="1"]').first().click(); assert.notEqual((await val('bands')).map((b) => b.id).join(), bands);
    await page.click('[data-band-reset]');
    await page1('op');
    await plus('greenMax', 'painThresholds.greenMax'); await plus('yellowMax', 'painThresholds.yellowMax'); await plus('greenStreakToProgress', 'painThresholds.greenStreakToProgress');
    await plus('shoulderMaxElevationDeg', 'shoulderMaxElevationDeg', 5);
    await flip('shoulderImpingement');
    await page.click('[data-thr-reset]'); assert.equal(await val('painThresholds.greenMax'), 2);
    await page.fill('[name="surgeryDate"]', '2027-01-20'); await page.press('[name="surgeryDate"]', 'Tab'); assert.equal(await val('surgeryDate'), '2027-01-20');
    await page.click('[data-clear-date]'); await page.waitForTimeout(200);
    if (await page.locator('dialog[open]').count()) await page.locator('dialog[open] button').last().click();
    await page1('stimme');
    await flip('vibration'); await flip('beepsWithVoice'); await pick('voiceRate', '1.2', 1.2);
    assert.ok(await page.locator('input[name="voiceVolume"]').count() > 1 && await page.locator('[data-voice-test]').count());
    await flip('voiceEnabled'); await flip('sound');
    await page1('darstellung');
    await pick('theme', 'light'); await page.locator('input[name="fontScale"]').last().check({ force: true }); assert.ok(await val('fontScale') > 1);
    await page1('daten');
    for (const sel of ['[data-sync-card]', '[name="syncDeviceName"]', '[name="syncClientId"]', '[data-export]', 'input[name="importMode"][value="merge"]', '[data-import]', '[data-reset]']) assert.ok(await page.locator(sel).count(), sel);
    await go(page, '#/mehr');
    await page.click('[data-safety]'); assert.match(await page.innerText('dialog[open]'), /blockiert/); await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    await page.click('[data-whats-new]'); assert.match(await page.innerText('dialog[open]'), /Neu in dieser Version/);
    assert.deepEqual(page.errors, []);
    await ctx.close();
  }
});

const ROUTES = ['heute', 'plan', 'verlauf', 'auswertung', 'uebungen', 'uebung/quad-set', 'uebung/band-draw-hold', 'eigene', 'eigene/neu', 'ausruestung', 'folgetag', 'mehr', 'mehr/training', 'mehr/geraete', 'mehr/op', 'mehr/stimme', 'mehr/darstellung', 'mehr/daten', 'session?workout=p1-b', 'session?workout=p1-row', 'session?workout=gibtsnicht'];

/** Text below 4.5:1 (3:1 from 24 px); disabled controls, drawings and hidden parts do not count. */
const CONTRAST = () => {
  const P = (c) => { const v = (c.match(/-?[\d.]+/g) || [0, 0, 0, 0]).map(Number); return c.startsWith('color(srgb') ? [v[0] * 255, v[1] * 255, v[2] * 255, v[3] ?? 1] : [v[0], v[1], v[2], v[3] ?? 1]; };
  const L = (c) => { const f = (v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
  const back = (e) => { const st = []; for (let n = e; n; n = n.parentElement) { const c = P(getComputedStyle(n).backgroundColor); if (c[3] > 0) st.push(c); if (c[3] === 1) break; } let r = st.pop() || [255, 255, 255]; while (st.length) { const c = st.pop(); r = [0, 1, 2].map((i) => c[i] * c[3] + r[i] * (1 - c[3])); } return r; };
  const bad = [];
  for (const e of document.querySelectorAll('body *')) {
    if (e.closest('svg, script, [hidden], :disabled, [aria-disabled="true"], option') || ![...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
    const r = e.getBoundingClientRect(); const cs = getComputedStyle(e);
    if (r.width < 2 || cs.visibility === 'hidden') continue;
    const b = back(e); let c = P(cs.color); c = [0, 1, 2].map((i) => c[i] * c[3] + b[i] * (1 - c[3]));
    const x = L(c), y = L(b); const k = (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
    if (k < 4.5) bad.push(`${k.toFixed(2)} ${e.className || e.tagName} „${e.textContent.trim().slice(0, 24)}“`);
  }
  return bad;
};

test('all screens: no sideways scrolling at 360/412/800/1280 and with 200 % text, contrast ≥ 4.5:1 in light, dark and auto', E2E, async () => {
  const problems = [];
  for (const [w, h, theme, scheme, big] of [[360, 740, 'dark', 'light', false], [412, 855, 'system', 'light', false], [412, 855, 'system', 'dark', false], [800, 1280, 'light', 'dark', false], [1280, 800, 'dark', 'dark', false], [915, 412, 'dark', 'dark', false], [412, 855, 'dark', 'dark', true], [1280, 800, 'light', 'light', true]]) {
    const { page, ctx } = await open(user((d) => { d.settings.theme = theme; lastOpen(d); d.state.customWorkouts = [{ id: 'cw-1', name: 'Donaudampfschifffahrtsgesellschaftstraining', createdAt: '2026-11-01T10:00:00Z', items: [{ exerciseId: 'quad-set', level: 0, sets: 1 }] }]; }), '#/heute', { width: w, height: h, scheme });
    for (const route of ROUTES) {
      await go(page, `#/${route}`);
      if (big) { await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; }); await page.waitForTimeout(80); }
      const tag = `${route} ${w} ${theme}/${scheme}${big ? ' 200 %' : ''}`;
      const wide = await page.evaluate(() => (document.documentElement.scrollWidth <= innerWidth ? [] : [...document.querySelectorAll('#app *')].filter((e) => e.getBoundingClientRect().right > innerWidth + 1).slice(0, 3).map((e) => `${e.tagName}.${e.className?.baseVal ?? e.className}`)));
      if (wide.length) problems.push(`${tag}: ${wide.join(', ')}`);
      if (!big) for (const c of (await page.evaluate(CONTRAST)).slice(0, 3)) problems.push(`${tag}: ${c}`);
    }
    problems.push(...page.errors.map((e) => `${w} ${e}`));
    await ctx.close();
  }
  assert.deepEqual([...new Set(problems)], []);
});

test('„Neu in dieser Version“: once, only for people who trained with an older version', E2E, async () => {
  const { page, ctx } = await open(user((d) => { delete d.state.whatsNew; }));
  await page.waitForSelector('dialog[open]');
  assert.match(await page.innerText('dialog[open]'), /Neu in dieser Version[\s\S]*Automatisch weiter/);
  await page.click('dialog[open] [data-close], dialog[open] button');
  await page.waitForFunction(() => !document.querySelector('dialog[open]'));
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('pt.v1')).state.whatsNew === '6.0.0', null, { timeout: 5000 });
  await page.reload(); await page.waitForTimeout(900);
  assert.equal(await page.locator('dialog[open]').count(), 0, 'only once');
  assert.deepEqual(page.errors, []);
  await ctx.close();
  const fresh = await open(user((d) => { delete d.state.whatsNew; d.sessions = []; }));
  await fresh.page.waitForTimeout(700);
  assert.equal(await fresh.page.locator('dialog[open]').count(), 0);
  await fresh.ctx.close();
});

test('update from 5.6.1: data complete, running training continues, new service worker takes over', E2E, async (t) => {
  const old = mkdtempSync(join(tmpdir(), 'pb561-'));
  const servers = [];
  try {
    const tar = join(old, 'a.tar');
    try { execFileSync('git', ['archive', '-o', tar, V561], { cwd: ROOT }); } catch { t.skip('commit of 5.6.1 not available'); return; }
    mkdirSync(join(old, 'site')); execFileSync('tar', ['-xf', tar, '-C', join(old, 'site')]);
    const s = await serve(join(old, 'site')); servers.push(s);
    const seed = user((d) => {
      delete d.state.whatsNew; ACTIVE(d);
      d.state.activeSession.startedAt = new Date(Date.now() - 15 * 60e3).toISOString(); // real clock here
      d.state.activeSession.exercises[0].sets = [{ done: true, reps: 10, at: '2026-12-22T16:40:00Z' }, { done: true, reps: 10, at: '2026-12-22T16:42:00Z' }];
      d.state.exerciseLevels = { 'quad-set': 1 }; d.state.badges = { 'first-session': '2026-10-22T17:20:00.000Z' };
      d.state.customWorkouts = [{ id: 'cw-1', name: 'Mein Abend', createdAt: '2026-11-01T10:00:00Z', items: [{ exerciseId: 'quad-set', level: 0, sets: 1 }] }];
      d.state.deletedSessionIds = [{ id: 'weg', at: '2026-12-01T10:00:00Z' }];
      d.settings.sync = { enabled: true, clientId: 'x.apps.googleusercontent.com', deviceId: 'dev-a', deviceName: 'Handy', lastSyncAt: '2026-12-22T10:00:00Z', lastError: null };
      d.settings.weeklyGoal = 4; d.settings.fontScale = 1.15;
    });
    const { page, ctx } = await open(seed, '#/heute', { url: s.url, now: null, ctxOpts: { serviceWorkers: 'allow' } });
    await ctx.route(/google/, (r) => r.abort());
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.waitForTimeout(800);
    await page.reload(); await page.waitForTimeout(800);
    assert.equal(await page.locator('.gear').count(), 0, 'this is 5.6.1');
    const before561 = await stored(page);
    // deployment
    s.dir = ROOT;
    await page.evaluate(async () => { (await navigator.serviceWorker.getRegistration()).update(); });
    await page.waitForSelector('[data-sw-reload]', { timeout: 30_000 });
    await Promise.all([page.waitForEvent('load'), page.click('[data-sw-reload]')]);
    await page.waitForSelector('.gear', { timeout: 15_000 });
    const now6 = await stored(page);
    assert.deepEqual(now6.sessions, before561.sessions, 'history untouched');
    for (const k of ['customWorkouts', 'exerciseLevels', 'badges', 'deletedSessionIds', 'phaseHistory', 'xp', 'nextWorkoutId']) assert.deepEqual(now6.state[k], before561.state[k], k);
    assert.deepEqual(now6.state.activeSession, before561.state.activeSession);
    for (const k of Object.keys(before561.settings).filter((x) => x !== 'sync')) assert.deepEqual(now6.settings[k], before561.settings[k], k);
    assert.equal(now6.settings.sync.clientId, 'x.apps.googleusercontent.com');
    assert.equal(await page.locator('dialog[open]').count(), 0, 'no news over a running training');
    const caches1 = await page.evaluate(() => caches.keys());
    assert.equal(caches1.length, 1, `old cache removed: ${caches1}`);
    // offline, the training goes on where it was
    await ctx.setOffline(true);
    await page.reload();
    await page.waitForSelector('a.hd-cta[href="#/session"]');
    await page.click('a.hd-cta');
    await page.waitForSelector('.tr[data-mode="prep"]');
    assert.match(await page.innerText('[data-top-title]'), /Übung 2 von 3/);
    await ctx.setOffline(false);
    // the other device still runs 5.6.1 and reads the data written by 6.0.0
    const written = await stored(page);
    const other = await serve(join(old, 'site')); servers.push(other);
    const b = await open(written, '#/verlauf', { url: other.url, now: null });
    assert.equal(await b.page.locator('[data-fatal], .toast--error').count(), 0);
    assert.deepEqual(b.page.errors, []);
    await b.ctx.close();
    assert.deepEqual(page.errors.filter((e) => !/ERR_FAILED|ERR_INTERNET|Failed to load/.test(e)), []);
    await ctx.close();
  } finally {
    for (const x of servers) { x.server.close(); x.server.closeAllConnections(); } rmSync(old, { recursive: true, force: true }); }
});
