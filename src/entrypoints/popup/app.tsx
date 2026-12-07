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
import {
  urlIndexChanged,
  urlIndexLookup,
  type UrlIndexResult,
} from '@/features/url-index/messages';
import { linkDetailUrl } from '@/lib/web-origin';
import { QueryProvider } from '@/providers/query-provider';
import { ThemeProvider } from '@/providers/theme-provider';
import '@/features/manage/manage-actions.css';
import '@/features/manage/manage-panel.css';
import '@/features/save/save-form.css';
import '@/features/save/saved-liner.css';

const characterKey = 'settings.mate.character';
const notices = {
  unavailable: '이 페이지에는 메이트를 띄울 수 없어요',
  hidden: '메이트가 숨겨져 있어요',
};
type Notice = keyof typeof notices;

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
  onSignedOut: () => void;
}

function SavePanel({ tab, authRevision, hidden, portrait, popup, onSignedOut }: SavePanelProps) {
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
  const currentLookup = useRef<UrlIndexResult>(undefined);
  const submitting = useRef(false);
  const mounted = useRef(true);
  const savedLine = useRef<HTMLDivElement>(null);
  const formScroll = useRef<HTMLDivElement>(null);
  const manage = useRef<ManagePanelHandle>(null);
  const screen = savedFolder
    ? 'success'
    : manageUrl && !pending
      ? 'manage'
      : page === null
        ? 'unavailable'
        : page && lookup && draft
          ? 'form'
          : 'loading';
  const options = useSaveOptionsQuery(screen === 'form', authRevision);
  const { mutateAsync } = useSaveLinkMutation();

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
    if (screen === 'form') {
      const focusOptions = { preventScroll: true, focusVisible: false };
      formScroll.current?.querySelector<HTMLElement>('[data-save-title]')?.focus(focusOptions);
    } else if (screen === 'success') {
      savedLine.current?.focus({ preventScroll: true });
    } else if (screen === 'unavailable') {
      popup.current?.focus({ preventScroll: true });
    }
  }, [popup, screen]);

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
    if (event.key === 'Escape' && manage.current?.handleEscape()) {
      event.preventDefault();
      return;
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

  if (page === null) return <CannotSavePanel portrait={portrait} />;
  if (savedFolder) {
    return (
      <div className="popup-saved">
        {portrait}
        <SavedLiner ref={savedLine} surface="popup" folder={savedFolder} tabIndex={-1} />
      </div>
    );
  }
  if (screen === 'manage' && manageUrl) {
    return (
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
          onSignedOut={onSignedOut}
          portrait={portrait}
        />
        <span className="sr-only" role="status" aria-atomic="true">
          {announcement}
        </span>
      </div>
    );
  }
  if (!page || !draft || !lookup) return null;
  return (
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
          onDraftChange={(next) => {
            setDraft(next);
            setFailed(false);
          }}
          onSubmit={(request) => void handleSave(request)}
        />
      </div>
    </>
  );
}

function Popup() {
  const { status, checkFailed, recheck } = useAuthState();
  const [notice, setNotice] = useState<Notice>();
  const [tab, setTab] = useState<Browser.tabs.Tab | null>();
  const [authRevision, setAuthRevision] = useState(0);
  const popup = useRef<HTMLElement>(null);
  const [character, setCharacter] = useState(
    () => readMateSettings(undefined, undefined, undefined).character,
  );
  const [assets, setAssets] = useState<MateAssets>();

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
          tab !== undefined && (
            <SavePanel
              key={authRevision}
              tab={tab}
              authRevision={authRevision}
              hidden={notice === 'hidden'}
              portrait={portrait}
              popup={popup}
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
