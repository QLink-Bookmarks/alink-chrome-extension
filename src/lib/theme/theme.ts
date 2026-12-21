import type { AccentName } from './accents.generated';

export type ThemeMode = 'light' | 'dark';

export function systemTheme() {
  return window.matchMedia('(prefers-color-scheme: dark)');
}

export function applyTheme(root: HTMLElement, mode: ThemeMode, accent: AccentName) {
  root.dataset.arcalinkiRoot = '';
  root.dataset.theme = mode;
  root.dataset.accent = accent;
}
