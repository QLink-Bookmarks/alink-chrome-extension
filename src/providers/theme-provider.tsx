import { useLayoutEffect, type ReactNode } from 'react';
import { readThemeSetting, settingsKeys } from '@/features/settings/settings-keys';
import { useSyncSetting } from '@/features/settings/use-sync-setting';
import type { AccentName } from '@/lib/theme/accents.generated';
import { applyTheme, systemTheme, type ThemeMode } from '@/lib/theme/theme';

interface ThemeProviderProps {
  children: ReactNode;
  root?: HTMLElement;
  mode?: ThemeMode;
  accent?: AccentName;
}

export function ThemeProvider({
  children,
  root = document.documentElement,
  mode,
  accent = 'gray',
}: ThemeProviderProps) {
  const [setting] = useSyncSetting(mode ? undefined : settingsKeys.theme, readThemeSetting);
  const ready = mode !== undefined || setting !== undefined;
  const theme = mode ?? (setting === 'system' ? undefined : setting);

  useLayoutEffect(() => {
    const preference = systemTheme();
    const syncTheme = () =>
      applyTheme(root, theme ?? (preference.matches ? 'dark' : 'light'), accent);
    syncTheme();
    if (!ready) {
      const opacity = root.style.opacity;
      root.style.setProperty('opacity', '0');
      return () => {
        root.style.setProperty('opacity', opacity);
      };
    }
    if (!theme) {
      preference.addEventListener('change', syncTheme);
      return () => preference.removeEventListener('change', syncTheme);
    }
  }, [root, theme, accent, ready]);

  return children;
}
