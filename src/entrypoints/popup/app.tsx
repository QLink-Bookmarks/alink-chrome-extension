import { X } from 'lucide-react';
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { browser, type Browser } from 'wxt/browser';
import { subscribeToAuthView } from '@/features/auth/client/auth-client';
import { useAuthState } from '@/features/auth/client/use-auth-state';
import { AuthPanel } from '@/features/bubble/auth-panel';
import { matePing, mateSummon, type MatePingResponse } from '@/features/bubble/mate-ping';
import { OptionRail } from '@/features/bubble/option-rail';
import type { ManageDrafts } from '@/features/manage/manage-drafts';
import { ManagePanel, type ManagePanelHandle } from '@/features/manage/manage-panel';
import { loadMateAssets, readMateSettings, type MateAssets } from '@/features/mate/assets';
import { MatePortrait } from '@/features/mate/mate-portrait';
import { CannotSavePanel } from '@/features/save/cannot-save-panel';
import { requestPageInfo } from '@/features/save/client/save-client';
import {
  saveArchived,
  type SaveArchivedMessage,
  type SaveLinkRequest,
  type SavePageInfoResult,
} from '@/features/save/messages';
import { createSaveDraft, SaveForm, type SaveDraft } from '@/features/save/save-form';
import { SavedLiner, type SavedLinerFolder } from '@/features/save/saved-liner';
import { useSaveLinkMutation } from '@/features/save/use-save-link-mutation';
import { useSaveOptionsQuery } from '@/features/save/use-save-options-query';
import { searchPopupEntryKey, type SearchLink } from '@/features/search/messages';
import { SearchPanel } from '@/features/search/search-panel';
import { removeHiddenSite } from '@/features/settings/hidden-sites';
import {
  readAccentSetting,
  readDisplaySettings,
  readMateEnabled,
  settingsKeys,
  siteHost,
} from '@/features/settings/settings-keys';
import { useSyncSetting } from '@/features/settings/use-sync-setting';
import {
  urlIndexChanged,
  urlIndexLookup,
  type UrlIndexResult,
} from '@/features/url-index/messages';
import { isHttpUrl } from '@/lib/url/normalize-url';
import { linkDetailUrl } from '@/lib/web-origin';
import { QueryProvider } from '@/providers/query-provider';
import { ThemeProvider } from '@/providers/theme-provider';
import '@/features/bubble/option-rail.css';
import '@/features/manage/manage-actions.css';
import '@/features/manage/manage-panel.css';
import '@/features/save/save-form.css';
import '@/features/save/saved-liner.css';
import '@/features/search/search-panel.css';

const {
  character: characterKey,
  display: displayKey,
  enabled: enabledKey,
  hiddenSites: hiddenSitesKey,
} = settingsKeys;
const notices = {
  unavailable: '이 페이지에는 메이트를 띄울 수 없어요',
  hidden: '메이트가 숨겨져 있어요',
};
const ariaShortcutKeys: Readonly<Record<string, string>> = {
  '⌃': 'Control',
  '⌥': 'Alt',
  '⇧': 'Shift',
  '⌘': 'Meta',
  Ctrl: 'Control',
  Search: 'Meta',
  '←': 'ArrowLeft',
  '→': 'ArrowRight',
  '↑': 'ArrowUp',
  '↓': 'ArrowDown',
  Left: 'ArrowLeft',
  Right: 'ArrowRight',
  Up: 'ArrowUp',
  Down: 'ArrowDown',
  '⇞': 'PageUp',
  '⇟': 'PageDown',
  'Page Up': 'PageUp',
  'Page Down': 'PageDown',
  '↖': 'Home',
  '↗': 'Home',
  '↘': 'End',
  '↙': 'End',
  Comma: ',',
  Period: '.',
  MediaNextTrack: 'MediaTrackNext',
  MediaPrevTrack: 'MediaTrackPrevious',
};
const ariaShortcutKey =
  /^(?:[A-Za-z0-9,.]|Home|End|PageUp|PageDown|Space|Insert|Delete|Arrow(?:Left|Right|Up|Down)|Media(?:TrackNext|PlayPause|TrackPrevious|Stop))$/;
