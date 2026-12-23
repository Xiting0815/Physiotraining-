// Browser test (Playwright): one whole session A in the new training screens (docs/SPEC.md §22), phone, small phone and tablet.
// Per mode: no page scroll, no text under the button or outside the screen, big number; automatic flow; tap budget.
// Skipped by default. Run:  PW_E2E=1 node --test tests/flow-e2e.test.js     Screenshots: $PW_SHOTS
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const MOCK = () => {
  window.__utter = [];
  class U { constructor(t) { this.text = t; } }
  Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: {
    speaking: false, paused: false, pending: false, getVoices: () => [{ name: 'M', lang: 'de-DE', localService: true, default: true }],
    addEventListener() {}, removeEventListener() {}, speak(u) { if (String(u.text).trim()) window.__utter.push(u.text); setTimeout(() => u.onend?.(), 200); }, cancel() {}, resume() {} } });
  window.SpeechSynthesisUtterance = U;
};

/** Everything that would break „one mode = one screen“. Empty = fine. */
const inspect = () => {
  const out = [];
  const tr = document.querySelector('.tr');
  const over = document.documentElement.scrollHeight - innerHeight;
  if (over > 1) out.push(`page scrolls by ${over} px`);
  if (document.documentElement.scrollWidth > innerWidth) out.push('page is wider than the screen');
  const foot = tr.querySelector('.tr-foot').getBoundingClientRect();
  const cta = tr.querySelector('.tr-cta').getBoundingClientRect();
  if (cta.bottom > innerHeight + 1 || cta.height < 64) out.push(`button ${cta.height} px high, bottom ${cta.bottom}`);
  for (const e of tr.querySelectorAll('.tr-body p, .tr-body h1, .tr-body h2, .tr-body li, .tr-body button, .tr-num, .tr-of, .tr-cue, .tr-clock, .tr-side strong, .tr-setno')) {
    const r = e.getBoundingClientRect();
    if (!r.width || !r.height || e.closest('[hidden]')) continue;
    const name = `${e.className || e.tagName} „${e.textContent.trim().slice(0, 24)}“`;
    if (r.left < -1 || r.right > innerWidth + 1) out.push(`${name} outside the screen`);
    if (r.left < foot.right && r.right > foot.left && r.bottom > cta.top + 1) out.push(`${name} under the button`);
    if (e.scrollWidth > e.clientWidth + 2 && getComputedStyle(e).overflow !== 'visible') out.push(`${name} cut off`);
  }
  const fig = tr.querySelector('.tr-fig:not(.tr-fig--done)')?.getBoundingClientRect();
  return { out, mode: tr.dataset.mode, fig: fig ? Math.round(fig.height) : null, num: Math.round(parseFloat(getComputedStyle(tr.querySelector('.tr-num') ?? tr).fontSize)) };
};

const DEVICES = [
  { name: 'phone', width: 412, height: 855, minNum: 120, minFig: 72 },
  { name: 'small-phone', width: 360, height: 740, minNum: 120, minFig: 72 },
  { name: 'tablet', width: 1280, height: 800, minNum: 200, minFig: 700 },
  { name: 'tablet-portrait', width: 800, height: 1280, minNum: 200, minFig: 150 },
];

