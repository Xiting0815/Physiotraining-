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
  Object.assign(d.state, { welcomeDone: true, whatsNew: '6.0.0', bandsConfirmed: true, seatNotice: 'seen', equipmentNotice: 'seen' });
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
  const parse = (c) => c.match(/[\d.]+/g).map(Number);
  // translucent colours are blended over the nearest opaque ancestor
  const solid = (e) => { for (let n = e.parentElement; n; n = n.parentElement) { const v = parse(getComputedStyle(n).backgroundColor); if ((v[3] ?? 1) === 1) return v; } return [255, 255, 255]; };
  const nums = (c) => { const v = parse(c); const a = v[3] ?? 1; if (a === 1) return v; const b = solid(el); return [0, 1, 2].map((k) => v[k] * a + b[k] * (1 - a)); };
  const lum = ([r, g, b]) => { const f = (v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const cs = getComputedStyle(el);
  const stops = cs.backgroundImage.match(/rgba?\([^)]+\)/g) || [cs.backgroundColor];
  const t = lum(nums(cs.color));
  return Math.min(...stops.map((s) => { const b = lum(nums(s)); return (Math.max(t, b) + 0.05) / (Math.min(t, b) + 0.05); }));
});

test('rowing start button: contrast ≥ 4.5:1 in light, dark, auto-light and auto-dark', E2E, async () => {
  for (const [theme, scheme] of [['light', 'dark'], ['dark', 'light'], ['system', 'light'], ['system', 'dark']]) {
    const { page, ctx } = await open(user((d) => { d.settings.theme = theme; }), '#/session?workout=p1-row', { scheme });
    await page.waitForSelector('[data-act="pre-go"]');
    const c = await contrastOf(page, '[data-act="pre-go"]');
    assert.ok(c >= 4.5, `theme ${theme} / system ${scheme}: ${c.toFixed(2)}`);
    await page.evaluate(() => { document.body.insertAdjacentHTML('beforeend', '<button id="shp" class="btn btn--danger ses-sharp" aria-pressed="true">x</button>'); });
    await page.waitForTimeout(400);
    for (const s of ['#shp']) assert.ok(await contrastOf(page, s) >= 4.5, `${s} theme ${theme} / system ${scheme}: ${(await contrastOf(page, s)).toFixed(2)}`);
    await page.screenshot({ path: join(SHOTS, `v561-row-${theme}-${scheme}.png`) });
    await ctx.close();
  }
});

const PRE = { pain: 0, swelling: 0, mechanical: { locking: false, givingWay: false }, nightPain: false, swellingOver48h: false };
const entry = (exerciseId, section, x = {}) => ({ exerciseId, section, level: 0, sets: [], painDuring: null, sharpPain: false, rpe: null, skipped: false, ...x });
const active = (exercises, x = {}) => user((d) => {
  d.settings.prepSeconds = 2;
  d.state.activeSession = { id: 'a', workoutId: 'p1-a', phaseId: 'p1-basis', status: 'active', startedAt: new Date().toISOString(), taper: false, kind: 'strength', pausedMs: 0, pre: PRE, exercises, cursor: { index: 0, set: 0, step: 'exercise' }, ...x };
});
const pickPain = (page, v) => page.click(`[data-slot="pain"] pt-pain-scale button[data-v="${v}"]`);
const cta = (page) => page.getAttribute('[data-act="cta"]', 'data-cta');
// §22: everything that is not the next step sits in the sheet behind the list icon
const more = async (page, value) => { await page.click('[data-act="more"]'); await page.click(`dialog[open] [data-value="${value}"]`); };
/** Tick a set by hand (sheet) and close the sheet again. */
const tickSet = async (page, i) => { await page.click('[data-act="more"]'); await page.click(`dialog[open] [data-act="set"][data-set="${i}"]`); await page.click('dialog[open] [data-value="close"]'); await page.waitForTimeout(350); };