type Notice = keyof typeof notices;

export function toAriaKeyShortcut(shortcut: string | undefined): string | undefined {
  if (!shortcut) return;

  const modifiers = shortcut
    .replace(/[⌃⌥⇧⌘]/g, '$&+')
    .split('+')
    .map((key) => ariaShortcutKeys[key] ?? key);
  const key = modifiers.pop();
  if (
    !key ||
    !ariaShortcutKey.test(key) ||
    modifiers.some((modifier) => !/^(?:Control|Alt|Shift|Meta)$/.test(modifier)) ||
    new Set(modifiers).size !== modifiers.length
  ) {
    return;
  }

  return [...modifiers, key].join('+');
}

async function checkMate(
  tab: Browser.tabs.Tab | undefined,
): Promise<{ notice?: Notice; hiddenHost?: string } | undefined> {
  if (tab?.id === undefined) return;
  let timer: number | undefined;
  try {
    const timeout = new Promise<undefined>((resolve) => {
      timer = window.setTimeout(resolve, 1000);
    });
    const answer = await Promise.race<MatePingResponse | undefined>([
      browser.tabs.sendMessage(tab.id, { type: matePing }, { frameId: 0 }),
      timeout,
    ]);
    if (answer?.mounted === false) {
      if (answer.reason === 'site-hidden') return { hiddenHost: answer.host };
      if (answer.reason === 'hidden' && tab.status !== 'loading') return { notice: 'hidden' };
    }
  } catch {
    if (tab.status === 'complete') return { notice: 'unavailable' };
  } finally {
    window.clearTimeout(timer);
  }
}

async function lookupPage(url: string): Promise<UrlIndexResult> {
  const result: UrlIndexResult | undefined = await browser.runtime
    .sendMessage({ type: urlIndexLookup, url, waitForSave: true })
    .catch(() => undefined);
  return result ?? { status: 'unknown' };
}

interface SavePanelProps {
  tab: Browser.tabs.Tab | null;
  authRevision: number;
  legacyHidden: boolean;
  hiddenSiteNotice: ReactNode;
  portrait: ReactNode;
  popup: RefObject<HTMLElement | null>;
  startSearch: boolean;
  searchShortcut?: string;
  onSearchEntry: () => void;
  onSettings: () => void;
  onSignedOut: () => void;
}

