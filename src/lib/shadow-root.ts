import type { ContentScriptContext } from 'wxt/utils/content-script-context';
import { createShadowRootUi } from 'wxt/utils/content-script-ui/shadow-root';
import shadowCss from '@/styles/shadow.css?inline';
import { applyTheme, systemTheme } from './theme/theme';

interface ShadowRootOptions<T> {
  mode?: ShadowRootMode;
  onMount?: (root: HTMLElement) => T;
  onRemove?: (mounted: T | undefined) => void;
}

export async function createAlinkShadowRoot<T = void>(
  ctx: ContentScriptContext,
  { mode = 'closed', onMount, onRemove }: ShadowRootOptions<T> = {},
) {
  const preference = systemTheme();
  return createShadowRootUi(ctx, {
    name: 'alink-mate',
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

      const syncTheme = () => applyTheme(container, preference.matches ? 'dark' : 'light', 'gray');
      syncTheme();
      preference.addEventListener('change', syncTheme);
      return { value: onMount?.(container), syncTheme };
    },
    onRemove(mounted) {
      if (mounted) {
        preference.removeEventListener('change', mounted.syncTheme);
        onRemove?.(mounted.value);
      }
    },
  });
}
