import { browser } from 'wxt/browser';
import { defineContentScript } from 'wxt/utils/define-content-script';
import { mountMateBubble } from '@/features/bubble/mate-bubble';
import {
  matePing,
  mateSummon,
  type MatePingResponse,
  type MateSummonResponse,
} from '@/features/bubble/mate-ping';
import { loadMateAssets, readMateSettings, type MateAssets } from '@/features/mate/assets';
import { mateEvents, mountMate } from '@/features/mate/mount-mate';
import {
  matePositionChanged,
  matePositionKey,
  readMatePosition,
  type MatePosition,
} from '@/features/mate/position';
import { createSummonIdle } from '@/features/mate/summon-idle';
import { resolveLinkTarget, trackLinkTargets } from '@/features/save/link-target';
import {
  saveArchived,
  saveEntry,
  savePageInfo,
  type SaveEntryMessage,
  type SaveEntryResult,
} from '@/features/save/messages';
import { readPageInfo } from '@/features/save/page-info';
import { searchEntry, type SearchEntryResult } from '@/features/search/messages';
import {
  readDisplaySettings,
  readMateEnabled,
  settingsKeys,
  siteHost,
} from '@/features/settings/settings-keys';
import {
  urlIndexChanged,
  urlIndexLookup,
  type UrlIndexResult,
} from '@/features/url-index/messages';
import { isRecord } from '@/lib/mates/manifest';
import { createArcalinkiShadowRoot } from '@/lib/shadow-root';
import { isHttpUrl, normalizeUrl } from '@/lib/url/normalize-url';

const settingKeys = [
  settingsKeys.character,
  settingsKeys.size,
  settingsKeys.visible,
  settingsKeys.display,
  settingsKeys.hiddenSites,
] as const;
const mateSurfaces = '[data-mate-body], .mate-bubble, .saved-liner, .saved-preview';
const reducedMotionQuery = '(prefers-reduced-motion: reduce)';

