import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import sprite from '../../../public/mates/characters/linky-pink/32/sprite.json';
import { readMateManifest } from '@/lib/mates/manifest';
import { createMateMotion, playMatePreview, selectHeadImage } from './motion';

beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] }));
afterEach(() => vi.useRealTimers());

test('the settings preview uses two manifest saving cycles and holds the final sleep pose for two seconds', () => {
  const manifest = readMateManifest(sprite, 'linky-pink', 32);
  const render = vi.fn();
  const finish = vi.fn();
  const motion = createMateMotion(manifest, false, render, vi.fn());
  motion.setPaused(false);
  playMatePreview(motion, manifest, 'saving', false, finish);
  const saving = manifest.animations.saving!;
  const cycle = saving.durationsMs.reduce((sum, ms) => sum + ms, 0);
  vi.advanceTimersByTime(2 * cycle - 1);
  expect(
    render.mock.calls.filter(([state]) => state === 'saving').map(([, frame]) => frame),
  ).toEqual([...saving.frames, ...saving.frames]);
  expect(finish).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  expect(render).toHaveBeenLastCalledWith('standing', manifest.animations.standing!.frames[0]);
  expect(finish).toHaveBeenCalledTimes(1);

  playMatePreview(motion, manifest, 'sleep', false, finish);
  const sleep = manifest.animations.sleep!;
  const settle = sleep.durationsMs.slice(0, -1).reduce((sum, ms) => sum + ms, 0);
  vi.advanceTimersByTime(settle + 1_999);
  expect(render).toHaveBeenLastCalledWith('sleep', sleep.frames.at(-1));
  vi.advanceTimersByTime(2);
  const wake = manifest.animations.wake!;
  expect(render).toHaveBeenLastCalledWith('wake', wake.frames[0]);
  vi.advanceTimersByTime(wake.durationsMs.reduce((sum, ms) => sum + ms, 0));
  expect(render).toHaveBeenLastCalledWith('standing', manifest.animations.standing!.frames[0]);
  expect(finish).toHaveBeenCalledTimes(2);
  motion.dispose();
});

test('uses the supplied frame sequence, durations, blink interval and sleep threshold', () => {
  const manifest = readMateManifest(structuredClone(sprite), 'linky-pink', 32);
  Object.assign(manifest.animations.blink!, {
    intervalRangeMs: [100, 100],
    frames: [3, 2],
    durationsMs: [50, 25],
  });
  manifest.animations.sleep!.idleThresholdMs = 300;
  const render = vi.fn();
  const motion = createMateMotion(manifest, false, render, vi.fn());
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
  const manifest = readMateManifest(sprite, 'linky-pink', 32);
  const render = vi.fn();
  const motion = createMateMotion(manifest, false, render, vi.fn());
  motion.setPaused(false);
  vi.advanceTimersByTime(119_000);
  motion.setManifest(readMateManifest(sprite, 'linky-pink', 32));
  vi.advanceTimersByTime(1_000);
  expect(render).toHaveBeenLastCalledWith('sleep', 30);
  motion.dispose();
});

