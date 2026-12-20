import { useEffect, useState } from 'react';
import { browser } from 'wxt/browser';
import { readSaveDefaults, settingsKeys } from '@/features/settings/settings-keys';

const key = settingsKeys.generateAction;

export function useSaveDefaults() {
  const [defaults, setDefaults] = useState(() => readSaveDefaults({}));

  useEffect(() => {
    let active = true;
    let receivedChange = false;
    const handleChange: Parameters<typeof browser.storage.sync.onChanged.addListener>[0] = (
      changes,
    ) => {
      if (!changes[key]) return;
      receivedChange = true;
      setDefaults(readSaveDefaults({ [key]: changes[key].newValue }));
    };

    browser.storage.sync.onChanged.addListener(handleChange);
    void browser.storage.sync
      .get(key)
      .then((stored) => {
        if (active && !receivedChange) setDefaults(readSaveDefaults(stored));
      })
      .catch(() => undefined);

    return () => {
      active = false;
      browser.storage.sync.onChanged.removeListener(handleChange);
    };
  }, []);

  return defaults;
}