export default defineContentScript({
  matches: ['<all_urls>'],
  allFrames: false,
  runAt: 'document_idle',
  cssInjectionMode: 'manual',
  async main(ctx) {
    const e2e = import.meta.env.MODE === 'e2e';
    const mateUiOptions = {
      mode: e2e ? ('open' as const) : ('closed' as const),
      onMount(root: HTMLElement) {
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
            bubbleLink.current?.handlePlacement();
          },
          onUnavailable() {
            bubbleLink.current?.handleUnavailable();
          },
        });
        const bubble = mountMateBubble(root, mate);
        bubbleLink.current = bubble;
        const activity = new AbortController();
        function handleActivity(event: Event) {
          if (!(event.target instanceof Element) || !event.target.closest(mateSurfaces)) return;
          idle.touch();
          syncIdleHold();
        }
        const observer = new MutationObserver(syncIdleHold);
        observer.observe(root, {
          subtree: true,
          childList: true,
          attributes: true,
          attributeFilter: ['data-state', 'hidden'],
        });
        for (const type of ['pointerover', 'pointerout', 'pointerdown', 'keydown', 'focusin']) {
          root.addEventListener(type, handleActivity, { passive: true, signal: activity.signal });
        }
        return {
          ...mate,
          bubble,
          dispose() {
            activity.abort();
            observer.disconnect();
            idle.dispose();
            bubble.dispose();
            mate.dispose();
          },
        };
      },
      onRemove(mate: { dispose(): void } | undefined) {
        mate?.dispose();
      },
    };
    const createMateUi = () => createArcalinkiShadowRoot(ctx, mateUiOptions);
    const stored: Record<string, unknown> = {};
    let uiPromise: ReturnType<typeof createMateUi> | undefined;
    let ui: Awaited<ReturnType<typeof createMateUi>> | undefined;
    let activation: AbortController | undefined;
    let initialized: Promise<void> | undefined;
    let linkTargets: ReturnType<typeof trackLinkTargets> | undefined;
    let host: string | undefined;
    let displaySettings = readDisplaySettings(stored);
    let summoned = false;
    let entrance: Animation | undefined;
    let exit: Animation | undefined;
    let initialLinkLook: Promise<void> | undefined;
    const idle = createSummonIdle(() => {
      summoned = false;
      hideMate(160);
    });
    let position = readMatePosition(undefined);
    let assets: MateAssets | undefined;
    let loading: { identity: string; task: Promise<void> } | undefined;
    let pendingMoves = 0;
    let latestStoredPosition = position;
    let positionChangedDuringMove = false;
    let ready = false;
    let lookupRevision = 0;
    let entryRevision = 0;
    let authRevision = 0;
    let pageUrl = '';

    async function handleSaveEntry(message: SaveEntryMessage): Promise<SaveEntryResult> {
      const url = location.href;
      const candidate =
        message.entry === 'menu-link'
          ? linkTargets?.readMenuLink(message.url)
          : message.entry === 'cursor-link'
            ? linkTargets?.readHoveredLink()
            : undefined;
      const target = candidate && resolveLinkTarget(candidate, url);
      if (!(await summonMate())) return { handled: false };
      void openSaveEntry(message, target, url);
      return { handled: true };
    }

    async function openSaveEntry(
      message: SaveEntryMessage,
      target: ReturnType<typeof resolveLinkTarget> | undefined,
      url: string,
    ) {
      const mate = ui?.mounted?.value;
      const stage = mate?.body.parentElement;
      if (!mate || !stage || stage.hidden || stage.dataset.state === 'dragging' || exit) return;
      const revision = ++entryRevision;
      if (message.entry !== 'page' && !target) return;
      if (displaySettings.display === 'summoned') await waitForEntry(mate);
      else await mate.bubble.whenEntryConnected();
      if (
        ctx.isInvalid ||
        revision !== entryRevision ||
        url !== location.href ||
        mate !== ui?.mounted?.value ||
        exit ||
        stage.hidden ||
        stage.getAttribute('data-state') === 'dragging'
      )
        return;
      if (message.entry === 'page') {
        mate.bubble.handleEntry({ kind: 'page', input: 'keyboard' });
        return;
      }

      const input = message.entry === 'menu-link' ? 'pointer' : 'keyboard';
      if (!target) return;
      if (target.kind === 'page') {
        mate.bubble.handleEntry({ kind: 'same-page', input });
        return;
      }

      const session = authRevision;
      const result: UrlIndexResult | undefined = mate.bubble.canLookupEntry()
        ? await browser.runtime
            .sendMessage({ type: urlIndexLookup, url: target.url })
            .catch(() => undefined)
        : undefined;
      if (
        ctx.isInvalid ||
        revision !== entryRevision ||
        session !== authRevision ||
        url !== location.href ||
        mate !== ui?.mounted?.value ||
        exit ||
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

    async function waitForEntry(mate: { bubble: ReturnType<typeof mountMateBubble> }) {
      await Promise.all([
        entrance?.finished.catch(() => undefined),
        initialLinkLook,
        mate.bubble.whenEntryReady(),
      ]);
    }

    async function refreshLinkLook() {
      const request = ++lookupRevision;
      const mate = ui?.mounted?.value;
      if (!mate) return;
      const url = location.href;
      if (!isHttpUrl(url)) return;
      const result: UrlIndexResult | undefined = await browser.runtime
        .sendMessage({ type: urlIndexLookup, url })
        .catch(() => undefined);
      if (
        ctx.isInvalid ||
        request !== lookupRevision ||
        url !== location.href ||
        mate !== ui?.mounted?.value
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
        ui?.mounted?.value?.setLinkLook('unknown');
      }
      pageUrl = nextUrl;
      ui?.mounted?.value?.bubble.handlePageChange(nextUrl, sameLink);
      void refreshLinkLook();
    }

    function isSiteHidden() {
      return host !== undefined && displaySettings.hiddenSites.includes(host);
    }

    function isBusy() {
      const stage = ui?.mounted?.value?.body.parentElement;
      const state = stage?.dataset.state;
      return (
        state === 'saving' ||
        state === 'dragging' ||
        !!ui?.uiContainer.querySelector('.mate-bubble')
      );
    }

    function syncIdleHold() {
      if (!ui || !summoned || displaySettings.display !== 'summoned' || exit) return;
      const hovered = Array.from(ui.uiContainer.querySelectorAll(mateSurfaces)).some((surface) =>
        surface.matches(':hover'),
      );
      if (hovered || isBusy()) idle.hold();
      else idle.release();
    }

    function removeMate() {
      entrance?.cancel();
      entrance = undefined;
      exit?.cancel();
      exit = undefined;
      if (ui?.mounted) ui.remove();
      if (ui) ui.uiContainer.inert = false;
    }

    function hideMate(duration: 160 | 240) {
      if (!ui) return;
      const mate = ui.mounted?.value;
      const stage = mate?.body.parentElement;
      idle.dispose();
      if (!mate || !stage) return;
      if (matchMedia(reducedMotionQuery).matches || stage.hidden || document.hidden) {
        removeMate();
        return;
      }
      entrance?.cancel();
      exit?.cancel();
      ui.uiContainer.inert = true;
      mate.bubble.handleUnavailable();
      if (duration === 240) mate.sleepNow();
      const animation = stage.animate([{ opacity: 1 }, { opacity: 0 }], {
        duration,
        fill: 'forwards',
      });
      exit = animation;
      void animation.finished.then(
        () => {
          if (exit === animation) removeMate();
        },
        () => undefined,
      );
    }

    function refreshMate() {
      if (!ui) return;
      const settings = readMateSettings(
        stored[settingsKeys.character],
        stored[settingsKeys.size],
        stored[settingsKeys.visible],
      );
      if (
        isSiteHidden() ||
        !settings.visible ||
        (displaySettings.display === 'summoned' && !summoned)
      ) {
        loading = undefined;
        return;
      }
      if (exit) removeMate();
      const identity = `${settings.character}/${settings.size}`;
      if (
        assets?.manifest.id === settings.character &&
        assets.manifest.frameSize === settings.size
      ) {
        loading = undefined;
        if (!ui.mounted) mount();
        return;
      }
      if (loading?.identity === identity) return;
      const task = loadMateAssets(settings.character, settings.size)
        .then((next) => {
          if (ctx.isInvalid || loading?.task !== task) return;
          assets = next;
          if (ui?.mounted) ui.mounted.value?.setAssets(next);
          else mount();
        })
        .catch(() => {
          if (!ctx.isInvalid && loading?.task === task) {
            console.warn('ArcaLinki Mate: could not load sprite assets.');
          }
        })
        .finally(() => {
          if (loading?.task === task) loading = undefined;
        });
      loading = { identity, task };
    }

    function mount() {
      if (!ui) return;
      ui.mount();
      initialLinkLook = refreshLinkLook();
      if (displaySettings.display !== 'summoned') return;
      const stage = ui.mounted?.value?.body.parentElement;
      if (stage && !stage.hidden && !matchMedia(reducedMotionQuery).matches) {
        entrance = stage.animate([{ opacity: 0 }, { opacity: 1 }], 120);
      }
      idle.start();
      syncIdleHold();
    }

    function applyDisplaySettings() {
      const previous = displaySettings;
      displaySettings = readDisplaySettings(stored);
      if (stored[settingsKeys.visible] === false) {
        summoned = false;
        assets = undefined;
        removeMate();
      } else if (isSiteHidden()) {
        summoned = false;
        if (host && !previous.hiddenSites.includes(host)) hideMate(240);
      } else if (displaySettings.display === 'always') {
        summoned = false;
        idle.dispose();
      } else if (previous.display === 'always') {
        summoned = !!ui?.mounted && !exit && isBusy();
        if (summoned) {
          idle.start();
          syncIdleHold();
        } else if (!exit) {
          removeMate();
        }
      }
      refreshMate();
    }

    async function summonMate() {
      const signal = activation?.signal;
      await initialized;
      if (
        !signal ||
        signal.aborted ||
        !ui ||
        isSiteHidden() ||
        stored[settingsKeys.visible] === false
      )
        return false;
      if (ui.mounted && !exit) {
        idle.touch();
        return true;
      }
      if (displaySettings.display === 'summoned') summoned = true;
      refreshMate();
      while (!signal.aborted && !ui.mounted && loading) await loading.task;
      const shown = !signal.aborted && !!ui.mounted && !exit && !isSiteHidden();
      if (!signal.aborted && !shown) summoned = false;
      return shown;
    }

    function applyPosition(next: MatePosition) {
      position = next;
      ui?.mounted?.value?.setPosition(next);
    }

    function handleMove(next: MatePosition) {
      position = next;
      pendingMoves++;
      void browser.storage.local
        .set({ [matePositionKey]: next })
        .catch(() => {
          positionChangedDuringMove = true;
          if (!ctx.isInvalid) console.warn('ArcaLinki Mate: could not save the position.');
        })
        .finally(() => {
          pendingMoves--;
          if (pendingMoves || !positionChangedDuringMove || !ready) return;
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
      if (message.type === savePageInfo) {
        if (!sender.tab && isHttpUrl(location.href) && document.contentType !== 'application/pdf') {
          sendResponse(readPageInfo());
        }
        return;
      }
      if (!activation) return;
      if (message.type === matePing) {
        const answer: MatePingResponse =
          stored[settingsKeys.visible] === false
            ? { mounted: false, reason: 'hidden' }
            : host !== undefined && isSiteHidden()
              ? { mounted: false, reason: 'site-hidden', host }
              : ui?.mounted && !exit
                ? { mounted: true }
                : {
                    mounted: false,
                    reason:
                      displaySettings.display === 'summoned' && !summoned ? 'summoned' : 'atlas',
                  };
        sendResponse(answer);
        return;
      }
      if (sender.tab) return;
      if (message.type === mateSummon) {
        void summonMate().then((shown) => sendResponse({ shown } satisfies MateSummonResponse));
        return true;
      }
      if (message.type === searchEntry) {
        void (async () => {
          const shown = await summonMate();
          const mate = shown ? ui?.mounted?.value : undefined;
          if (mate) {
            await (displaySettings.display === 'summoned'
              ? waitForEntry(mate)
              : mate.bubble.whenEntryReady());
          }
          const opened =
            !exit && mate === ui?.mounted?.value && (mate?.bubble.handleSearchEntry() ?? false);
          sendResponse({ opened } satisfies SearchEntryResult);
        })();
        return true;
      }
      if (message.type === saveArchived && typeof message.url === 'string') {
        ui?.mounted?.value?.bubble.handleArchived(message.url);
        return;
      }
      if (message.type === saveEntry) {
        let entry: SaveEntryMessage;
        if (message.entry === 'page' || message.entry === 'cursor-link') {
          entry = { type: saveEntry, entry: message.entry };
        } else if (message.entry === 'menu-link' && typeof message.url === 'string') {
          entry = { type: saveEntry, entry: 'menu-link', url: message.url };
        } else {
          return;
        }
        void handleSaveEntry(entry).then(sendResponse);
        return true;
      }
      if (message.type === 'auth/changed' || message.type === urlIndexChanged) {
        if (message.type === 'auth/changed') {
          authRevision++;
          ui?.mounted?.value?.setLinkLook('unknown');
          ui?.mounted?.value?.bubble.handleAuthChange(message.status === 'signed-out');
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
    let receivedEnabled = false;
    const handleSettingsChange: Parameters<typeof browser.storage.sync.onChanged.addListener>[0] = (
      changes,
    ) => {
      const enabled = changes[settingsKeys.enabled];
      if (enabled) {
        receivedEnabled = true;
        setMateEnabled(readMateEnabled({ [settingsKeys.enabled]: enabled.newValue }));
      }
      if (!activation) return;
      let changed = false;
      for (const key of settingKeys) {
        if (!changes[key]) continue;
        changed = true;
        changedSettings.add(key);
        stored[key] = changes[key].newValue;
      }
      if (ready && changed) applyDisplaySettings();
    };
    browser.storage.sync.onChanged.addListener(handleSettingsChange);
    browser.runtime.onMessage.addListener(handleMessage);
    ctx.onInvalidated(() => {
      browser.storage.sync.onChanged.removeListener(handleSettingsChange);
      browser.runtime.onMessage.removeListener(handleMessage);
      setMateEnabled(false);
    });

    function setMateEnabled(enabled: boolean) {
      if (enabled === !!activation) return;
      if (enabled) {
        const controller = new AbortController();
        activation = controller;
        changedSettings.clear();
        receivedPosition = false;
        initialized = startMate(controller.signal).catch(() => {
          if (!controller.signal.aborted) setMateEnabled(false);
        });
        return;
      }
      activation?.abort();
      activation = undefined;
      linkTargets = undefined;
      initialLinkLook = undefined;
      loading = undefined;
      summoned = false;
      ready = false;
      idle.dispose();
      removeMate();
    }

    async function startMate(signal: AbortSignal) {
      const [mateUi, settings, local] = await Promise.all([
        (uiPromise ??= createMateUi()),
        browser.storage.sync.get([...settingKeys]),
        browser.storage.local.get(matePositionKey),
      ]);
      if (signal.aborted) return;
      ui = mateUi;
      pageUrl = location.href;
      host = siteHost(pageUrl);
      linkTargets = trackLinkTargets(signal);
      const navigation = (window as Window & { navigation?: EventTarget }).navigation;
      navigation?.addEventListener('currententrychange', handleUrlChange, { signal });
      for (const key of settingKeys) {
        if (!changedSettings.has(key)) stored[key] = settings[key];
      }
      if (!receivedPosition) {
        position = readMatePosition(local[matePositionKey]);
        latestStoredPosition = position;
      }
      ready = true;
      applyDisplaySettings();
    }

    const enabled = await browser.storage.sync.get(settingsKeys.enabled);
    if (!ctx.isInvalid && !receivedEnabled) setMateEnabled(readMateEnabled(enabled));
    await initialized;
  },
});

function samePosition(first: MatePosition, second: MatePosition) {
  return first.edge === second.edge && first.anchor === second.anchor && first.px === second.px;
}
