import type { MateManifest } from '@/lib/mates/manifest';
import { calculateFrame, calculateIdleDelay } from '@/lib/mates/playback';

export type LinkLook = 'unknown' | 'not-saved' | 'no-folder' | 'folder';
export type MateActivity = 'saving' | 'error' | 'archive_success' | null;

const linkLooks = {
  unknown: { pose: 'standing', badge: null },
  'not-saved': { pose: 'standing', badge: 'bookmark-plus' },
  'no-folder': { pose: 'archived_no_folder', badge: 'check' },
  folder: { pose: 'archived_folder', badge: 'folder-check' },
} as const;

type BaseState = (typeof linkLooks)[LinkLook]['pose'];
type MotionState =
  | BaseState
  | Exclude<MateActivity, null>
  | 'blink'
  | 'hover'
  | 'dragging'
  | 'sleep'
  | 'wake'
  | 'active';
type Gesture = 'none' | 'pressed' | 'dragging';

export function selectHeadImage(look: LinkLook, activity: MateActivity, showHover: boolean) {
  if (activity === 'saving') return 'saving-chain';
  if (activity === 'error') return 'error';
  if (showHover) return 'hover-rays';
  return linkLooks[look].badge;
}

export type HeadImage = ReturnType<typeof selectHeadImage>;