for (const dev of DEVICES) {
  test(`whole session A on ${dev.name}: one screen per mode, automatic flow, at most 32 taps`, { skip: !process.env.PW_E2E && 'set PW_E2E=1 to run', timeout: 300_000 }, async () => {
    const { chromium } = createRequire(import.meta.url)('playwright');
    const { defaults } = await import('../js/store.js');
    const d = defaults();
    d.settings.ownedEquipment = ['office-chair', 'rowing-machine', 'sling-trainer', 'door-anchor', 'band-handles', 'massage-stick', 'balance-pad'];
    Object.assign(d.settings, { shoulderImpingement: true, surgeryDate: '2027-01-19', prehabStart: '2026-10-20' });
    d.settings._updatedAt = { surgeryDate: '2026-11-21T09:00:00.000Z' };
    Object.assign(d.state, { welcomeDone: true, whatsNew: '6.0.0', bandsConfirmed: true, seatNotice: 'seen', equipmentNotice: 'seen', xp: 2380, nextWorkoutId: 'p1-a' });
    d.state.badges = { 'first-session': '2026-10-22T17:20:00.000Z' };
    const port = 9100 + Math.floor(Math.random() * 800);
    const srv = spawn('python3', ['-m', 'http.server', String(port), '--bind', '127.0.0.1'], { cwd: ROOT, stdio: 'ignore' });
    await new Promise((r) => setTimeout(r, 700));
    const browser = await chromium.launch();
    try {
      const ctx = await browser.newContext({ viewport: dev, colorScheme: 'dark', hasTouch: true, serviceWorkers: 'block' });
      const page = await ctx.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(String(e)));
      page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
      await page.addInitScript(MOCK);
      await page.addInitScript((x) => { if (!sessionStorage.s) { localStorage.setItem('pt.v1', JSON.stringify(x)); sessionStorage.s = 1; } }, d);
      await page.clock.install({ time: new Date('2026-12-14T17:00:00Z') });
      let seconds = 0;
      // half-second jumps: every timer still fires, but not every animation frame is painted
      const wait = async (s) => { for (let i = 0; i < s * 2; i++) await page.clock.fastForward(500); seconds += s; };
      let taps = 0; let scrolls = 0; const log = [];
      const tap = async (sel, why) => {
        const box = await page.locator(sel).first().boundingBox();
        assert.ok(box, `${why}: ${sel} is on the screen`);
        const hidden = await page.evaluate(([x, y, s]) => !document.elementFromPoint(x, y)?.closest(s), [box.x + box.width / 2, box.y + box.height / 2, sel]);
        if (hidden) { scrolls++; await page.locator(sel).first().scrollIntoViewIfNeeded(); }
        taps++; log.push(why);
        await page.locator(sel).first().click();
        await wait(1);
      };
      const state = () => page.evaluate(() => {
        const s = JSON.parse(localStorage.getItem('pt.v1')).state.activeSession;
        const e = s?.exercises[s.cursor.index];
        return s && { step: s.cursor.step, i: s.cursor.index, id: e?.exerciseId, section: e?.section, mode: document.querySelector('.tr')?.dataset.mode, q: ['pain', 'rpe'].find((k) => { const x = document.querySelector(`[data-slot="${k}"] pt-pain-scale`); return x?.offsetHeight && !x.querySelector('[aria-checked="true"]'); }), cta: document.querySelector('[data-act="cta"]')?.dataset.cta };
      });
      const shot = async (n) => { if (process.env.PW_SHOTS) await page.screenshot({ path: join(process.env.PW_SHOTS, `${dev.name}-${n}.png`) }); };
      const seen = new Set(); const problems = []; const auto = new Set(); const byHand = new Set();
      const check = async (s) => {
        const key = `${s.i}-${s.mode}`;
        if (seen.has(key)) return;
        seen.add(key);
        await page.waitForTimeout(40);
        const r = await page.evaluate(inspect);
        for (const p of r.out) problems.push(`${s.id} ${r.mode}: ${p}`);
        if (r.mode === 'run' && r.num < dev.minNum) problems.push(`${s.id}: number only ${r.num} px`);
        if (['prep', 'run', 'rest'].includes(r.mode) && r.fig != null && r.fig < dev.minFig) problems.push(`${s.id} ${r.mode}: figure only ${r.fig} px`);
        await shot(`${String(s.i).padStart(2, '0')}-${s.id}-${r.mode}`);
      };

      await page.goto(`http://127.0.0.1:${port}/#/heute`);
      await page.waitForTimeout(500);
      await wait(2);
      await tap('a.hd-cta', 'Los geht’s');
      await page.waitForSelector('[data-act="pre-go"]');
      await wait(1);
      await shot('pre');
      await tap('pt-pain-scale button[data-v="1"]', 'Knie vorher');
      await tap('[data-act="pre-go"]', 'Los geht’s');
      await wait(1);
      let guard = 0;
      while (guard++ < 1500) {
        const s = await state();
        if (!s || s.step === 'post') break;
        if (s.step === 'finisher') { await check(s); await tap('[data-act="fin-no"]', 'kein Finisher'); continue; }
        await check(s);
        if (s.mode === 'row') { await wait(600); await tap('pt-pain-scale button[data-v="1"]', 'Knie Rudern'); await tap('[data-act="cta"]', 'Fertig gerudert'); continue; }
        if (s.mode === 'prep') {
          if (await page.locator('[data-slot="auto"]:not([hidden])').count()) {
            assert.ok(['warmup', 'cooldown'].includes(s.section), `${s.id} (${s.section}) must not start by itself`);
            await wait(24);
            if ((await state()).mode !== 'prep') auto.add(s.id);
            else problems.push(`${s.id}: countdown did not start the set`);
          } else { byHand.add(s.id); await tap('[data-act="cta"]', `Satz starten ${s.id}`); }
          continue;
        }
        if (s.mode === 'rest' && s.q === 'pain') { await tap('pt-pain-scale button[data-v="1"]', `Knie ${s.id}`); await wait(5); continue; }
        if (s.mode === 'rest' && s.q === 'rpe') { await tap('[data-slot="rpe"] button[data-v="7"]', `Anstrengung ${s.id}`); await wait(5); continue; }
        if (s.cta === 'set-done') { await wait(25); await tap('[data-act="cta"]', `Satz fertig ${s.id}`); continue; }
        await wait(2);
      }
      const end = await state();
      assert.equal(end?.step, 'post', `the session reaches the end by itself (stuck at ${JSON.stringify(end)})`);
      assert.deepEqual(problems, []);
      assert.ok(auto.size >= 5, `warm-up and cool-down start themselves (${[...auto]})`);
      assert.ok(byHand.size >= 5, 'knee and strength exercises are started by hand');
      await shot('post');
      if (process.env.PW_LOG) console.log(dev.name, await page.locator('[data-f="open"]').count() ? await page.locator('[data-slot="open"]').innerText() : 'no open question', log.join(', '));
      assert.equal(await page.locator('[data-f="open"]').count(), 0, 'all questions were answered while training');
      await tap('pt-pain-scale[data-f="pain"] button[data-v="1"]', 'Knie nachher');
      await tap('pt-pain-scale[data-f="rpe"] button[data-v="7"]', 'Anstrengung gesamt');
      await tap('[data-act="finish"]', 'Abschließen');
      await wait(4);
      await page.waitForTimeout(300);
      let dialogs = 0;
      while (await page.locator('dialog[open] button[data-value]').count() && dialogs++ < 6) await tap('dialog[open] button[data-value]', 'Dialog');
      await shot('summary');
      await tap('[data-act="done"]', 'Fertig');
      const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('pt.v1')).sessions.at(-1));
      const planned = saved.exercises.filter((e) => !e.skipped && e.section !== 'cardio');
      assert.ok(planned.every((e) => e.sets.filter((x) => x.done).length === e.plannedSets), 'every planned set is stored');
      assert.ok(saved.exercises.filter((e) => e.section === 'knee').every((e) => e.painDuring === 1), 'knee pain is stored per exercise');
      assert.ok(saved.exercises.filter((e) => e.section === 'archery').every((e) => e.rpe === 7), 'effort is stored per exercise');
      if (process.env.PW_LOG) console.log(dev.name, 'taps', taps, 'scrolls', scrolls, 'dialogs', dialogs, 'minutes', (seconds / 60).toFixed(1), JSON.stringify(log));
      assert.ok(taps <= 32, `${taps} taps: ${log.join(', ')}`);
      assert.equal(scrolls <= 1, true, `${scrolls} scrolls`);
      assert.deepEqual(errors, []);
    } finally { await browser.close(); srv.kill(); }
  });
}

