interface IdleTimers {
  set: (callback: () => void, delay: number) => ReturnType<typeof setTimeout>;
  clear: (timer: ReturnType<typeof setTimeout>) => void;
}

export function createSummonIdle(
  onIdle: () => void,
  { set, clear: clearTimer }: IdleTimers = { set: setTimeout, clear: clearTimeout },
) {
  let running = false;
  let held = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function clear() {
    if (timer !== undefined) clearTimer(timer);
    timer = undefined;
  }

  function touch() {
    clear();
    if (!running || held) return;
    timer = set(() => {
      timer = undefined;
      running = false;
      onIdle();
    }, 30_000);
  }

  return {
    start() {
      running = true;
      touch();
    },
    touch,
    hold() {
      held = true;
      clear();
    },
    release() {
      if (!held) return;
      held = false;
      touch();
    },
    dispose() {
      running = false;
      held = false;
      clear();
    },
  };
}
