import { browser } from 'wxt/browser';
import { defineContentScript } from 'wxt/utils/define-content-script';
import { mountMateBubble } from '@/features/bubble/mate-bubble';
import { matePing, type MatePingResponse } from '@/features/bubble/mate-ping';
import { loadMateAssets, readMateSettings, type MateAssets } from '@/features/mate/assets';
import { mateEvents, mountMate } from '@/features/mate/mount-mate';
import {
  matePositionChanged,
  matePositionKey,
  readMatePosition,
  type MatePosition,
} from '@/features/mate/position';
import { resolveLinkTarget, trackLinkTargets } from '@/features/save/link-target';
import {
  saveArchived,
  saveEntry,
  savePageInfo,
  type SaveEntryMessage,
} from '@/features/save/messages';
import { readPageInfo } from '@/features/save/page-info';
import { searchEntry, type SearchEntryResult } from '@/features/search/messages';
import {
  urlIndexChanged,
  urlIndexLookup,
  type UrlIndexResult,
} from '@/features/url-index/messages';
import { isRecord } from '@/lib/mates/manifest';
import { createAlinkShadowRoot } from '@/lib/shadow-root';
import { isHttpUrl, normalizeUrl } from '@/lib/url/normalize-url';

const settingKeys = [
  'settings.mate.character',
  'settings.mate.size',
  'settings.mate.visible',
] as const;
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
        const bubbleLink: { current?: ReturnType<typeof mountMateBubble> } = {};
        const mate = mountMate(root, assets!, position, handleMove, {
          onPress(input) {
            mateEvents.dispatchEvent(new Event('press'));
            if (e2e) root.dataset.matePresses = String(++presses);
            bubbleLink.current?.handlePress(input);
          },
          onPlacement() {
            bubbleLink.current?.handlePlacement(assets!.manifest.id);
          },
          onUnavailable() {
            bubbleLink.current?.handleUnavailable();
          },
        });
        const bubble = mountMateBubble(root, mate, assets!.manifest.id);
        bubbleLink.current = bubble;
        return {
          ...mate,
          bubble,
          dispose() {
            bubble.dispose();
            mate.dispose();
          },
        };
      },
      onRemove(mate) {
        mate?.dispose();
      },
    });
    if (ctx.isInvalid) return;
    const linkTargets = trackLinkTargets(ctx.signal);

    const stored: Record<string, unknown> = {};
    let position = readMatePosition(undefined);
    let assets: MateAssets | undefined;
    let revision = 0;
    let requested: string | undefined;
    let pendingMoves = 0;
    let latestStoredPosition = position;
    let positionChangedDuringMove = false;
    let ready = false;
    let lookupRevision = 0;
    let entryRevision = 0;
    let pageUrl = location.href;

    async function handleSaveEntry(message: SaveEntryMessage) {
      const mate = ui.mounted?.value;
      const stage = mate?.body.parentElement;
      if (!mate || !stage || stage.hidden || stage.dataset.state === 'dragging') return;
      const revision = ++entryRevision;
      if (message.entry === 'page') {
        mate.bubble.handleEntry({ kind: 'page', input: 'keyboard' });
        return;
      }

      const input = message.entry === 'menu-link' ? 'pointer' : 'keyboard';
      const candidate =
        message.entry === 'menu-link'
          ? linkTargets.readMenuLink(message.url)
          : linkTargets.readHoveredLink();
      const url = location.href;
      const target = candidate && resolveLinkTarget(candidate, url);
      if (!target) return;
      if (target.kind === 'page') {
        mate.bubble.handleEntry({ kind: 'same-page', input });
        return;
      }

      const result: UrlIndexResult | undefined = mate.bubble.canLookupEntry()
        ? await browser.runtime
            .sendMessage({ type: urlIndexLookup, url: target.url })
            .catch(() => undefined)
        : undefined;
      if (
        ctx.isInvalid ||
        revision !== entryRevision ||
        url !== location.href ||
        mate !== ui.mounted?.value ||
        stage.hidden ||
        stage.dataset.state === 'dragging'
      )
        return;
      mate.bubble.handleEntry({
        kind: 'link',
        input,
        target,
        result: result ?? { status: 'unknown' },
      });
    }

    async function refreshLinkLook() {
      const request = ++lookupRevision;
      const mate = ui.mounted?.value;
      const url = location.href;
      if (!mate || !isHttpUrl(url)) return;
      const result: UrlIndexResult | undefined = await browser.runtime
        .sendMessage({ type: urlIndexLookup, url })
        .catch(() => undefined);
      if (
        ctx.isInvalid ||
        request !== lookupRevision ||
        url !== location.href ||
        mate !== ui.mounted?.value
      ) {
        return;
      }
      if (result?.status === 'saved') {
        mate.setLinkLook(result.primary.folderId === null ? 'no-folder' : 'folder');
      } else {
        mate.setLinkLook(result?.status ?? 'unknown');
      }
      mate.bubble.handleLinkResult(result ?? { status: 'unknown' });
    }

    function handleUrlChange() {
      const nextUrl = location.href;
      if (pageUrl === nextUrl) return;
      const sameLink = normalizeUrl(pageUrl) === normalizeUrl(nextUrl);
      if (!sameLink) {
        ui.mounted?.value?.setLinkLook('unknown');
      }
      pageUrl = nextUrl;
      ui.mounted?.value?.bubble.handlePageChange(nextUrl, sameLink);
      void refreshLinkLook();
    }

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
        else {
          ui.mount();
          void refreshLinkLook();
        }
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
        .set({ [matePositionKey]: next })
        .catch(() => {
          positionChangedDuringMove = true;
          if (!ctx.isInvalid) console.warn('ALink Mate: could not save the position.');
        })
        .finally(() => {
          pendingMoves--;
          if (pendingMoves || !positionChangedDuringMove || ctx.isInvalid) return;
          positionChangedDuringMove = false;
          if (!samePosition(position, latestStoredPosition)) {
            applyPosition(latestStoredPosition);
          }
        });
    }

    let receivedPosition = false;
    const handleMessage: Parameters<typeof browser.runtime.onMessage.addListener>[0] = (
      message: unknown,
      sender,
      sendResponse,
    ) => {
      if (sender.id !== browser.runtime.id || !isRecord(message)) return;
      if (message.type === matePing) {
        const answer: MatePingResponse =
          stored['settings.mate.visible'] === false
            ? { mounted: false, reason: 'hidden' }
            : ui.mounted
              ? { mounted: true }
              : { mounted: false, reason: 'atlas' };
        sendResponse(answer);
        return;
      }
      if (sender.tab) return;
      if (message.type === searchEntry) {
        const opened = ui.mounted?.value?.bubble.handleSearchEntry() ?? false;
        sendResponse({ opened } satisfies SearchEntryResult);
        return;
      }
      if (message.type === saveArchived && typeof message.url === 'string') {
        ui.mounted?.value?.bubble.handleArchived(message.url);
        return;
      }
      if (message.type === saveEntry) {
        if (message.entry === 'page' || message.entry === 'cursor-link') {
          void handleSaveEntry({ type: saveEntry, entry: message.entry });
        } else if (message.entry === 'menu-link' && typeof message.url === 'string') {
          void handleSaveEntry({ type: saveEntry, entry: 'menu-link', url: message.url });
        }
        return;
      }
      if (message.type === savePageInfo) {
        if (isHttpUrl(location.href) && document.contentType !== 'application/pdf') {
          sendResponse(readPageInfo());
        }
        return;
      }
      if (message.type === 'auth/changed' || message.type === urlIndexChanged) {
        if (message.type === 'auth/changed') {
          entryRevision++;
          ui.mounted?.value?.setLinkLook('unknown');
          ui.mounted?.value?.bubble.handleAuthChange(message.status === 'signed-out');
        }
        void refreshLinkLook();
        return;
      }
      if (message.type !== matePositionChanged) return;
      receivedPosition = true;
      latestStoredPosition = readMatePosition(message.position);
      if (pendingMoves) {
        positionChangedDuringMove = true;
      } else if (!samePosition(position, latestStoredPosition)) {
        applyPosition(latestStoredPosition);
      }
    };
    const changedSettings = new Set<string>();
    const handleSettingsChange: Parameters<typeof browser.storage.sync.onChanged.addListener>[0] = (
      changes,
    ) => {
      for (const key of settingKeys) {
        if (!changes[key]) continue;
        changedSettings.add(key);
        stored[key] = changes[key].newValue;
      }
      if (ready) void refreshMate();
    };
    browser.storage.sync.onChanged.addListener(handleSettingsChange);
    browser.runtime.onMessage.addListener(handleMessage);
    const navigation = (window as Window & { navigation?: EventTarget }).navigation;
    navigation?.addEventListener('currententrychange', handleUrlChange);
    ctx.onInvalidated(() => {
      navigation?.removeEventListener('currententrychange', handleUrlChange);
      browser.storage.sync.onChanged.removeListener(handleSettingsChange);
      browser.runtime.onMessage.removeListener(handleMessage);
    });

    const [settings, local] = await Promise.all([
      browser.storage.sync.get([...settingKeys]),
      browser.storage.local.get(matePositionKey),
    ]);
    if (ctx.isInvalid) return;
    for (const key of settingKeys) {
      if (!changedSettings.has(key)) stored[key] = settings[key];
    }
    if (!receivedPosition) {
      position = readMatePosition(local[matePositionKey]);
      latestStoredPosition = position;
    }
    ready = true;
    await refreshMate();
  },
});

function samePosition(first: MatePosition, second: MatePosition) {
  return first.edge === second.edge && first.anchor === second.anchor && first.px === second.px;
}