test('automatic flow: red pain and „Automatisch weiter“ off stop it, „Noch nicht“ cancels, answers can wait', { skip: !process.env.PW_E2E && 'set PW_E2E=1 to run', timeout: 120_000 }, async () => {
  const { chromium } = createRequire(import.meta.url)('playwright');
  const { defaults } = await import('../js/store.js');
  const port = 9100 + Math.floor(Math.random() * 800);
  const srv = spawn('python3', ['-m', 'http.server', String(port), '--bind', '127.0.0.1'], { cwd: ROOT, stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 700));
  const browser = await chromium.launch();
  const entry = (exerciseId, section) => ({ exerciseId, section, level: 0, sets: [], painDuring: null, sharpPain: false, rpe: null, skipped: false, plannedSets: 1 });
  const open = async (patch = {}) => {
    const d = defaults();
    Object.assign(d.settings, { prepSeconds: 2 }, patch);
    Object.assign(d.state, { welcomeDone: true, whatsNew: '6.0.0', bandsConfirmed: true, seatNotice: 'seen', equipmentNotice: 'seen' });
    d.state.activeSession = { id: 'a', workoutId: 'p1-a', phaseId: 'p1-basis', status: 'active', startedAt: '2026-12-14T16:59:00Z', kind: 'strength', pausedMs: 0, finisherAsked: true,
      pre: { pain: 0, swelling: 0, mechanical: { locking: false, givingWay: false }, nightPain: false, swellingOver48h: false },
      exercises: [entry('mini-squat', 'knee'), entry('breathing-reset', 'cooldown')], cursor: { index: 0, set: 0, step: 'exercise' } };
    const ctx = await browser.newContext({ viewport: { width: 412, height: 855 }, serviceWorkers: 'block' });
    const page = await ctx.newPage();
    await page.addInitScript(MOCK);
    await page.addInitScript((x) => { if (!sessionStorage.s) { localStorage.setItem('pt.v1', JSON.stringify(x)); sessionStorage.s = 1; } }, d);
    await page.clock.install({ time: new Date('2026-12-14T17:00:00Z') });
    await page.goto(`http://127.0.0.1:${port}/#/session`);
    await page.waitForSelector('.tr[data-mode="prep"]');
    const wait = async (s) => { for (let i = 0; i < s * 2; i++) await page.clock.fastForward(500); };
    const at = () => page.evaluate(() => ({ i: JSON.parse(localStorage.getItem('pt.v1')).state.activeSession.cursor.index, mode: document.querySelector('.tr').dataset.mode }));
    const untilRest = async () => { for (let i = 0; i < 200 && (await at()).mode !== 'rest'; i++) await wait(1); };
    return { ctx, page, wait, at, untilRest };
  };
  try {
    { // red pain while the clock to the next exercise runs
      const { ctx, page, wait, at, untilRest } = await open();
      await wait(60);
      assert.deepEqual(await at(), { i: 0, mode: 'prep' }, 'a knee exercise never starts by itself');
      await page.click('[data-act="cta"]');
      await untilRest();
      assert.ok(await page.locator('[data-clock]').isVisible());
      await page.click('pt-pain-scale button[data-v="8"]');
      await wait(90);
      assert.deepEqual(await at(), { i: 0, mode: 'stop' }, 'the open warning holds everything');
      await ctx.close();
    }
    { // no answer: goes on, countdown of the cool-down can be cancelled, the question comes back at the end
      const { ctx, page, wait, at, untilRest } = await open();
      await wait(1);
      await page.click('[data-act="cta"]');
      await untilRest();
      await wait(24);
      assert.deepEqual(await at(), { i: 1, mode: 'prep' });
      await page.click('[data-act="not-yet"]');
      await wait(60);
      assert.deepEqual(await at(), { i: 1, mode: 'prep' }, '„Noch nicht“ cancels the start');
      await page.click('[data-act="skip"]');
      await wait(1);
      await page.click('pt-pain-scale[data-f="open"] button[data-v="2"]');
      await wait(1);
      const e = await page.evaluate(() => JSON.parse(localStorage.getItem('pt.v1')).state.activeSession.exercises[0]);
      assert.equal(e.painDuring, 2, 'answered in the final check');
      await ctx.close();
    }
    { // setting off: nothing moves by itself
      const { ctx, page, wait, at, untilRest } = await open({ autoAdvance: false });
      await wait(1);
      await page.click('[data-act="cta"]');
      await untilRest();
      await wait(90);
      assert.deepEqual(await at(), { i: 0, mode: 'rest' });
      assert.equal(await page.locator('[data-clock]').count(), 0);
      await page.click('[data-act="cta"]');
      await wait(60);
      assert.deepEqual(await at(), { i: 1, mode: 'prep' });
      await ctx.close();
    }
  } finally { await browser.close(); srv.kill(); }
});
