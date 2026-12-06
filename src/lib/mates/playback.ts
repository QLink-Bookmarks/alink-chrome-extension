import type { MateAnimation, MateManifest } from './manifest';

interface PlaybackOptions {
  baseState: string;
  elapsedMs?: number;
  reducedMotion?: boolean;
  resumed?: boolean;
}

interface PlaybackFrame {
  frame: number;
  nextInMs: number | null;
}

function terminalFrame(animation: MateAnimation): number {
  return animation.frames[animation.frames.length - 1]!;
}

export function calculateFrame(
  { animations }: MateManifest,
  state: string,
  { baseState, elapsedMs = 0, reducedMotion = false, resumed = false }: PlaybackOptions,
): PlaybackFrame {
  const animation = Object.hasOwn(animations, state) ? animations[state] : undefined;
  if (!animation) throw new Error(`Unknown mate state: ${state}.`);

  const first = animation.frames[0]!;
  if (animation.mode === 'static' || (animation.mode === 'loop' && reducedMotion)) {
    return { frame: first, nextInMs: null };
  }
  if (!reducedMotion && (!resumed || animation.mode === 'loop')) {
    const total = animation.durationsMs.reduce((sum, duration) => sum + duration, 0);
    let remainder = Math.max(0, resumed ? 0 : elapsedMs);
    if (animation.mode === 'loop') remainder %= total;
    for (const [index, duration] of animation.durationsMs.entries()) {
      if (remainder < duration) {
        const holdsHere = animation.mode === 'once-hold' && index === animation.frames.length - 1;
        return {
          frame: animation.frames[index]!,
          nextInMs: holdsHere ? null : duration - remainder,
        };
      }
      remainder -= duration;
    }
  }
  if (animation.mode === 'once-return') {
    const target = animation.returnTo === 'current_base' ? baseState : animation.returnTo;
    const pose = target && Object.hasOwn(animations, target) ? animations[target] : undefined;
    if (!pose) throw new Error(`Unknown mate return pose: ${target}.`);
    return { frame: terminalFrame(pose), nextInMs: null };
  }
  return { frame: terminalFrame(animation), nextInMs: null };
}

export function calculateIdleDelay(
  animation: MateAnimation,
  sample: number,
  reducedMotion: boolean,
) {
  if (animation.intervalRangeMs && !reducedMotion) {
    const [min, max] = animation.intervalRangeMs;
    return min + Math.floor(Math.min(1, Math.max(0, sample)) * (max - min));
  }
  return animation.idleThresholdMs ?? null;
}
