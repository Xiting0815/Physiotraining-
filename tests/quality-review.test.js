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
