import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import sprite from '../../../public/mates/characters/a-pink/32/manifest.json';
import { readMateManifest } from '@/lib/mates/manifest';
import { createMateMotion } from './motion';

beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] }));
afterEach(() => vi.useRealTimers());

test('uses the supplied frame sequence, durations, blink interval and sleep threshold', () => {
  const manifest = readMateManifest(structuredClone(sprite), 'a-pink', 32);
  Object.assign(manifest.animations.blink!, {
    intervalRangeMs: [100, 100],
    frames: [3, 2],
    durationsMs: [50, 25],
  });
  manifest.animations.sleep!.idleThresholdMs = 300;
  const render = vi.fn();
  const motion = createMateMotion(manifest, false, render);
  motion.setPaused(false);
  vi.advanceTimersByTime(99);
  expect(render).toHaveBeenLastCalledWith('standing', 0);
  vi.advanceTimersByTime(1);
  expect(render).toHaveBeenLastCalledWith('blink', 3);
  vi.advanceTimersByTime(50);
  expect(render).toHaveBeenLastCalledWith('blink', 2);
  vi.advanceTimersByTime(25);
  expect(render).toHaveBeenLastCalledWith('standing', 0);
  vi.advanceTimersByTime(125);
  expect(render).toHaveBeenLastCalledWith('sleep', 30);
  motion.dispose();
});

test('sprite changes and blink frames do not reset the idle deadline', () => {
  const manifest = readMateManifest(sprite, 'a-pink', 32);
  const render = vi.fn();
  const motion = createMateMotion(manifest, false, render);
  motion.setPaused(false);
  vi.advanceTimersByTime(119_000);
  motion.setManifest(readMateManifest(sprite, 'a-pink', 32));
  vi.advanceTimersByTime(1_000);
  expect(render).toHaveBeenLastCalledWith('sleep', 30);
  motion.dispose();
});

test('going straight from a sleeping press to a drag skips waking', () => {
  const manifest = readMateManifest(sprite, 'a-pink', 32);
  const render = vi.fn();
  const motion = createMateMotion(manifest, false, render);
  motion.setPaused(false);
  vi.advanceTimersByTime(121_000);
  motion.setInteraction(true, 'pressed');
  motion.recordInput();
  vi.advanceTimersByTime(1);
  expect(render).toHaveBeenLastCalledWith('sleep', 32);
  motion.setInteraction(false, 'dragging');
  expect(render).toHaveBeenLastCalledWith('dragging', 27);
  expect(render.mock.calls.some(([state]) => state === 'wake')).toBe(false);
  motion.dispose();
});