function SavePanel({
  tab,
  authRevision,
  legacyHidden,
  hiddenSiteNotice,
  portrait,
  popup,
  startSearch,
  searchShortcut,
  onSearchEntry,
  onSettings,
  onSignedOut,
}: SavePanelProps) {
  const tabId = tab?.id;
  const [page, setPage] = useState<SavePageInfoResult | null>();
  const [lookup, setLookup] = useState<UrlIndexResult>();
  const [draft, setDraft] = useState<SaveDraft>();
  const [pending, setPending] = useState<SaveLinkRequest['kind']>();
  const [failed, setFailed] = useState(false);
  const [savedFolder, setSavedFolder] = useState<SavedLinerFolder>();
  const [manageUrl, setManageUrl] = useState<string>();
  const [manageDrafts, setManageDrafts] = useState<ManageDrafts>(() => ({
    revision: 0,
    authRevision,
    links: {},
  }));
  const [announcement, setAnnouncement] = useState('');
  const [searchOpen, setSearchOpen] = useState(startSearch);
  const [openCount, setOpenCount] = useState(startSearch ? 1 : 0);
  const currentLookup = useRef<UrlIndexResult>(undefined);
  const submitting = useRef(false);
  const mounted = useRef(true);
  const savedLine = useRef<HTMLDivElement>(null);
  const formScroll = useRef<HTMLDivElement>(null);
  const manage = useRef<ManagePanelHandle>(null);
  const rail = useRef<HTMLDivElement>(null);
  const restoreSearchFocus = useRef(false);
  const openingSearchLink = useRef(false);
  const screen = savedFolder
    ? 'success'
    : manageUrl && !pending
      ? 'manage'
      : page === null
        ? 'unavailable'
        : page && lookup && draft
          ? 'form'
          : 'loading';
  const showingSearch = searchOpen && screen !== 'loading';
  const options = useSaveOptionsQuery(screen === 'form', authRevision);
  const { mutateAsync } = useSaveLinkMutation();

  useEffect(() => {
    if (startSearch) onSearchEntry();
  }, [onSearchEntry, startSearch]);

  useEffect(() => {
    let active = true;
    let revision = 0;
    let url: string | undefined;

    async function refreshLookup(pageUrl: string) {
      const request = ++revision;
      const result = await lookupPage(pageUrl);
      if (active && request === revision) {
        currentLookup.current = result;
        setLookup(result);
        if (result.status === 'saved') setManageUrl(pageUrl);
      }
    }

    const handleMessage: Parameters<typeof browser.runtime.onMessage.addListener>[0] = (
      message,
      sender,
    ) => {
      if (
        sender.id === browser.runtime.id &&
        !sender.tab &&
        message?.type === urlIndexChanged &&
        url
      ) {
        void refreshLookup(url);
      }
    };
    browser.runtime.onMessage.addListener(handleMessage);
    const info = tabId === undefined ? Promise.resolve(undefined) : requestPageInfo(tabId);
    void info.then((result) => {
      if (!active) return;
      setPage(result ?? null);
      if (!result) return;
      url = result.url;
      setDraft(createSaveDraft(result.title));
      void refreshLookup(url);
    });

    return () => {
      active = false;
      browser.runtime.onMessage.removeListener(handleMessage);
    };
  }, [tabId]);

  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useLayoutEffect(() => {
    if (showingSearch) return;
    if (restoreSearchFocus.current) {
      restoreSearchFocus.current = false;
      const opener = rail.current?.querySelector<HTMLElement>('[data-search-opener]');
      if (opener) {
        opener.focus({ preventScroll: true });
        return;
      }
    }
    if (screen === 'form') {
      const focusOptions = { preventScroll: true, focusVisible: false };
      formScroll.current?.querySelector<HTMLElement>('[data-save-title]')?.focus(focusOptions);
    } else if (screen === 'success') {
      savedLine.current?.focus({ preventScroll: true });
    } else if (screen === 'unavailable') {
      popup.current?.focus({ preventScroll: true });
    }
  }, [popup, screen, showingSearch]);

  async function handleSave(request: SaveLinkRequest) {
    if (submitting.current) return;
    submitting.current = true;
    setPending(request.kind);
    setFailed(false);

    try {
      const initial = currentLookup.current;
      const result = initial?.status === 'unknown' ? await lookupPage(request.url) : initial;
      if (!mounted.current) return;
      const previous = currentLookup.current;
      const existing = previous?.status === 'saved' ? previous : result;
      if (existing?.status === 'saved') {
        currentLookup.current = existing;
        setLookup(existing);
        setManageUrl(request.url);
        return;
      }

      const reply = await mutateAsync(request);
      if (!mounted.current) return;
      if (reply?.status === 'saved') {
        if (tabId !== undefined) {
          const message: SaveArchivedMessage = { type: saveArchived, url: request.url };
          void browser.tabs.sendMessage(tabId, message, { frameId: 0 }).catch(() => undefined);
        }
        const selected = options.data?.folders.find(({ id }) => id === reply.folderId);
        setDraft(undefined);
        setSearchOpen(false);
        setSavedFolder({
          linkId: reply.linkId,
          folderId: reply.folderId,
          name: selected?.name ?? null,
          emoji: selected?.emoji ?? null,
          isShared: false,
        });
      } else if (reply?.status === 'signed-out') {
        onSignedOut();
      } else {
        setFailed(true);
      }
    } catch {
      if (mounted.current) setFailed(true);
    } finally {
      submitting.current = false;
      if (mounted.current) setPending(undefined);
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      if (showingSearch) {
        event.preventDefault();
        handleSearchBack();
        return;
      } else if (manage.current?.handleEscape()) {
        event.preventDefault();
      }
    }
    if (event.key !== 'Tab') return;
    const targets = [
      ...event.currentTarget.querySelectorAll<HTMLElement>(
        ':is(button, input, textarea):not(:disabled, [hidden] *)',
      ),
    ];
    const target = event.target as HTMLElement;
    const listTrigger = target.matches('[role="listbox"]')
      ? document.getElementById(target.getAttribute('aria-labelledby') ?? '')
      : null;
    const index = targets.indexOf(listTrigger ?? target);
    const next = event.shiftKey ? index - 1 : index + 1;
    if (!listTrigger && next >= 0 && next < targets.length) return;
    event.preventDefault();
    (targets[next] ?? (event.shiftKey ? targets.at(-1) : targets[0]))?.focus();
  }

  function handleOpenLink(linkId: number) {
    const url = linkDetailUrl(linkId);
    if (!url || !tab) return;
    void browser.tabs
      .create({ url, windowId: tab.windowId, index: tab.index + 1, openerTabId: tab.id })
      .catch(() => undefined);
  }

  function handleToggleSearch() {
    if (searchOpen) {
      handleSearchBack();
      return;
    }
    setOpenCount((count) => count + 1);
    setSearchOpen(true);
  }

  function handleSearchBack() {
    restoreSearchFocus.current = true;
    setSearchOpen(false);
  }

  async function handleOpenSearchLink({ url }: SearchLink) {
    if (!tab || !isHttpUrl(url) || openingSearchLink.current) return;
    openingSearchLink.current = true;
    try {
      await browser.tabs.create({
        url,
        windowId: tab.windowId,
        index: tab.index + 1,
        openerTabId: tab.id,
      });
      window.close();
    } catch {
      openingSearchLink.current = false;
    }
  }

  function handleSearchSignedOut() {
    setSearchOpen(false);
    onSignedOut();
  }

  return (
    <div className="popup-layout" onKeyDown={handleKeyDown}>
      <div className="popup-panel" hidden={showingSearch} inert={showingSearch}>
        {hiddenSiteNotice}
        {page === null && <CannotSavePanel portrait={portrait} />}
        {screen === 'success' && savedFolder && (
          <div className="popup-saved">
            {portrait}
            <SavedLiner ref={savedLine} surface="popup" folder={savedFolder} tabIndex={-1} />
          </div>
        )}
        {screen === 'manage' && manageUrl && (
          <div className="popup-manage-scroll">
            <ManagePanel
              ref={manage}
              surface="popup"
              url={manageUrl}
              authRevision={authRevision}
              openCount={0}
              drafts={manageDrafts}
              onDraftsChange={setManageDrafts}
              onActivity={() => undefined}
              onAnnounce={setAnnouncement}
              onOpenLink={handleOpenLink}
              onClose={() => window.close()}
              onSignedOut={onSignedOut}
              portrait={portrait}
            />
            <span className="sr-only" role="status" aria-atomic="true">
              {announcement}
            </span>
          </div>
        )}
        {screen === 'form' && page && draft && lookup && (
          <>
            {legacyHidden && !hiddenSiteNotice && (
              <div className="popup-notice">{notices.hidden}</div>
            )}
            <div ref={formScroll} className="popup-save-scroll">
              <SaveForm
                page={page}
                draft={draft}
                options={options}
                unknown={lookup.status === 'unknown'}
                saving={pending}
                failed={failed}
                portrait={portrait}
                onDraftChange={(next) => {
                  setDraft(next);
                  setFailed(false);
                }}
                onSignedOut={onSignedOut}
                onSubmit={(request) => void handleSave(request)}
              />
            </div>
          </>
        )}
      </div>
      {showingSearch && (
        <div className="popup-panel popup-search">
          <SearchPanel
            key={openCount}
            surface="popup"
            authRevision={authRevision}
            openCount={openCount}
            onBack={handleSearchBack}
            onOpen={(link) => void handleOpenSearchLink(link)}
            onSignedOut={handleSearchSignedOut}
          />
        </div>
      )}
      <OptionRail
        ref={rail}
        variant="popup"
        searchPressed={showingSearch}
        searchShortcut={searchShortcut}
        onSearch={handleToggleSearch}
        onSettings={onSettings}
      />
    </div>
  );
}

