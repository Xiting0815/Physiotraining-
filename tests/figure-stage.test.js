// Full-width figure stage of the training session (SPEC §22.3): every exercise, every level, several stage sizes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildScene, figureSpecForExercise, poseBounds, poseAlong, movingParts, FLOOR } from '../js/components/pt-figure.js';

const J = (f) => JSON.parse(readFileSync(new URL(`../data/${f}.json`, import.meta.url), 'utf8'));
const { exercises } = J('exercises');
const { poses, segments } = J('poses');
const { overrides } = J('figure-overrides');
const SIZES = [[412, 396], [412, 272], [412, 326], [360, 210], [704, 800], [600, 380], [220, 104]];

const sceneOf = (ex, level, w, h) => {
  const s = figureSpecForExercise(ex, level, overrides);
  const keyframes = s.poses.map((p) => (typeof p === 'string' ? poses[p] : p)).filter(Boolean);
  return { keyframes, scene: buildScene({ ...s, poses: keyframes, segments, stage: { w, h } }) };
};

test('stage: complete body incl. feet inside the frame for every exercise and size', () => {
  for (const ex of exercises) for (const [w, h] of SIZES) {
    const { keyframes, scene } = sceneOf(ex, 0, w, h);
    const fr = scene.frame;
    assert.ok(Math.abs(fr.w / fr.h - w / h) < 1e-6, `${ex.id}: aspect`);
    const px = w / fr.w;
    const steps = scene.loop ? keyframes.map((k) => k) : Array.from({ length: 11 }, (_, i) => poseAlong(keyframes, i / 10));
    for (const p of steps) {
      const b = poseBounds(p, segments);
      const room = [b.minX - fr.x, fr.x + fr.w - b.maxX, b.minY - fr.y, fr.y + fr.h - b.maxY].map((v) => v * px);
      assert.ok(Math.min(...room) >= 3, `${ex.id} ${w}×${h}: body clipped ${room.map((v) => v.toFixed(1))}`);
    }
  }
});

test('stage: ground line across the whole width, wall slab up to the edge', () => {
  for (const ex of exercises) {
    const { scene } = sceneOf(ex, 0, 412, 396);
    const fr = scene.frame;
    const top = !scene.staticBack.includes('fig-floor');
    if (!top) {
      assert.match(scene.staticBack, new RegExp(`fig-floor" d="M${(+fr.x.toFixed(1))}`.replace('.', '\\.')), `${ex.id}: floor starts at the edge`);
      assert.ok(FLOOR > fr.y && FLOOR < fr.y + fr.h, `${ex.id}: floor visible`);
    }
    const wall = scene.props.find((p) => p.type === 'wall' && p.line && !p.plane);
    if (wall) assert.match(scene.staticBack, /fig-wall-slab/, `${ex.id}: wall slab`);
    assert.doesNotMatch(scene.staticBack, /fig-prop-hatch/, `${ex.id}: no hatching on the stage`);
  }
});

test('stage: the figure is large (fills the stage in at least one direction or reaches the scale cap)', () => {
  for (const ex of exercises) {
    const { keyframes, scene } = sceneOf(ex, 0, 412, 396);
    const b = keyframes.map((p) => poseBounds(p, segments));
    const px = 412 / scene.frame.w;
    const bw = (Math.max(...b.map((x) => x.maxX)) - Math.min(...b.map((x) => x.minX))) * px;
    const bh = (Math.max(...b.map((x) => x.maxY)) - Math.min(...b.map((x) => x.minY))) * px;
    assert.ok(Math.max(bw / 412, bh / 396) > 0.42, `${ex.id}: figure too small (${bw.toFixed(0)}×${bh.toFixed(0)})`);
  }
});

test('poseAlong: ends are the first and last keyframe, middle keyframes are passed', () => {
  const ks = [0, 10, 40].map((hipL) => ({ root: { x: 0, y: 0 }, hipL }));
  assert.equal(poseAlong(ks, 0).hipL, 0);
  assert.equal(poseAlong(ks, 0.5).hipL, 10);
  assert.equal(poseAlong(ks, 1).hipL, 40);
  assert.equal(poseAlong(ks, 2).hipL, 40);
  assert.equal(poseAlong([ks[1]], 0.3).hipL, 10);
});

test('movingParts: working limbs are derived from the movement when the content names none', () => {
  const still = { root: { x: 100, y: 100 }, view: 'front', trunk: 0, hipL: 0, hipR: 0, kneeL: 0, kneeR: 0, shoulderL: 0, shoulderR: 0, elbowL: 0, elbowR: 0 };
  assert.deepEqual([...movingParts([still, still], segments)], []);
  assert.deepEqual([...movingParts([still, { ...still, shoulderL: 90 }], segments)], ['armL']);
  assert.ok(movingParts([still, { ...still, hipR: 40 }], segments).has('legR'));
});

test('a level without a band is drawn without it, the levels with a band keep it', () => {
  const squat = exercises.find((e) => e.id === 'mini-squat');
  assert.equal(figureSpecForExercise(squat, 0, overrides).band, null);
  assert.ok(figureSpecForExercise(squat, 0, overrides).bandOff, 'kept for a band chosen by hand');
  const withBand = squat.levels.findIndex((l) => l.band);
  assert.ok(figureSpecForExercise(squat, withBand, overrides).band);
  const stretch = exercises.find((e) => e.id === 'hamstring-stretch-band'); // the strap has no resistance level
  assert.ok(figureSpecForExercise(stretch, 0, overrides).band);
});