export function createMateMotion(
  manifest: MateManifest,
  reducedMotion: boolean,
  render: (state: MotionState, frame: number) => void,
  renderHead: (image: HeadImage) => void,
) {
  let look: LinkLook = 'unknown';
  let baseState: BaseState = linkLooks[look].pose;
  let state: MotionState = baseState;
  let activity: MateActivity = null;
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
    return !paused && gesture === 'none' && (state === baseState || state === 'blink');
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

  function drawHead() {
    renderHead(selectHeadImage(look, activity, state === 'hover'));
  }

  function drawStillError() {
    const pose = heldActive ? 'active' : baseState;
    const { frame } = calculateFrame(manifest, pose, { baseState, reducedMotion: true });
    render(pose, frame);
  }

  function finishActivity() {
    activity = null;
    show(heldActive ? 'active' : baseState, true);
  }

  function show(next: MotionState, settle = false) {
    clearTimeout(frameTimer);
    clearTimeout(idleTimer);
    if (next !== state || paused) {
      clearTimeout(inputTimer);
      inputTimer = undefined;
    }
    state = next;
    holding = false;
    const started = performance.now();
    const still = paused || settle;

    function draw() {
      if (next === 'error' && (paused || reducedMotion)) {
        const duration = manifest.animations.error!.durationsMs.reduce((sum, ms) => sum + ms, 0);
        drawStillError();
        drawHead();
        if (!paused) {
          frameTimer = setTimeout(finishActivity, duration);
        }
        return;
      }
      const { frame, nextInMs } = calculateFrame(manifest, next, {
        baseState,
        elapsedMs: performance.now() - started,
        reducedMotion: still || reducedMotion,
      });
      if (nextInMs === null && (next === 'error' || next === 'archive_success')) {
        finishActivity();
        return;
      }
      render(next, frame);
      drawHead();
      holding = nextInMs === null && (next === 'sleep' || next === 'hover' || next === 'active');
      if (paused) return;
      if (nextInMs !== null) {
        frameTimer = setTimeout(draw, nextInMs);
      } else if (next === 'wake' || next === 'blink') {
        show(hovered ? 'hover' : baseState);
      } else if (next === 'active' && !heldActive) {
        show(hovered ? 'hover' : baseState, true);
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
    sleepNow() {
      if (manifest.animations.sleep) show('sleep');
    },
    setLinkLook(next: LinkLook) {
      if (look === next) return;
      const wasBase = state === baseState;
      look = next;
      baseState = linkLooks[look].pose;
      if ((wasBase && state !== baseState) || (state === 'blink' && baseState !== 'standing')) {
        show(baseState);
      } else {
        if (state === 'error' && (paused || reducedMotion)) drawStillError();
        drawHead();
      }
    },
    setActivity(next: MateActivity) {
      if (activity === next) return;
      activity = next;
      if (gesture === 'dragging') drawHead();
      else show(activity ?? (heldActive ? 'active' : baseState), !activity);
    },
    recordInput() {
      if (paused) return;
      lastInput = performance.now();
      if ((state !== 'sleep' && state !== 'blink') || inputTimer !== undefined) return;
      inputTimer = setTimeout(() => {
        inputTimer = undefined;
        if (gesture !== 'none') return;
        if (state === 'sleep') show(reducedMotion ? (hovered ? 'hover' : baseState) : 'wake');
        if (state === 'blink') show(baseState);
      }, 0);
    },
    setInteraction(nextHover: boolean, nextGesture: Gesture, dropped = false) {
      const wasPressed = gesture === 'pressed';
      hovered = nextHover;
      gesture = nextGesture;
      if (paused) return;
      if (gesture === 'dragging') {
        if (state !== 'dragging') show('dragging');
      } else if (activity) {
        if (state !== activity) show(activity);
      } else if (heldActive && state === 'dragging') {
        show('active', true);
      } else if (state === 'active') {
        return;
      } else if (state === 'sleep') {
        if ((hovered && gesture === 'none') || (wasPressed && gesture === 'none')) {
          show(reducedMotion ? (hovered ? 'hover' : baseState) : 'wake');
        }
      } else if (state !== 'wake') {
        const next = hovered ? 'hover' : baseState;
        if (state !== next || gesture === 'pressed' || wasPressed) show(next, dropped);
      }
    },
    press(hold: boolean) {
      heldActive = hold;
      if (state === 'error' && (paused || reducedMotion)) drawStillError();
      if (!activity && gesture !== 'dragging') show('active');
    },
    release(nextHover: boolean) {
      heldActive = false;
      hovered = nextHover;
      lastInput = performance.now();
      if (state === 'error' && (paused || reducedMotion)) drawStillError();
      if (!activity && gesture !== 'dragging') show(hovered ? 'hover' : baseState, true);
    },
    setPaused(next: boolean) {
      if (paused === next) return;
      paused = next;
      lastInput = performance.now();
      hovered = false;
      gesture = 'none';
      const nextState =
        activity ?? (heldActive ? 'active' : state === 'sleep' ? 'sleep' : baseState);
      show(nextState, activity === null);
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

export type MatePreview = 'saving' | 'success' | 'saved' | 'error' | 'sleep';

export function playMatePreview(
  motion: ReturnType<typeof createMateMotion> | undefined,
  manifest: MateManifest,
  preview: MatePreview,
  reducedMotion: boolean,
  onFinished: () => void,
) {
  let timer: ReturnType<typeof setTimeout>;
  const duration = (name: string) =>
    manifest.animations[name]!.durationsMs.reduce((sum, ms) => sum + ms, 0);
  const next =
    preview === 'saving'
      ? 'saving'
      : preview === 'error'
        ? 'error'
        : preview === 'success'
          ? 'archive_success'
          : null;

  function cancel() {
    clearTimeout(timer);
    motion?.setActivity(null);
    motion?.setLinkLook('unknown');
    motion?.release(false);
  }

  function finish() {
    cancel();
    onFinished();
  }

  if (preview === 'sleep') {
    const settle = reducedMotion
      ? 0
      : manifest.animations.sleep!.durationsMs.slice(0, -1).reduce((sum, ms) => sum + ms, 0);
    motion?.sleepNow();
    timer = setTimeout(() => {
      motion?.recordInput();
      timer = setTimeout(finish, reducedMotion ? 0 : duration('wake'));
    }, settle + 2_000);
  } else {
    motion?.setLinkLook(preview === 'success' || preview === 'saved' ? 'folder' : 'unknown');
    motion?.setActivity(next);
    const playFor =
      preview === 'saved'
        ? 3_000
        : preview === 'success'
          ? (reducedMotion || !motion ? 0 : duration('archive_success')) + 1_500
          : preview === 'saving'
            ? duration('saving') * 2
            : duration('error');
    timer = setTimeout(finish, playFor);
  }

  return cancel;
}