test('pain stop: red pain holds the big button (during rest, after the last set), survives reload, choices work', E2E, async () => {
  const list = () => [entry('step-up', 'knee', { plannedSets: 2 }), entry('mini-squat', 'knee', { plannedSets: 2 }), entry('seated-row', 'archery', { plannedSets: 1 })];
  for (const scheme of ['light', 'dark']) {
    const { page, ctx } = await open(active(list()), '#/session', { scheme });
    await page.waitForSelector('.tr[data-mode="prep"]');
    await page.waitForTimeout(800);
    await more(page, 'manual');
    await page.waitForTimeout(800);
    await page.click('[data-act="cta"]'); // „Satz starten“ → the user counts
    await page.waitForTimeout(800);
    await page.click('[data-act="cta"]'); // „Satz fertig“ → rest runs
    await page.waitForSelector('pt-timer[data-role="rest"]', { state: 'attached' });
    await page.waitForTimeout(700);
    await pickPain(page, 8);
    await page.waitForSelector('[data-pain-stop]');
    assert.equal(await cta(page), 'pain');
    await page.waitForTimeout(900);
    await page.screenshot({ path: join(SHOTS, `v561-pain-${scheme}.png`) });
    const card = await page.locator('[data-pain-stop]').boundingBox();
    assert.ok(card.y >= 60 && card.y < 500, `card in view (${card.y})`);
    await page.click('[data-act="cta"]');
    await page.waitForTimeout(300);
    let a = (await stored(page)).state.activeSession;
    assert.equal(a.cursor.index, 0, 'the big button does not lead on');
    await page.reload();
    await page.waitForSelector('[data-pain-stop]');
    assert.equal(await cta(page), 'pain', 'still held after a reload');
    await page.click('[data-key="continue"]');
    assert.equal(await cta(page), 'start');
    await page.reload();
    await page.waitForSelector('[data-pain-chosen="continue"]');
    assert.equal(await cta(page), 'start', 'choice survives a reload');
    await page.waitForTimeout(1200);
    await tickSet(page, 1); // last set
    assert.equal(await cta(page), 'next');
    await pickPain(page, 9);
    await page.waitForSelector('[data-pain-stop]');
    assert.equal(await cta(page), 'pain', 'worse pain asks again after the last set');
    await page.waitForTimeout(500);
    await more(page, 'skip');
    await page.waitForTimeout(300);
    assert.equal((await stored(page)).state.activeSession.cursor.index, 0, 'leaving the exercise out asks too');
    await page.click('[data-key="skip-knee"]');
    await page.waitForTimeout(500);
    a = (await stored(page)).state.activeSession;
    assert.equal(a.cursor.index, 2, 'on to the exercise without knee load');
    assert.equal(a.exercises[1].skipReason, 'pain');
    // shoulder pain
    await page.waitForTimeout(1100);
    await more(page, 'pain');
    await pickPain(page, 7);
    await page.waitForSelector('[data-key="skip-exercise"]');
    await page.waitForTimeout(700);
    await page.screenshot({ path: join(SHOTS, `v561-pain-shoulder-${scheme}.png`) });
    await page.click('[data-key="skip-exercise"]');
    await page.waitForSelector('[data-act="finish"]');
    await page.click('pt-pain-scale[data-f="pain"] button[data-v="2"]');
    await page.waitForTimeout(500);
    await page.click('[data-act="finish"]');
    await page.waitForSelector('.ses-summary');
    const s = (await stored(page)).sessions.at(-1);
    assert.equal(s.traffic.provisional, 'red');
    assert.equal(s.score.points, s.score.max, 'nothing lost for the sets left out');
    await page.waitForTimeout(500);
    await page.screenshot({ path: join(SHOTS, `v561-summary-${scheme}.png`) });
    assert.deepEqual(page.errors, []);
    await ctx.close();
  }
});

test('pain stop: „Leichter“, „Beenden“ while the set timer runs, rowing warm-up', E2E, async () => {
  const { page, ctx } = await open(active([entry('mini-squat', 'knee', { plannedSets: 2, level: 1 }), entry('quad-set', 'knee', { plannedSets: 3 })]), '#/session');
  await page.waitForSelector('.tr[data-mode="prep"]');
  await page.waitForTimeout(800);
  await page.click('[data-act="cta"]');
  await page.waitForTimeout(500);
  assert.equal(await cta(page), 'pause');
  await more(page, 'pain');
  await pickPain(page, 7);
  await page.waitForSelector('[data-pain-stop]');
  assert.equal(await page.$eval('pt-timer[data-role="work"]', (t) => t.running), false, 'running set stops');
  await page.click('[data-key="easier"]');
  await page.waitForTimeout(300);
  let a = (await stored(page)).state.activeSession;
  assert.equal(a.exercises[0].level, 0);
  assert.equal(a.exercises[1].plannedSets, 2);
  await page.click('[data-act="pain-undo"]');
  await page.waitForSelector('[data-pain-stop]');
  await page.waitForTimeout(500); // double-tap guard after the re-render
  await page.click('[data-key="end"]');
  await page.waitForSelector('[data-act="finish"]');
  a = (await stored(page)).state.activeSession;
  assert.equal(a.cursor.step, 'post');
  assert.deepEqual(page.errors, []);
  await ctx.close();

  const r = await open(active([entry('row-warmup-10', 'cardio', { plannedSets: 1 }), entry('mini-squat', 'knee', { plannedSets: 2 }), entry('seated-row', 'archery', { plannedSets: 1 })]), '#/session');
  await r.page.waitForSelector('[data-act="row-plus"]');
  await pickPain(r.page, 8);
  await r.page.waitForSelector('[data-pain-stop]');
  assert.equal(await cta(r.page), 'pain');
  await r.page.waitForTimeout(700);
  await r.page.screenshot({ path: join(SHOTS, 'v561-pain-row.png') });
  await r.page.click('[data-key="skip-knee"]');
  await r.page.waitForTimeout(500);
  assert.equal(await cta(r.page), 'row-done');
  await r.page.click('[data-act="cta"]');
  await r.page.waitForTimeout(500);
  a = (await stored(r.page)).state.activeSession;
  assert.equal(a.cursor.index, 2);
  assert.ok(a.exercises[0].sets.some((x) => x.done), 'rowed minutes are kept');
  assert.deepEqual(r.page.errors, []);
  await r.ctx.close();
});