function Popup() {
  const { status, checkFailed, recheck } = useAuthState();
  const [mateStatus, setMateStatus] = useState<Awaited<ReturnType<typeof checkMate>>>();
  const [tab, setTab] = useState<Browser.tabs.Tab | null>();
  const [authRevision, setAuthRevision] = useState(0);
  const [startSearch, setStartSearch] = useState<boolean>();
  const [searchShortcut, setSearchShortcut] = useState<string>();
  const popup = useRef<HTMLElement>(null);
  const openingSettings = useRef(false);
  const showingSite = useRef(false);
  const [accent] = useSyncSetting(settingsKeys.accent, readAccentSetting);
  const [character, setCharacter] = useState(
    () => readMateSettings(undefined, undefined, undefined).character,
  );
  const [assets, setAssets] = useState<MateAssets>();
  const [hiddenSites, setHiddenSites] = useState<string[]>([]);
  const [mateEnabled, setMateEnabled] = useState(true);
  const notice = mateStatus?.notice;
  const host = (tab?.url ? siteHost(tab.url) : undefined) ?? mateStatus?.hiddenHost;
  const siteHidden = mateEnabled && !!host && hiddenSites.includes(host);

  if (status === 'signed-out' && startSearch) setStartSearch(false);

  useEffect(() => {
    let active = true;
    void browser.storage.session
      .get(searchPopupEntryKey)
      .then(async (values) => {
        const timestamp = values[searchPopupEntryKey];
        if (timestamp !== undefined) await browser.storage.session.remove(searchPopupEntryKey);
        const now = Date.now();
        if (active) {
          setStartSearch(
            typeof timestamp === 'number' && timestamp <= now && now - timestamp <= 10_000,
          );
        }
      })
      .catch(() => {
        if (active) setStartSearch(false);
      });
    void browser.commands
      .getAll()
      .then((commands) => {
        const shortcut = commands.find(({ name }) => name === 'search-links')?.shortcut;
        if (active) setSearchShortcut(toAriaKeyShortcut(shortcut));
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    const changed = new Set<string>();
    let display: ReturnType<typeof readDisplaySettings>['display'] = 'always';
    let enabled = true;
    let currentTab: Browser.tabs.Tab | undefined;
    let mateRevision = 0;

    async function updateMateStatus(summon: boolean) {
      const revision = ++mateRevision;
      if (!enabled) {
        setMateStatus(undefined);
        return;
      }
      if (summon && currentTab?.id !== undefined && display === 'summoned') {
        void browser.tabs
          .sendMessage(currentTab.id, { type: mateSummon }, { frameId: 0 })
          .catch(() => undefined);
      }
      const next = await checkMate(currentTab);
      if (active && revision === mateRevision) setMateStatus(next);
    }

    const handleChange: Parameters<typeof browser.storage.sync.onChanged.addListener>[0] = (
      changes,
    ) => {
      if (changes[characterKey]) {
        changed.add(characterKey);
        setCharacter(
          readMateSettings(changes[characterKey].newValue, undefined, undefined).character,
        );
      }
      if (changes[hiddenSitesKey]) {
        changed.add(hiddenSitesKey);
        setHiddenSites(
          readDisplaySettings({ [hiddenSitesKey]: changes[hiddenSitesKey].newValue }).hiddenSites,
        );
      }
      if (changes[displayKey]) {
        changed.add(displayKey);
        display = readDisplaySettings({ [displayKey]: changes[displayKey].newValue }).display;
      }
      if (changes[enabledKey]) {
        changed.add(enabledKey);
        enabled = readMateEnabled({ [enabledKey]: changes[enabledKey].newValue });
        setMateEnabled(enabled);
        if (currentTab) void updateMateStatus(false);
      }
    };
    browser.storage.sync.onChanged.addListener(handleChange);
    const settings = browser.storage.sync
      .get([characterKey, hiddenSitesKey, displayKey, enabledKey])
      .then((value) => {
        if (!active) return;
        if (!changed.has(characterKey)) {
          setCharacter(readMateSettings(value[characterKey], undefined, undefined).character);
        }
        const next = readDisplaySettings(value);
        if (!changed.has(hiddenSitesKey)) setHiddenSites(next.hiddenSites);
        if (!changed.has(displayKey)) display = next.display;
        if (!changed.has(enabledKey)) {
          enabled = readMateEnabled(value);
          setMateEnabled(enabled);
        }
      })
      .catch(() => undefined);
    const unsubscribe = subscribeToAuthView(({ status }) => {
      if (status === 'signed-in') setAuthRevision((revision) => revision + 1);
    });
    void Promise.all([browser.tabs.query({ active: true, currentWindow: true }), settings])
      .then(([[tab]]) => {
        if (!active) return;
        currentTab = tab;
        setTab(tab ?? null);
        return updateMateStatus(true);
      })
      .catch(() => {
        if (active) setTab(null);
      });
    void recheck().catch(() => undefined);
    return () => {
      active = false;
      unsubscribe();
      browser.storage.sync.onChanged.removeListener(handleChange);
    };
  }, [recheck]);

  useEffect(() => {
    let active = true;
    void loadMateAssets(character, 32)
      .then((next) => {
        if (active) setAssets(next);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [character]);

  async function handleOpenSettings() {
    if (openingSettings.current) return;
    openingSettings.current = true;
    try {
      await browser.runtime.sendMessage({ type: 'settings/open' });
      window.close();
    } catch {
      openingSettings.current = false;
    }
  }

  async function handleShowSite() {
    if (!host || !siteHidden || showingSite.current) return;
    showingSite.current = true;
    if (await removeHiddenSite(host)) {
      const target =
        popup.current?.querySelector<HTMLElement>(
          '[data-save-title]:not(:disabled), .popup-saved .saved-liner',
        ) ?? popup.current;
      target?.focus({ preventScroll: true });
    }
    showingSite.current = false;
  }

  const hiddenSiteNotice = siteHidden ? (
    <div className="popup-notice popup-hidden-site">
      <span>이 사이트에서 메이트가 숨겨져 있어요</span>
      <button type="button" aria-label="다시 보이기" onClick={() => void handleShowSite()}>
        <X aria-hidden="true" />
      </button>
    </div>
  ) : null;
  const portrait = (
    <MatePortrait
      assets={assets?.manifest.id === character ? assets : undefined}
      className="popup-portrait"
    />
  );
  return (
    <ThemeProvider accent={accent}>
      <main ref={popup} className="toolbar-popup" tabIndex={-1}>
        {status === 'signed-in' && tab !== undefined && startSearch !== undefined ? (
          <SavePanel
            key={authRevision}
            tab={tab}
            authRevision={authRevision}
            legacyHidden={mateEnabled && notice === 'hidden'}
            hiddenSiteNotice={hiddenSiteNotice}
            portrait={portrait}
            popup={popup}
            startSearch={startSearch}
            searchShortcut={mateEnabled ? searchShortcut : undefined}
            onSearchEntry={() => setStartSearch(false)}
            onSettings={() => void handleOpenSettings()}
            onSignedOut={() => void recheck().catch(() => undefined)}
          />
        ) : (
          <div className="popup-layout">
            <div className="popup-panel">
              {hiddenSiteNotice ??
                (mateEnabled && status !== 'signed-in' && notice && (
                  <div className="popup-notice">{notices[notice]}</div>
                ))}
              {status !== 'signed-in' && (
                <AuthPanel
                  status={status}
                  checkFailed={checkFailed}
                  portrait={portrait}
                  surface="popup"
                />
              )}
            </div>
            <OptionRail variant="popup" onSettings={() => void handleOpenSettings()} />
          </div>
        )}
      </main>
    </ThemeProvider>
  );
}

export function App() {
  return (
    <QueryProvider>
      <Popup />
    </QueryProvider>
  );
}
