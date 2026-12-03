import { useLayoutEffect, type ReactNode } from 'react';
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
  useLayoutEffect(() => {
    const preference = systemTheme();
    const syncTheme = () =>
      applyTheme(root, mode ?? (preference.matches ? 'dark' : 'light'), accent);
    syncTheme();
    if (!mode) {
      preference.addEventListener('change', syncTheme);
      return () => preference.removeEventListener('change', syncTheme);
    }
  }, [root, mode, accent]);

  return children;
}
