import { expect, test } from 'vitest';
import { readMateManifest, type MateAnimation } from './manifest';
import { calculateFrame, calculateIdleDelay } from './playback';

const source = {
  schemaVersion: 1,
  id: 'fixture',
  frameSize: 32,
  atlas: 'atlas.png',
  atlasColumns: 4,
  atlasRows: 1,
  frames: Array.from({ length: 4 }, (_, index) => ({
    index,
    x: index * 32,
    y: 0,
    width: 32,
    height: 32,
  })),
  animations: {
    base: { mode: 'static', frames: [0], durationsMs: [0], returnTo: null, label: '기본' },
    saved: { mode: 'static', frames: [3], durationsMs: [0], returnTo: null, label: '저장됨' },
    hover: {
      mode: 'once-hold',
      frames: [1, 2],
      durationsMs: [30, 50],
      returnTo: null,
      label: '호버',
    },
    blink: {
      mode: 'once-return',
      frames: [2, 1],
      durationsMs: [40, 20],
      returnTo: 'current_base',
      intervalRangeMs: [100, 200],
      label: '깜박임',
    },
    saving: {
      mode: 'loop',
      frames: [1, 2],
      durationsMs: [70, 30],
      returnTo: null,
      label: '저장 중',
    },
    sleep: {
      mode: 'once-hold',
      frames: [1, 2],
      durationsMs: [30, 50],
      returnTo: null,
      idleThresholdMs: 300,
      label: '수면',
    },
    wake: {
      mode: 'once-return',
      frames: [2, 1],
      durationsMs: [40, 20],
      returnTo: 'saved',
      label: '기상',
    },
  } satisfies Record<string, MateAnimation>,
};
const manifest = readMateManifest(source, 'fixture', 32);
const baseState = 'saved';

test('a static pose has no next frame', () => {
  expect(calculateFrame(manifest, baseState, { baseState })).toEqual({ frame: 3, nextInMs: null });
});

test('plays a hold animation and drops the timer on its terminal frame', () => {
  expect(calculateFrame(manifest, 'hover', { baseState, elapsedMs: 29 })).toEqual({
    frame: 1,
    nextInMs: 1,
  });
  expect(calculateFrame(manifest, 'hover', { baseState, elapsedMs: 30 })).toEqual({
    frame: 2,
    nextInMs: null,
  });
});

test('plays each return frame for its manifest duration before returning to the live base pose', () => {
  expect(calculateFrame(manifest, 'blink', { baseState, elapsedMs: 40 })).toEqual({
    frame: 1,
    nextInMs: 20,
  });
  expect(calculateFrame(manifest, 'blink', { baseState, elapsedMs: 60 })).toEqual({
    frame: 3,
    nextInMs: null,
  });
});

test('loops on manifest boundaries', () => {
  expect(calculateFrame(manifest, 'saving', { baseState, elapsedMs: 170 })).toEqual({
    frame: 2,
    nextInMs: 30,
  });
  expect(calculateFrame(manifest, 'saving', { baseState, elapsedMs: 200 })).toEqual({
    frame: 1,
    nextInMs: 70,
  });
});

test('plays a renamed state with a different frame order and time', () => {
  const revised = readMateManifest(
    {
      ...source,
      animations: {
        custom: { ...source.animations.saving, frames: [3, 0], durationsMs: [400, 2] },
      },
    },
    'fixture',
    32,
  );
  expect(calculateFrame(revised, 'custom', { baseState, elapsedMs: 400 })).toEqual({
    frame: 0,
    nextInMs: 2,
  });
});

test('reduced motion holds stable frames and skips blink and wake animations', () => {
  const options = { baseState: 'base', reducedMotion: true };
  expect(calculateFrame(manifest, 'hover', options)).toEqual({ frame: 2, nextInMs: null });
  expect(calculateFrame(manifest, 'saving', options)).toEqual({ frame: 1, nextInMs: null });
  expect(calculateFrame(manifest, 'blink', options)).toEqual({ frame: 0, nextInMs: null });
  expect(calculateFrame(manifest, 'wake', options)).toEqual({ frame: 3, nextInMs: null });
  expect(calculateIdleDelay(source.animations.blink, 0.6, true)).toBeNull();
  expect(calculateIdleDelay(source.animations.sleep, 0.6, true)).toBe(300);
});

test('resuming holds terminal poses, restarts loops and starts a full idle delay', () => {
  const options = { baseState, elapsedMs: 8_050, resumed: true };
  expect(calculateFrame(manifest, 'hover', options)).toEqual({ frame: 2, nextInMs: null });
  expect(calculateFrame(manifest, 'blink', options)).toEqual({ frame: 3, nextInMs: null });
  expect(calculateFrame(manifest, 'saving', options)).toEqual({ frame: 1, nextInMs: 70 });
  expect(calculateIdleDelay(source.animations.blink, 0.6, false)).toBe(160);
});

test('rejects references to missing frames and invalid timing', () => {
  for (const patch of [
    { frames: [9, 1] },
    { durationsMs: [10] },
    { durationsMs: [10, -1] },
    { returnTo: 'unknown' },
  ]) {
    const broken = { ...source, animations: { blink: { ...source.animations.blink, ...patch } } };
    expect(() => readMateManifest(broken, 'fixture', 32)).toThrow(/blink/);
  }
});
