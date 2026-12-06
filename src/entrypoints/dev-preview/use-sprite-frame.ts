import { useEffect, useState } from 'react';
import type { MateManifest } from '@/lib/mates/manifest';
import { calculateFrame, calculateIdleDelay } from '@/lib/mates/playback';

export function useSpriteFrame(manifest: MateManifest, state: string, baseState: string) {
  const [frame, setFrame] = useState(
    () =>
      calculateFrame(manifest, state, {
        baseState,
        reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
      }).frame,
  );

  useEffect(() => {
    const preference = matchMedia('(prefers-reduced-motion: reduce)');
    const animation = manifest.animations[state]!;
    let timer: ReturnType<typeof setTimeout> | undefined;

    function start(resumed: boolean) {
      clearTimeout(timer);
      if (document.hidden) return;
      const reducedMotion = preference.matches;
      const started = performance.now();
      const repeatsWhenIdle = animation.intervalRangeMs !== undefined;

      function show() {
        if (document.hidden) return;
        const result = calculateFrame(manifest, state, {
          baseState,
          elapsedMs: performance.now() - started,
          reducedMotion,
          resumed: resumed && animation.mode !== 'loop',
        });
        setFrame(result.frame);
        if (result.nextInMs !== null) {
          timer = setTimeout(show, result.nextInMs);
        } else if (repeatsWhenIdle && !reducedMotion) {
          const delay = calculateIdleDelay(animation, Math.random(), reducedMotion);
          if (delay !== null) timer = setTimeout(() => start(false), delay);
        }
      }
      show();
    }

    const handleVisibilityChange = () => start(true);
    const handleMotionChange = () => start(false);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    preference.addEventListener('change', handleMotionChange);
    start(false);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      preference.removeEventListener('change', handleMotionChange);
    };
  }, [manifest, state, baseState]);

  return frame;
}
