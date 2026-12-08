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
import { mateAccent } from '@/features/bubble/mate-accent';
import { matePing, type MatePingResponse } from '@/features/bubble/mate-ping';
import type { ManageDrafts } from '@/features/manage/manage-drafts';
import { ManagePanel, type ManagePanelHandle } from '@/features/manage/manage-panel';
import { loadMateAssets, readMateSettings, type MateAssets } from '@/features/mate/assets';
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
import {
  urlIndexChanged,
  urlIndexLookup,
  type UrlIndexResult,
} from '@/features/url-index/messages';
import { isHttpUrl } from '@/lib/url/normalize-url';
import { linkDetailUrl } from '@/lib/web-origin';
import { QueryProvider } from '@/providers/query-provider';
import { ThemeProvider } from '@/providers/theme-provider';
import '@/features/manage/manage-actions.css';
import '@/features/manage/manage-panel.css';
import '@/features/save/save-form.css';
import '@/features/save/saved-liner.css';
import '@/features/search/search-panel.css';

const characterKey = 'settings.mate.character';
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

async function checkMate(tab: Browser.tabs.Tab | undefined): Promise<Notice | undefined> {
  if (tab?.id === undefined) return;
  let timer: number | undefined;
  try {
    const timeout = new Promise<undefined>((resolve) => {
      timer = window.setTimeout(resolve, 1000);
    });
    const answer = await Promise.race<MatePingResponse | undefined>([
      browser.tabs.sendMessage(tab.id, { type: matePing }),
      timeout,
    ]);
    if (tab.status !== 'loading' && answer?.mounted === false && answer.reason === 'hidden') {
      return 'hidden';
    }
  } catch {
    if (tab.status === 'complete') return 'unavailable';
  } finally {
    window.clearTimeout(timer);
  }
}

function Portrait({ assets }: { assets: MateAssets | undefined }) {
  const frame = assets?.manifest.frames.find(
    ({ index }) => index === assets.manifest.animations.standing?.frames[0],
  );
  return (
    <div
      aria-hidden="true"
      className="popup-portrait"
      style={
        assets && frame
          ? {
              backgroundImage: `url("${assets.atlas}")`,
              backgroundPosition: `${-frame.x}px ${-frame.y}px`,
            }
          : undefined
      }
    />
  );
}

async function lookupPage(url: string): Promise<UrlIndexResult> {
  const result: UrlIndexResult | undefined = await browser.runtime
    .sendMessage({ type: urlIndexLookup, url })
    .catch(() => undefined);
  return result ?? { status: 'unknown' };
}

interface SavePanelProps {
  tab: Browser.tabs.Tab | null;
  authRevision: number;
  hidden: boolean;
  portrait: ReactNode;
  popup: RefObject<HTMLElement | null>;
  startSearch: boolean;
  searchShortcut?: string;
  onSearchEntry: () => void;
  onSignedOut: () => void;
}

