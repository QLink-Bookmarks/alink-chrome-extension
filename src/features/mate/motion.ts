import type { MateManifest } from '@/lib/mates/manifest';
import { calculateFrame, calculateIdleDelay } from '@/lib/mates/playback';

type MotionState = 'standing' | 'blink' | 'hover' | 'dragging' | 'sleep' | 'wake' | 'active';
type Gesture = 'none' | 'pressed' | 'dragging';

export function createMateMotion(
  manifest: MateManifest,
  reducedMotion: boolean,
  render: (state: MotionState, frame: number) => void,
) {
  let state: MotionState = 'standing';
  let gesture: Gesture = 'none';
  let hovered = false;
  let paused = true;
  let holding = false;
  let heldActive = false;
  let lastInput = performance.now();
  let frameTimer: ReturnType<typeof setTimeout> | undefined;
  let idleTimer: ReturnType<typeof setTimeout> | undefined;
  let inputTimer: ReturnType<typeof setTimeout> | undefined;

  function isIdle() {
    return !paused && gesture === 'none' && (state === 'standing' || state === 'blink');
  }

  function checkIdle() {
    const threshold = manifest.animations.sleep?.idleThresholdMs;
    if (!isIdle() || threshold === undefined) return;
    const remaining = lastInput + threshold - performance.now();
    if (remaining > 0) {
      idleTimer = setTimeout(checkIdle, remaining);
    } else {
      show('sleep');
    }
  }

  function show(next: MotionState, settle = false) {
    clearTimeout(frameTimer);
    clearTimeout(idleTimer);
    clearTimeout(inputTimer);
    inputTimer = undefined;
    state = next;
    holding = false;
    const started = performance.now();
    const still = paused || settle;

    function draw() {
      const { frame, nextInMs } = calculateFrame(manifest, next, {
        baseState: 'standing',
        elapsedMs: performance.now() - started,
        reducedMotion: still || reducedMotion,
      });
      render(next, frame);
      holding = nextInMs === null && (next === 'sleep' || next === 'hover' || next === 'active');
      if (paused) return;
      if (nextInMs !== null) {
        frameTimer = setTimeout(draw, nextInMs);
      } else if (next === 'wake' || next === 'blink') {
        show(hovered ? 'hover' : 'standing');
      } else if (next === 'active' && !heldActive) {
        show(hovered ? 'hover' : 'standing', true);
      } else if (next === 'standing' && gesture === 'none') {
        const blink = manifest.animations.blink;
        if (!blink?.intervalRangeMs) return;
        const delay = calculateIdleDelay(blink, Math.random(), reducedMotion);
        if (delay !== null) frameTimer = setTimeout(() => show('blink'), delay);
      }
    }

    draw();
    if (state === next) checkIdle();
  }

  return {
    recordInput() {
      if (paused) return;
      lastInput = performance.now();
      if ((state !== 'sleep' && state !== 'blink') || inputTimer !== undefined) return;
      inputTimer = setTimeout(() => {
        inputTimer = undefined;
        if (gesture !== 'none') return;
        if (state === 'sleep') show(reducedMotion ? (hovered ? 'hover' : 'standing') : 'wake');
        if (state === 'blink') show('standing');
      }, 0);
    },
    setInteraction(nextHover: boolean, nextGesture: Gesture, dropped = false) {
      const wasPressed = gesture === 'pressed';
      hovered = nextHover;
      gesture = nextGesture;
      if (paused) return;
      if (gesture === 'dragging') {
        if (state !== 'dragging') show('dragging');
      } else if (state === 'active') {
        return;
      } else if (state === 'sleep') {
        if ((hovered && gesture === 'none') || (wasPressed && gesture === 'none')) {
          show(reducedMotion ? (hovered ? 'hover' : 'standing') : 'wake');
        }
      } else if (state !== 'wake') {
        const next = hovered ? 'hover' : 'standing';
        if (state !== next || gesture === 'pressed' || wasPressed) show(next, dropped);
      }
    },
    press(hold: boolean) {
      heldActive = hold;
      show('active');
    },
    release(nextHover: boolean) {
      heldActive = false;
      hovered = nextHover;
      lastInput = performance.now();
      show(hovered ? 'hover' : 'standing', true);
    },
    setPaused(next: boolean) {
      if (paused === next) return;
      paused = next;
      lastInput = performance.now();
      hovered = false;
      gesture = 'none';
      show(heldActive ? 'active' : state === 'sleep' ? 'sleep' : 'standing', true);
    },
    setReducedMotion(next: boolean) {
      reducedMotion = next;
      show(state, holding);
    },
    setManifest(next: MateManifest) {
      manifest = next;
      show(state, holding);
    },
    dispose() {
      clearTimeout(frameTimer);
      clearTimeout(idleTimer);
      clearTimeout(inputTimer);
    },
  };
}
