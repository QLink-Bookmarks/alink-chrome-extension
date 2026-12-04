import { browser } from 'wxt/browser';
import { defineContentScript } from 'wxt/utils/define-content-script';
import { loadMateAssets, readMateSettings, type MateAssets } from '@/features/mate/assets';
import { mateEvents, mountMate } from '@/features/mate/mount-mate';
import { readMatePosition, type MatePosition } from '@/features/mate/position';
import { createAlinkShadowRoot } from '@/lib/shadow-root';

const settingKeys = [
  'settings.mate.character',
  'settings.mate.size',
  'settings.mate.visible',
] as const;
const positionKey = 'mate.position';

export default defineContentScript({
  matches: ['<all_urls>'],
  allFrames: false,
  runAt: 'document_idle',
  cssInjectionMode: 'manual',
  async main(ctx) {
    const e2e = import.meta.env.MODE === 'e2e';
    const ui = await createAlinkShadowRoot(ctx, {
      mode: e2e ? 'open' : 'closed',
      onMount(root) {
        let presses = 0;
        if (e2e) root.dataset.matePresses = '0';
        return mountMate(root, assets!, position, handleMove, () => {
          mateEvents.dispatchEvent(new Event('press'));
          if (e2e) root.dataset.matePresses = String(++presses);
        });
      },
      onRemove(mate) {
        mate?.dispose();
      },
    });
    if (ctx.isInvalid) return;

    const stored: Record<string, unknown> = {};
    let position = readMatePosition(undefined);
    let assets: MateAssets | undefined;
    let revision = 0;
    let requested: string | undefined;
    let pendingMoves = 0;
    let latestStoredPosition = position;
    let ready = false;

    async function refreshMate() {
      const [character, size, visible] = settingKeys.map((key) => stored[key]);
      const settings = readMateSettings(character, size, visible);
      const identity = settings.visible ? `${settings.character}/${settings.size}` : undefined;
      if (requested === identity) return;
      requested = identity;
      const request = ++revision;
      if (!settings.visible) {
        if (ui.mounted) ui.remove();
        assets = undefined;
        return;
      }
      if (assets?.manifest.id === settings.character && assets.manifest.frameSize === settings.size)
        return;
      try {
        const next = await loadMateAssets(settings.character, settings.size);
        if (ctx.isInvalid || request !== revision) return;
        assets = next;
        if (ui.mounted) ui.mounted.value?.setAssets(next);
        else ui.mount();
      } catch {
        if (!ctx.isInvalid && request === revision)
          console.warn('ALink Mate: could not load sprite assets.');
      }
    }

    function applyPosition(next: MatePosition) {
      position = next;
      ui.mounted?.value?.setPosition(next);
    }

    function handleMove(next: MatePosition) {
      position = next;
      pendingMoves++;
      void browser.storage.local
        .set({ [positionKey]: next })
        .catch(() => {
          if (!ctx.isInvalid) console.warn('ALink Mate: could not save the position.');
        })
        .finally(() => {
          pendingMoves--;
          if (!pendingMoves && !ctx.isInvalid && !samePosition(position, latestStoredPosition)) {
            applyPosition(latestStoredPosition);
          }
        });
    }

    const changedBeforeRead = new Set<string>();
    const handleStorageChange: Parameters<typeof browser.storage.onChanged.addListener>[0] = (
      changes,
      area,
    ) => {
      if (area === 'local' && changes[positionKey]) {
        changedBeforeRead.add(positionKey);
        latestStoredPosition = readMatePosition(changes[positionKey].newValue);
        if (!pendingMoves && !samePosition(position, latestStoredPosition)) {
          applyPosition(latestStoredPosition);
        }
      }
      if (area !== 'sync') return;
      for (const key of settingKeys) {
        if (!changes[key]) continue;
        changedBeforeRead.add(key);
        stored[key] = changes[key].newValue;
      }
      if (ready) void refreshMate();
    };
    browser.storage.onChanged.addListener(handleStorageChange);
    ctx.onInvalidated(() => browser.storage.onChanged.removeListener(handleStorageChange));

    const [settings, local] = await Promise.all([
      browser.storage.sync.get([...settingKeys]),
      browser.storage.local.get(positionKey),
    ]);
    if (ctx.isInvalid) return;
    for (const key of settingKeys) {
      if (!changedBeforeRead.has(key)) stored[key] = settings[key];
    }
    if (!changedBeforeRead.has(positionKey)) {
      position = readMatePosition(local[positionKey]);
      latestStoredPosition = position;
    }
    ready = true;
    await refreshMate();
  },
});

function samePosition(first: MatePosition, second: MatePosition) {
  return first.edge === second.edge && first.anchor === second.anchor && first.px === second.px;
}
