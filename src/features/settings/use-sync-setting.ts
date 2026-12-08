import { useCallback, useEffect, useRef, useState } from 'react';
import { browser } from 'wxt/browser';

export function useSyncSetting<T>(
  key: string | undefined,
  read: (values: Record<string, unknown>) => T,
) {
  const [value, setValue] = useState<T>();
  const write = useRef<(next: T) => void>(undefined);

  useEffect(() => {
    if (!key) return;

    let active = true;
    let stored: { value: T } | undefined;
    let storageRevision = 0;
    let pending = 0;
    let writes = Promise.resolve();

    function handleChange(changes: Record<string, { newValue?: unknown }>) {
      if (!key || !changes[key]) return;
      storageRevision += 1;
      stored = { value: read({ [key]: changes[key].newValue }) };
      if (pending === 0) setValue(stored.value);
    }

    browser.storage.sync.onChanged.addListener(handleChange);
    void browser.storage.sync
      .get(key)
      .then((values) => {
        if (!active || storageRevision > 0) return;
        stored = { value: read(values) };
        setValue(stored.value);
      })
      .catch(() => undefined);

    write.current = (next) => {
      if (!stored) return;
      pending += 1;
      setValue(next);
      writes = writes.then(async () => {
        const revision = storageRevision;
        const saved = await browser.storage.sync.set({ [key]: next }).then(
          () => true,
          () => false,
        );
        if (saved && revision === storageRevision) stored = { value: next };
        pending -= 1;
        if (active && pending === 0) setValue(stored?.value);
      });
    };

    return () => {
      active = false;
      write.current = undefined;
      browser.storage.sync.onChanged.removeListener(handleChange);
    };
  }, [key, read]);

  const setSetting = useCallback((next: T) => write.current?.(next), []);
  return [value, setSetting] as const;
}