/* ------------------------------------------------------------------ §21.3 pause after the operation */
const strengthOn = (...days) => days.map((d, i) => ({ id: `s-${d}-${i}`, kind: 'strength', workoutId: 'p1-a', phaseId: 'p1-basis', status: 'done', startedAt: `${d}T10:00:00.000Z`, endedAt: `${d}T10:30:00.000Z`, exercises: [], post: { pain: 2, rpe: 4, swelling: 0 }, nextDay: { pain: 1, swelling: 0, at: `${d}T20:00:00.000Z` }, traffic: { provisional: 'green', final: 'green', reasons: [] }, recommendations: [], xpEarned: 50 }));

test('after the operation: no goals, no "Neuer Anlauf", streak frozen on Heute, Verlauf and Auswertung', E2E, async () => {
  const goalWeeks = strengthOn('2026-12-28', '2026-12-30', '2027-01-01', '2027-01-04', '2027-01-06', '2027-01-08', '2027-01-11', '2027-01-13', '2027-01-15');
  const cases = [['2027-01-19', 0, false], ['2027-01-20', 1, false], ['2027-02-09', 21, false], ['2027-02-09', 21, true], ['2027-03-02', 42, false], ['2027-03-02', 42, true], ['2027-03-03', 43, false], ['2027-03-03', 43, true]];
  for (const [date, day, cleared] of cases) {
    const data = user((d) => {
      d.settings.surgeryDate = '2027-01-19';
      d.settings.theme = day === 21 && cleared ? 'dark' : 'light';
      d.sessions = structuredClone(goalWeeks);
      if (cleared) d.state.postOpClearance = { confirmedAt: '2027-01-22T10:00:00.000Z', note: '' };
    });
    const phases = JSON.parse(await (await import('node:fs/promises')).readFile(join(ROOT, 'data/phases.json'), 'utf8')).phases;
    data.state.phaseId = phases[cleared ? phases.length - 1 : 2].id;
    const { page, ctx } = await open(data, '#/heute', { now: `${date}T10:00:00` });
    const tag = `day ${day} ${cleared ? 'cleared' : 'open'}`;
    const resting = !(cleared && day >= 42);
    await page.waitForSelector('.hd-top');
    const heute = await page.locator('#view, main').first().innerText();
    assert.equal(await page.locator('.hd-rack').count(), 0, `${tag}: no arrows as a goal`);
    assert.doesNotMatch(heute, /Neuer Anlauf/, tag);
    if (resting) {
      assert.doesNotMatch(heute, /Noch \d+ (Ruder-)?Einheit|Wochenziel|Nächstes Krafttraining|Geschafft/, tag);
      if (cleared) assert.match(heute, new RegExp(`${day}\\s+von 42 Tagen\\s+Entlastung`), tag);
      else assert.match(heute, day === 0 ? /Heute ist die OP/ : new RegExp(`Tag ${day} nach der OP`), tag);
    }
    // relief training stays reachable in the cleared phase, before the clearance nothing is offered
    assert.equal(await page.locator('a.hd-cta[href*="session?workout=p4"], [data-act="other"]').count() > 0, cleared, tag);
    if (cleared) {
      if (!await page.locator('a.hd-cta').count()) await page.click('[data-act="other"]');
      const starts = await page.$$eval('a[href*="session?workout="]', (as) => as.map((a) => a.hash));
      assert.ok(starts.length && starts.every((h) => /workout=(p4|breath|relief)/.test(h)), `${tag}: ${starts}`);
      if (await page.locator('dialog[open]').count()) await page.keyboard.press('Escape');
    }
    await page.screenshot({ path: join(SHOTS, `v561-rest-${day}-${cleared ? 'ok' : 'open'}.png`), fullPage: true });
    if (day === 21) {
      for (const route of ['verlauf', 'auswertung']) {
        await page.goto(`${URL0}#/${route}`);
        await page.waitForSelector('[data-rest]');
        const t = await page.locator('#view, main').first().innerText();
        assert.doesNotMatch(t, /Ziel \d|\/ 3|Noch \d+×|OP-Bereitschaft/, `${tag} ${route}`);
        if (route === 'verlauf') assert.match(t, /Serie, pausiert/i);
        await page.screenshot({ path: join(SHOTS, `v561-rest-${route}-${cleared ? 'ok' : 'open'}.png`), fullPage: true });
      }
    }
    assert.deepEqual(page.errors, [], tag);
    await ctx.close();
  }
});

