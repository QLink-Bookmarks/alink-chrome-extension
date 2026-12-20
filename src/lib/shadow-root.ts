import { browser } from 'wxt/browser';
import type { ContentScriptContext } from 'wxt/utils/content-script-context';
import { createShadowRootUi } from 'wxt/utils/content-script-ui/shadow-root';
import { readThemeSetting, settingsKeys } from '@/features/settings/settings-keys';
import shadowCss from '@/styles/shadow.css?inline';
import { applyTheme, systemTheme } from './theme/theme';

interface ShadowRootOptions<T> {
  mode?: ShadowRootMode;
  onMount?: (root: HTMLElement) => T;
  onRemove?: (mounted: T | undefined) => void;
}

export async function createArcalinkiShadowRoot<T = void>(
  ctx: ContentScriptContext,
  { mode = 'closed', onMount, onRemove }: ShadowRootOptions<T> = {},
) {
  const preference = systemTheme();
  return createShadowRootUi(ctx, {
    name: 'arcalinki-mate',
    anchor: document.documentElement,
    position: 'inline',
    append: 'last',
    mode,
    inheritStyles: true,
    isolateEvents: ['keydown', 'keyup', 'keypress'],
    onMount(container, shadow, host) {
      host.style.setProperty('position', 'fixed', 'important');
      host.style.setProperty('width', '0', 'important');
      host.style.setProperty('height', '0', 'important');
      host.style.setProperty('z-index', '2147483647', 'important');
      host.style.setProperty('display', 'block', 'important');
      host.style.setProperty('pointer-events', 'none', 'important');

      const style = shadow.querySelector('style') ?? document.createElement('style');
      style.textContent = shadowCss;
      shadow.prepend(style);

      let theme: ReturnType<typeof readThemeSetting> = 'system';
      let active = true;
      let changed = false;
      const syncTheme = () =>
        applyTheme(
          container,
          theme === 'system' ? (preference.matches ? 'dark' : 'light') : theme,
          'gray',
        );
      const handleThemeChange: Parameters<typeof browser.storage.sync.onChanged.addListener>[0] = (
        changes,
      ) => {
        const change = changes[settingsKeys.theme];
        if (!change) return;
        changed = true;
        theme = readThemeSetting({ [settingsKeys.theme]: change.newValue });
        syncTheme();
      };
      syncTheme();
      preference.addEventListener('change', syncTheme);
      browser.storage.sync.onChanged.addListener(handleThemeChange);
      void browser.storage.sync
        .get(settingsKeys.theme)
        .catch(() => ({}))
        .then((values) => {
          if (!active || changed) return;
          theme = readThemeSetting(values);
          syncTheme();
        });

      return {
        value: onMount?.(container),
        dispose() {
          active = false;
          browser.storage.sync.onChanged.removeListener(handleThemeChange);
          preference.removeEventListener('change', syncTheme);
        },
      };
    },
    onRemove(mounted) {
      if (mounted) {
        mounted.dispose();
        onRemove?.(mounted.value);
      }
    },
  });
}
