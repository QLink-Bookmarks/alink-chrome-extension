import { useEffect, useState } from 'react';
import { browser } from 'wxt/browser';
import { previewKeys, readPreviewSettings, type PreviewSettings } from './preview-settings';

const keys = Object.values(previewKeys);

export function usePreviewSettings(): PreviewSettings | undefined {
  const [settings, setSettings] = useState<PreviewSettings>();

  useEffect(() => {
    let active = true;
    let loaded = false;
    let values: Record<string, unknown> = {};
    const handleChange: Parameters<typeof browser.storage.sync.onChanged.addListener>[0] = (
      changes,
    ) => {
      let changed = false;
      for (const key of keys) {
        if (!changes[key]) continue;
        values[key] = changes[key].newValue;
        changed = true;
      }
      if (loaded && changed) setSettings(readPreviewSettings(values));
    };

    browser.storage.sync.onChanged.addListener(handleChange);
    void browser.storage.sync
      .get(keys)
      .then((stored) => {
        if (!active) return;
        values = { ...stored, ...values };
        loaded = true;
        setSettings(readPreviewSettings(values));
      })
      .catch(() => undefined);

    return () => {
      active = false;
      browser.storage.sync.onChanged.removeListener(handleChange);
    };
  }, []);

  return settings;
}