function SavePanel({
  tab,
  authRevision,
  hidden,
  portrait,
  popup,
  startSearch,
  searchShortcut,
  onSearchEntry,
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
  const basePanel = useRef<HTMLDivElement>(null);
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
  const showingSearch = searchOpen && screen !== 'loading' && screen !== 'success';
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
      const opener = basePanel.current?.querySelector<HTMLElement>('[data-search-opener]');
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
      } else if (manage.current?.handleEscape()) {
        event.preventDefault();
      }
    }
    if (event.key !== 'Tab') return;
    const targets = [
      ...event.currentTarget.querySelectorAll<HTMLElement>(
        'button:not(:disabled), input:not(:disabled), textarea:not(:disabled)',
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

  function handleSearch() {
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
    <>
      <div ref={basePanel} hidden={showingSearch} inert={showingSearch}>
        {page === null && (
          <CannotSavePanel
            portrait={portrait}
            onSearch={handleSearch}
            searchShortcut={searchShortcut}
          />
        )}
        {screen === 'success' && savedFolder && (
          <div className="popup-saved">
            {portrait}
            <SavedLiner ref={savedLine} surface="popup" folder={savedFolder} tabIndex={-1} />
          </div>
        )}
        {screen === 'manage' && manageUrl && (
          <div className="popup-manage-scroll" onKeyDown={handleKeyDown}>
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
              onSearch={handleSearch}
              searchShortcut={searchShortcut}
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
            {hidden && <div className="popup-notice">{notices.hidden}</div>}
            <div ref={formScroll} className="popup-save-scroll" onKeyDown={handleKeyDown}>
              <SaveForm
                page={page}
                draft={draft}
                options={options}
                unknown={lookup.status === 'unknown'}
                saving={pending}
                failed={failed}
                portrait={portrait}
                onSearch={handleSearch}
                searchShortcut={searchShortcut}
                onDraftChange={(next) => {
                  setDraft(next);
                  setFailed(false);
                }}
                onSubmit={(request) => void handleSave(request)}
              />
            </div>
          </>
        )}
      </div>
      {showingSearch && (
        <div className="popup-search" onKeyDown={handleKeyDown}>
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
    </>
  );
}

function Popup() {
  const { status, checkFailed, recheck } = useAuthState();
  const [notice, setNotice] = useState<Notice>();
  const [tab, setTab] = useState<Browser.tabs.Tab | null>();
  const [authRevision, setAuthRevision] = useState(0);
  const [startSearch, setStartSearch] = useState<boolean>();
  const [searchShortcut, setSearchShortcut] = useState<string>();
  const popup = useRef<HTMLElement>(null);
  const [character, setCharacter] = useState(
    () => readMateSettings(undefined, undefined, undefined).character,
  );
  const [assets, setAssets] = useState<MateAssets>();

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
    let receivedChange = false;
    const handleChange: Parameters<typeof browser.storage.sync.onChanged.addListener>[0] = (
      changes,
    ) => {
      if (!changes[characterKey]) return;
      receivedChange = true;
      setCharacter(
        readMateSettings(changes[characterKey].newValue, undefined, undefined).character,
      );
    };
    browser.storage.sync.onChanged.addListener(handleChange);
    void browser.storage.sync
      .get(characterKey)
      .then((value) => {
        if (active && !receivedChange) {
          setCharacter(readMateSettings(value[characterKey], undefined, undefined).character);
        }
      })
      .catch(() => undefined);
    const unsubscribe = subscribeToAuthView(({ status }) => {
      if (status === 'signed-in') setAuthRevision((revision) => revision + 1);
    });
    void browser.tabs
      .query({ active: true, currentWindow: true })
      .then(async ([tab]) => {
        if (!active) return;
        setTab(tab ?? null);
        const next = await checkMate(tab);
        if (active) setNotice(next);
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

  const portrait = <Portrait assets={assets?.manifest.id === character ? assets : undefined} />;
  return (
    <ThemeProvider accent={mateAccent(character)}>
      <main
        ref={popup}
        className="toolbar-popup"
        tabIndex={status === 'signed-in' ? -1 : undefined}
      >
        {status === 'signed-in' ? (
          tab !== undefined &&
          startSearch !== undefined && (
            <SavePanel
              key={authRevision}
              tab={tab}
              authRevision={authRevision}
              hidden={notice === 'hidden'}
              portrait={portrait}
              popup={popup}
              startSearch={startSearch}
              searchShortcut={searchShortcut}
              onSearchEntry={() => setStartSearch(false)}
              onSignedOut={() => void recheck().catch(() => undefined)}
            />
          )
        ) : (
          <>
            {notice && <div className="popup-notice">{notices[notice]}</div>}
            <AuthPanel
              status={status}
              checkFailed={checkFailed}
              portrait={portrait}
              surface="popup"
            />
          </>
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