test('going straight from a sleeping press to a drag skips waking', () => {
  const manifest = readMateManifest(sprite, 'linky-pink', 32);
  const render = vi.fn();
  const motion = createMateMotion(manifest, false, render, vi.fn());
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

test('wakes on queued input even when the motion preference changes before it runs', () => {
  const manifest = readMateManifest(sprite, 'linky-pink', 32);
  const render = vi.fn();
  const motion = createMateMotion(manifest, true, render, vi.fn());
  motion.setPaused(false);
  vi.advanceTimersByTime(121_000);
  expect(render).toHaveBeenLastCalledWith('sleep', manifest.animations.sleep!.frames.at(-1));
  motion.recordInput();
  motion.setReducedMotion(false);
  vi.advanceTimersByTime(0);
  expect(render).toHaveBeenLastCalledWith('wake', manifest.animations.wake!.frames[0]);
  motion.dispose();
});

test('selects exactly one head image in priority order', () => {
  expect(selectHeadImage('unknown', null, false)).toBeNull();
  expect(selectHeadImage('not-saved', null, false)).toBe('bookmark-plus');
  expect(selectHeadImage('no-folder', null, false)).toBe('check');
  expect(selectHeadImage('folder', null, false)).toBe('folder-check');
  expect(selectHeadImage('folder', null, true)).toBe('hover-rays');
  expect(selectHeadImage('folder', 'saving', true)).toBe('saving-chain');
  expect(selectHeadImage('folder', 'error', true)).toBe('error');
  expect(selectHeadImage('folder', 'archive_success', false)).toBe('folder-check');
});

test('plays saving over active, retains the chain during drag, and returns from error to active', () => {
  const manifest = readMateManifest(sprite, 'linky-pink', 32);
  const saving = manifest.animations.saving!;
  const error = manifest.animations.error!;
  const render = vi.fn();
  const head = vi.fn();
  const motion = createMateMotion(manifest, false, render, head);
  motion.setPaused(false);
  motion.setLinkLook('not-saved');
  motion.setInteraction(true, 'none');
  expect(head).toHaveBeenLastCalledWith('hover-rays');
  motion.press(true);
  expect(head).toHaveBeenLastCalledWith('bookmark-plus');
  motion.setActivity('saving');
  expect(render).toHaveBeenLastCalledWith('saving', saving.frames[0]);
  expect(head).toHaveBeenLastCalledWith('saving-chain');
  vi.advanceTimersByTime(saving.durationsMs[0]!);
  expect(render).toHaveBeenLastCalledWith('saving', saving.frames[1]);
  vi.advanceTimersByTime(saving.durationsMs.slice(1).reduce((sum, ms) => sum + ms, 0));
  expect(render).toHaveBeenLastCalledWith('saving', saving.frames[0]);
  motion.setInteraction(false, 'dragging');
  expect(render).toHaveBeenLastCalledWith('dragging', manifest.animations.dragging!.frames[0]);
  expect(head).toHaveBeenLastCalledWith('saving-chain');
  motion.setInteraction(true, 'none');
  expect(render).toHaveBeenLastCalledWith('saving', saving.frames[0]);
  motion.setActivity('error');
  expect(render).toHaveBeenLastCalledWith('error', error.frames[0]);
  expect(head).toHaveBeenLastCalledWith('error');
  vi.advanceTimersByTime(error.durationsMs.reduce((sum, ms) => sum + ms, 0));
  expect(render).toHaveBeenLastCalledWith('active', manifest.animations.active!.frames.at(-1));
  expect(head).toHaveBeenLastCalledWith('bookmark-plus');
  motion.release(false);
  expect(render).toHaveBeenLastCalledWith('standing', manifest.animations.standing!.frames[0]);
  motion.dispose();
});

test('shows the new badge at the start of success and finishes in the latest saved pose', () => {
  const manifest = readMateManifest(sprite, 'linky-pink', 32);
  const success = manifest.animations.archive_success!;
  const render = vi.fn();
  const head = vi.fn();
  const motion = createMateMotion(manifest, false, render, head);
  motion.setPaused(false);
  motion.setActivity('saving');
  motion.setLinkLook('folder');
  expect(head).toHaveBeenLastCalledWith('saving-chain');
  motion.setActivity('archive_success');
  expect(render).toHaveBeenLastCalledWith('archive_success', success.frames[0]);
  expect(head).toHaveBeenLastCalledWith('folder-check');
  vi.advanceTimersByTime(success.durationsMs[0]!);
  motion.setLinkLook('no-folder');
  expect(head).toHaveBeenLastCalledWith('check');
  vi.advanceTimersByTime(success.durationsMs.slice(1).reduce((sum, ms) => sum + ms, 0));
  expect(render).toHaveBeenLastCalledWith(
    'archived_no_folder',
    manifest.animations.archived_no_folder!.frames[0],
  );
  motion.dispose();
});

test('uses static saving and success poses and times the error badge in reduced motion', () => {
  const manifest = readMateManifest(sprite, 'linky-pink', 32);
  const render = vi.fn();
  const head = vi.fn();
  const motion = createMateMotion(manifest, true, render, head);
  motion.setPaused(false);
  motion.setActivity('saving');
  vi.advanceTimersByTime(1_000);
  expect(render).toHaveBeenLastCalledWith('saving', manifest.animations.saving!.frames[0]);
  expect(head).toHaveBeenLastCalledWith('saving-chain');
  motion.setLinkLook('folder');
  motion.setActivity('archive_success');
  const saved = manifest.animations.archived_folder!.frames[0];
  expect(render).toHaveBeenLastCalledWith('archived_folder', saved);
  expect(head).toHaveBeenLastCalledWith('folder-check');
  expect(render.mock.calls.some(([state]) => state === 'archive_success')).toBe(false);
  motion.setActivity('error');
  expect(render).toHaveBeenLastCalledWith('archived_folder', saved);
  expect(head).toHaveBeenLastCalledWith('error');
  motion.press(true);
  expect(render).toHaveBeenLastCalledWith('active', manifest.animations.active!.frames.at(-1));
  const duration = manifest.animations.error!.durationsMs.reduce((sum, ms) => sum + ms, 0);
  vi.advanceTimersByTime(duration - 1);
  expect(head).toHaveBeenLastCalledWith('error');
  vi.advanceTimersByTime(1);
  expect(head).toHaveBeenLastCalledWith('folder-check');
  motion.dispose();
});