test('trained side: LINKS / RECHTS ≥ 44 px in the running set, spoken, never cut off; reps are counted', E2E, async () => {
  const visibleBox = (page, sel) => page.$eval(sel, (el) => {
    const r = el.getBoundingClientRect();
    return { text: el.textContent, px: parseFloat(getComputedStyle(el).fontSize), cut: el.scrollWidth > el.clientWidth + 1 || r.left < 0 || r.right > innerWidth, top: r.top, bottom: r.bottom };
  });
  const side = '[data-side]';
  for (const [scheme, width] of [['light', 412], ['dark', 412], ['light', 344]]) {
    const { page, ctx } = await open(active([entry('straight-leg-raise', 'knee', { plannedSets: 1, override: { reps: 2 } }), entry('quad-set', 'knee', { plannedSets: 1 })]), '#/session', { scheme, width });
    const shot = (n) => page.screenshot({ path: join(SHOTS, `v561-side-${n}-${scheme}-${width}.png`) });
    await page.waitForSelector('.tr[data-mode="prep"]');
    assert.equal((await visibleBox(page, '.tr-name')).cut, false);
    await page.waitForTimeout(700);
    await page.click('[data-act="cta"]');
    await page.waitForTimeout(1200);
    let b = await visibleBox(page, side);
    assert.equal(b.text, 'LINKS');
    assert.ok(b.px >= 44 && !b.cut, JSON.stringify(b));
    assert.ok(b.top > 0 && b.bottom < 760, `in view: ${JSON.stringify(b)}`);
    assert.ok(await contrastOf(page, side) >= 4.5);
    await shot('prep');
    assert.equal(await page.textContent('[data-side-next]'), 'danach rechts', 'the change of sides is announced on screen');
    await page.waitForFunction((s) => document.querySelector(s).textContent === 'RECHTS', side, { timeout: 40_000 });
    b = await visibleBox(page, side);
    assert.ok(b.px >= 44 && !b.cut, JSON.stringify(b));
    assert.ok(await contrastOf(page, side) >= 4.5);
    await shot('switch');
    await page.waitForFunction(() => document.querySelector('pt-timer[data-role="work"]').dataset.cue === 'rep-up', null, { timeout: 20_000 });
    await shot('right');
    const said = await page.evaluate(() => window.__utter.map((u) => u.text));
    assert.ok(said.includes('Bereit machen, linkes Bein: Gestrecktes Beinheben'), said.join(' | '));
    assert.ok(said.includes('Seite wechseln, rechts'), said.join(' | '));
    assert.deepEqual(said.filter((t) => /Bein heben/.test(t)).slice(0, 2), ['Bein heben, eins', 'Bein heben, zwei']);
    assert.deepEqual(page.errors, []);
    await ctx.close();
  }
  // one-sided exercise and self-counted sets show the side too
  const { page, ctx } = await open(active([entry('quad-set', 'knee', { plannedSets: 1 }), entry('er-towel', 'archery', { plannedSets: 2 })]), '#/session');
  await page.waitForSelector('.tr[data-mode="prep"]');
  await page.waitForTimeout(800);
  await page.click('[data-act="cta"]');
  await page.waitForSelector(side);
  assert.equal((await visibleBox(page, side)).text, 'LINKS');
  assert.equal(await page.textContent('[data-side-next]'), '');
  await ctx.close();
  const second = await open((() => { const d = active([entry('er-towel', 'archery', { plannedSets: 2 })]); return d; })(), '#/session');
  await second.page.waitForSelector('.tr[data-mode="prep"]');
  await second.page.waitForTimeout(700);
  await more(second.page, 'manual');
  await second.page.waitForTimeout(800);
  await second.page.click('[data-act="cta"]');
  await second.page.waitForSelector('[data-sides]');
  assert.ok((await visibleBox(second.page, '[data-sides] strong')).px >= 44);
  assert.equal(await second.page.textContent('[data-sides]'), 'RECHTSdanach links');
  await second.page.screenshot({ path: join(SHOTS, 'v561-side-manual.png') });
  await second.ctx.close();
});
