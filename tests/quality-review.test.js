// Quality review (v5.5.x): regression tests for bugs found in the code review (security, store, logic).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { migrate, defaults } from '../js/store.js';

test('sanitize: band colours are restricted to plain colour values (no CSS injection from backups/sync)', () => {
  const d = defaults();
  d.settings.bands = [
    { id: 'yellow', label: 'Gelb', kind: 'theraband', color: 'red;background-image:url(https://leak.example/x.png)' },
    { id: 'red', label: 'Rot', kind: 'theraband', color: '#D9443B' },
    { id: 'green', label: 'Grün', kind: 'theraband', color: 'url(https://leak.example/y.png)' },
    { id: 'blue', label: 'Blau', kind: 'theraband', color: 'rgb(47, 111, 214)' },
    { id: 'x', label: 'X', kind: 'loop', color: 42 },
  ];
  const out = migrate(JSON.parse(JSON.stringify(d)));
  const c = Object.fromEntries(out.settings.bands.map((b) => [b.id, b.color]));
  assert.equal(c.red, '#D9443B');
  assert.equal(c.blue, 'rgb(47, 111, 214)');
  assert.equal(c.yellow, '#F2D43D', 'known band id falls back to its default colour');
  assert.equal(c.green, '#3BA55C');
  assert.equal(c.x, undefined, 'unknown band without valid colour gets none (views use var(--muted))');
  assert.equal(out.settings.bands.length, 5, 'bands themselves are kept');
});

test('content: all data files are requested in parallel (optional files no longer wait for the required ones)', async () => {
  const { loadContent } = await import('../js/content.js');
  const { readFileSync } = await import('node:fs');
  const orig = globalThis.fetch;
  const started = [];
  const gates = [];
  globalThis.fetch = (url) => {
    const name = String(url).match(/data\/([^/]+)\.json/)?.[1];
    started.push(name);
    return new Promise((resolve) => gates.push(() => {
      try { const j = JSON.parse(readFileSync(new URL(`../data/${name}.json`, import.meta.url), 'utf8')); resolve({ ok: true, json: async () => j }); }
      catch { resolve({ ok: false, status: 404, json: async () => null }); }
    }));
  };
  try {
    const p = loadContent({ force: true });
    await new Promise((r) => setTimeout(r, 10));
    assert.deepEqual(started.slice().sort(), ['badges', 'equipment', 'exercises', 'figure-overrides', 'phases', 'poses', 'quotes', 'workouts'],
      'every file is in flight before the first response arrives');
    gates.forEach((g) => g());
    const c = await p;
    assert.ok(c.exercises.length > 10 && c.quotes.length > 0 && c.equipment);
  } finally { globalThis.fetch = orig; }
});

test('import: an oversized file is rejected before it is read (no tab freeze)', async () => {
  const { readBackupFile, MAX_BACKUP_BYTES } = await import('../js/util/export-import.js');
  let read = false;
  const file = { name: 'x.json', size: MAX_BACKUP_BYTES + 1, text: async () => { read = true; return '{}'; } };
  await assert.rejects(readBackupFile(file), /zu groß/);
  assert.equal(read, false);
  assert.ok(MAX_BACKUP_BYTES >= 10 * 1024 * 1024, 'real backups (localStorage ≤ 5 MB) always fit');
});

test('router: malformed percent-encoding in a link never throws (route still matches)', async () => {
  const { matchRoute } = await import('../js/router.js');
  assert.equal(matchRoute('#/uebung/%').route.view, 'exercise-detail');
  assert.equal(matchRoute('#/uebung/%').params.id, '%');
  assert.equal(matchRoute('#/heute?x=%E0%A4%A&y=1').route.view, 'today');
  assert.equal(matchRoute('#/heute?x=%E0%A4%A&y=1').query.y, '1');
  assert.equal(matchRoute('#/eigene/%zz').params.id, '%zz');
  assert.equal(matchRoute('#/uebung/quad%2Dset').params.id, 'quad-set', 'valid encodings still decoded');
});

test('migrate: "__proto__" keys from a backup/sync file never become prototypes', () => {
  const json = '{"schemaVersion":1,"settings":{"__proto__":{"surgeryDate":"2030-01-01"},"profile":{"__proto__":{"weightKg":500}}},'
    + '"state":{"__proto__":{"evil":true}},"sessions":[]}';
  const out = migrate(JSON.parse(json));
  for (const o of [out, out.settings, out.state, out.settings.profile]) assert.equal(Object.getPrototypeOf(o), Object.prototype);
  assert.equal(out.state.evil, undefined);
  assert.equal(out.settings.profile.weightKg, null);
  assert.equal(({}).evil, undefined);
});
