// v5.6.1 (SPEC §21): theme rules, honest pain, OP pause, side helper, rep count, text ↔ level.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(ROOT, p), 'utf8');
const walk = (dir) => readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${dir}/${e.name}`) : [`${dir}/${e.name}`]));

test('no light-only rule via :root:not([data-theme="dark"]) – it also hits "auto" on a dark system', () => {
  const bad = [...walk('css'), ...walk('js')].filter((f) => /:not\(\[data-theme=["']?dark/.test(read(f)));
  assert.deepEqual(bad, []);
});

test('every dark token of the auto theme equals the explicit dark theme', () => {
  const css = read('css/tokens.css');
  const block = (start) => { const i = css.indexOf(start); return css.slice(i, css.indexOf('}', i)); };
  const vars = (b) => Object.fromEntries([...b.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
  assert.deepEqual(vars(block(':root:not([data-theme="light"])')), vars(block(':root[data-theme="dark"]')));
});
