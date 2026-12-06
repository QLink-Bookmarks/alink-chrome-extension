import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
} from 'react';
import { createRoot } from 'react-dom/client';
import { browser } from 'wxt/browser';
import { useAuthState } from '@/features/auth/client/use-auth-state';
import type { mountMate } from '@/features/mate/mount-mate';
import { CannotSavePanel } from '@/features/save/cannot-save-panel';
import type { SaveLinkRequest, SaveLinkResult, SavePageInfoResult } from '@/features/save/messages';
import { readPageInfo } from '@/features/save/page-info';
import saveCss from '@/features/save/save-form.css?inline';
import { createSaveDraft, SaveForm, type SaveDraft } from '@/features/save/save-form';
import { useSaveLinkMutation } from '@/features/save/use-save-link-mutation';
import { useSaveOptionsQuery } from '@/features/save/use-save-options-query';
import { urlIndexLookup, type UrlIndexResult } from '@/features/url-index/messages';
import { isHttpUrl } from '@/lib/url/normalize-url';
import { QueryProvider } from '@/providers/query-provider';
import { ThemeProvider } from '@/providers/theme-provider';
import panelCss from './auth-panel.css?inline';
import { AuthPanel } from './auth-panel';
import { calculateBubbleLayout } from './bubble-layout';
import bubbleCss from './mate-bubble.css?inline';
import { mateAccent } from './mate-accent';

type Mate = ReturnType<typeof mountMate>;
type Input = 'pointer' | 'keyboard';
type Phase = 'closed' | 'open' | 'closing';
type Panel = 'auth' | 'save' | 'cannot-save';

interface PageSnapshot {
  url: string;
  result: UrlIndexResult;
  revision: number;
  authRevision: number;
}

interface FormState {
  page: SavePageInfoResult;
  revision: number;
  draft: SaveDraft;
  edited: boolean;
  failed: boolean;
}

interface BubbleHandlers {
  onPress: (input: Input) => void;
  onPlacement: (character: string) => void;
  onUnavailable: () => void;
}

interface MateBubbleProps {
  mate: Mate;
  root: HTMLElement;
  character: string;
  connect: (handlers: BubbleHandlers) => () => void;
  getPage: () => PageSnapshot;
  subscribeToPage: (listener: () => void) => () => void;
}

function focus(element: HTMLElement, visible: boolean) {
  const options = { preventScroll: true, focusVisible: visible };
  element.focus(options);
}

function MateBubble({
  root,
  mate,
  character: initialCharacter,
  connect,
  getPage,
  subscribeToPage,
}: MateBubbleProps) {
  const { status, checkFailed, recheck } = useAuthState();
  const page = useSyncExternalStore(subscribeToPage, getPage);
  const [character, setCharacter] = useState(initialCharacter);
  const [phase, setPhase] = useState<Phase>('closed');
  const [panel, setPanel] = useState<Panel>('auth');
  const [retrying, setRetrying] = useState(false);
  const [form, setForm] = useState<FormState>();
  const [optimisticSave, setOptimisticSave] = useState<{
    revision: number;
    folderId: number | null;
  }>();
  const [pending, setPending] = useState<{ revision: number; kind: SaveLinkRequest['kind'] }>();
  const saving = useRef(false);
  const [seenAuth, setSeenAuth] = useState(page.authRevision);
  const dialog = useRef<HTMLDivElement>(null);
  const scrollArea = useRef<HTMLDivElement>(null);
  const tail = useRef<HTMLSpanElement>(null);
  const arrange = useRef<() => void>(undefined);
  const keyboardFocus = useRef(false);
  const keyboardOpened = useRef(false);
  const titleId = useId();
  const descriptionId = useId();
  const opened = phase === 'open';
  const failed = status === 'checking' && !!checkFailed && !retrying;
  const checking = status === 'checking' && !failed;
  const optimistic = optimisticSave?.revision === page.revision ? optimisticSave : undefined;
  const saved = page.result.status === 'saved' || optimistic !== undefined;
  const formPanel = status === 'signed-in' && panel === 'save';
  const cannotSave = status === 'signed-in' && panel === 'cannot-save';
  const options = useSaveOptionsQuery(opened && formPanel, page.authRevision);
  const { mutateAsync: save } = useSaveLinkMutation();
  const { body } = mate;
  const shadow = root.getRootNode() as ShadowRoot;
  const autoClosing =
    (status === 'signed-in' && panel === 'auth') ||
    (formPanel && form && (form.revision !== page.revision || (saved && !form.edited && !pending)));

  if (opened && autoClosing) setPhase('closing');
  if (phase === 'closed' && form && form.revision !== page.revision) setForm(undefined);
  if (seenAuth !== page.authRevision) {
    setSeenAuth(page.authRevision);
    setForm(undefined);
  }
  if (optimisticSave && (!optimistic || page.result.status === 'saved'))
    setOptimisticSave(undefined);
  if (opened && status !== 'signed-in' && panel !== 'auth') {
    setPanel('auth');
    setForm(undefined);
  }

  useLayoutEffect(() => {
    if (status === 'signed-in' && saved) {
      body.removeAttribute('aria-haspopup');
      body.removeAttribute('aria-expanded');
    } else {
      body.setAttribute('aria-haspopup', 'dialog');
      body.setAttribute('aria-expanded', String(opened));
    }
    body.setAttribute('tabindex', opened ? '-1' : '0');
  }, [body, opened, saved, status]);

  useLayoutEffect(() => {
    if (phase === 'closing' && autoClosing) {
      if (dialog.current?.contains(shadow.activeElement))
        focus(body, formPanel && keyboardOpened.current);
      mate.releasePressPose();
    }
  }, [autoClosing, body, formPanel, mate, phase, shadow]);

  useLayoutEffect(() => {
    if (optimistic) mate.setLinkLook(optimistic.folderId === null ? 'no-folder' : 'folder');
  }, [mate, optimistic, page]);

  useLayoutEffect(() => {
    if (page.authRevision) mate.setActivity(null);
  }, [mate, page.authRevision]);

  useLayoutEffect(() => {
    function confirm() {
      if (status === 'checking') setRetrying(true);
      void recheck()
        .catch(() => undefined)
        .finally(() => setRetrying(false));
    }

    return connect({
      onPress(input) {
        if (!opened) {
          if (status === 'signed-in' && saved && isHttpUrl(location.href)) {
            mate.poseForPress(false);
            return;
          }
          mate.poseForPress(true);
          keyboardFocus.current = input === 'keyboard';
          keyboardOpened.current = keyboardFocus.current;
          setPhase('open');
          if (status !== 'signed-in') {
            setPanel('auth');
            confirm();
          } else if (!isHttpUrl(location.href)) {
            setPanel('cannot-save');
          } else {
            setPanel('save');
            if (form?.revision !== page.revision) {
              const current = readPageInfo();
              setForm({
                page: current,
                revision: page.revision,
                draft: createSaveDraft(current.title),
                edited: false,
                failed: false,
              });
            }
          }
        } else if (failed) {
          keyboardFocus.current = input === 'keyboard';
          focus(dialog.current!, keyboardFocus.current);
          confirm();
        } else {
          focus(body, input === 'keyboard');
          mate.releasePressPose();
          setPhase('closing');
        }
      },
      onPlacement(nextCharacter) {
        setCharacter(nextCharacter);
        arrange.current?.();
      },
      onUnavailable() {
        if (!opened) return;
        mate.releasePressPose();
        setPhase('closed');
      },
    });
  }, [body, connect, failed, form, mate, opened, page.revision, recheck, saved, status]);

  useLayoutEffect(() => {
    if (!opened) return;
    const element = dialog.current!;
    const area = scrollArea.current!;
    const pointer = tail.current!;
    let anchorKey: string;
    let initial: ReturnType<typeof calculateBubbleLayout> | undefined;

    function place() {
      const anchor = mate.getAnchor();
      const key = JSON.stringify(anchor);
      if (anchorKey !== key) initial = undefined;
      anchorKey = key;
      const { viewport } = anchor;
      element.style.width = `${Math.min(320, viewport.width - 16)}px`;
      area.style.maxHeight = `${Math.min(480, viewport.height - 16) - 2}px`;
      const height = area.scrollHeight + 2;
      const layout = calculateBubbleLayout(anchor, height, initial);
      initial ??= layout;
      element.style.left = `${layout.x}px`;
      element.style.top = `${layout.y}px`;
      element.dataset.side = anchor.edge;
      pointer.hidden = layout.tail === null;
      pointer.style.setProperty('--tail-offset', `${layout.tail ?? 0}px`);
    }

    arrange.current = place;
    place();
    const resize = new ResizeObserver(place);
    resize.observe(area.firstElementChild!);
    element.dataset.keyboard = String(keyboardFocus.current);
    focus(
      element.querySelector<HTMLElement>('[aria-busy="true"], [data-save-title]:not(:disabled)') ??
        element.querySelector('button') ??
        element,
      keyboardFocus.current,
    );
    return () => {
      arrange.current = undefined;
      resize.disconnect();
    };
  }, [mate, opened]);

  useLayoutEffect(() => {
    const element = dialog.current;
    if (!opened || !element || (shadow.activeElement && shadow.activeElement !== element)) return;
    const target =
      element.querySelector<HTMLElement>('[aria-busy="true"], [data-save-title]:not(:disabled)') ??
      element.querySelector('button') ??
      element;
    focus(target, keyboardFocus.current);
  }, [checking, formPanel, opened, shadow]);

  useEffect(() => {
    if (!opened) return;
    const listeners = new AbortController();
    const { signal } = listeners;
    const element = dialog.current!;
    function handleOutsidePress(event: PointerEvent) {
      const path = event.composedPath();
      if (
        path.includes(element) ||
        path.includes(body) ||
        (shadow.mode === 'closed' && path.includes(shadow.host)) ||
        element.querySelector('.save-provider-picker [aria-expanded="true"]')
      )
        return;
      mate.releasePressPose();
      setPhase('closing');
    }
    function handleReturn() {
      if (!document.hidden) void recheck().catch(() => undefined);
    }
    document.addEventListener('pointerdown', handleOutsidePress, { capture: true, signal });
    document.addEventListener('visibilitychange', handleReturn, { signal });
    window.addEventListener('focus', handleReturn, { signal });
    return () => listeners.abort();
  }, [body, mate, opened, recheck, shadow]);

  useLayoutEffect(() => {
    if (phase !== 'closing') return;
    const delay = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 80;
    const timer = window.setTimeout(() => setPhase('closed'), delay);
    return () => window.clearTimeout(timer);
  }, [phase]);

  async function handleSave(request: SaveLinkRequest) {
    const attempt = getPage();
    if (
      !form ||
      saving.current ||
      form.revision !== attempt.revision ||
      request.url !== attempt.url
    )
      return;
    saving.current = true;
    setPending({ revision: attempt.revision, kind: request.kind });
    setForm({ ...form, failed: false });

    try {
      let result = attempt.result;
      if (result.status === 'unknown') {
        const current: UrlIndexResult | undefined = await browser.runtime
          .sendMessage({ type: urlIndexLookup, url: request.url })
          .catch(() => undefined);
        if (getPage().revision !== attempt.revision) return;
        const latest = getPage().result;
        result = latest.status === 'saved' ? latest : (current ?? latest);
      }
      if (result.status === 'saved') {
        if (dialog.current?.contains(shadow.activeElement)) focus(body, keyboardOpened.current);
        mate.setLinkLook(result.primary.folderId === null ? 'no-folder' : 'folder');
        setOptimisticSave({ revision: attempt.revision, folderId: result.primary.folderId });
        setForm((current) => current && { ...current, revision: -1 });
        mate.releasePressPose();
        setPhase('closing');
        return;
      }

      mate.setActivity('saving');
      const reply: SaveLinkResult = await save(request).catch(() => ({ status: 'failed' }));
      const currentPage = getPage();
      if (currentPage.authRevision !== attempt.authRevision) return;
      const samePage = currentPage.revision === attempt.revision;
      if (reply?.status === 'saved') {
        if (samePage) {
          if (currentPage.result.status !== 'saved') {
            mate.setLinkLook(reply.folderId === null ? 'no-folder' : 'folder');
            setOptimisticSave({ revision: attempt.revision, folderId: reply.folderId });
          }
          if (dialog.current?.contains(shadow.activeElement)) focus(body, keyboardOpened.current);
          setForm((current) => current && { ...current, revision: -1 });
          mate.releasePressPose();
          setPhase((current) => (current === 'open' ? 'closing' : current));
        }
        mate.setActivity('archive_success');
      } else if (reply?.status === 'signed-out') {
        mate.setActivity(null);
        setForm(undefined);
        void recheck().catch(() => undefined);
      } else {
        if (samePage) setForm((current) => current && { ...current, failed: true });
        mate.setActivity('error');
      }
    } finally {
      saving.current = false;
      setPending(undefined);
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      focus(body, true);
      mate.releasePressPose();
      setPhase('closing');
    } else if (event.key === 'Tab') {
      keyboardFocus.current = true;
      event.currentTarget.dataset.keyboard = 'true';
      const targets = event.currentTarget.querySelectorAll<HTMLElement>(
        'button:not(:disabled), input:not(:disabled), textarea:not(:disabled), [href], [tabindex="0"]',
      );
      const active = shadow.activeElement;
      const listTrigger =
        active?.matches('[role="listbox"]') &&
        shadow.getElementById(active.getAttribute('aria-labelledby') ?? '');
      const index = [...targets].indexOf((listTrigger || active) as HTMLElement);
      const next = event.shiftKey ? index - 1 : index + 1;
      if (!listTrigger && next >= 0 && next < targets.length) return;
      event.preventDefault();
      focus(
        targets[next] ??
          (event.shiftKey ? targets[targets.length - 1] : targets[0]) ??
          event.currentTarget,
        true,
      );
    }
  }

  return (
    <ThemeProvider root={root} accent={mateAccent(character)}>
      {phase !== 'closed' && (
        <div
          ref={dialog}
          className="mate-bubble"
          data-phase={phase}
          role="dialog"
          aria-modal="true"
          aria-label={checking ? 'ALink 메이트' : undefined}
          aria-labelledby={checking ? undefined : titleId}
          aria-describedby={failed ? descriptionId : undefined}
          aria-hidden={!opened || undefined}
          inert={!opened}
          tabIndex={-1}
          onKeyDown={handleKeyDown}
          onPointerDown={(event) => {
            keyboardFocus.current = false;
            event.currentTarget.dataset.keyboard = 'false';
          }}
        >
          <span ref={tail} className="mate-bubble-tail" aria-hidden="true" />
          <div ref={scrollArea} className="mate-bubble-scroll">
            <div>
              {formPanel && form ? (
                <SaveForm
                  page={form.page}
                  draft={form.draft}
                  options={options}
                  unknown={page.result.status === 'unknown' && !optimistic}
                  saving={pending?.revision === form.revision ? pending.kind : undefined}
                  submitBlocked={!!pending}
                  failed={form.failed}
                  titleId={titleId}
                  onDraftChange={(draft) =>
                    setForm({ ...form, draft, edited: true, failed: false })
                  }
                  onSubmit={(request) => void handleSave(request)}
                />
              ) : cannotSave ? (
                <CannotSavePanel titleId={titleId} />
              ) : (
                <AuthPanel
                  status={status === 'signed-in' ? 'signed-out' : status}
                  checkFailed={failed}
                  titleId={titleId}
                  descriptionId={descriptionId}
                  surface="bubble"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </ThemeProvider>
  );
}

export function mountMateBubble(container: HTMLElement, mate: Mate, character: string) {
  const style = document.createElement('style');
  style.textContent = panelCss + bubbleCss + saveCss;
  const root = document.createElement('div');
  container.append(style, root);
  const inputEvents = new AbortController();
  for (const type of [
    'beforeinput',
    'input',
    'textInput',
    'compositionstart',
    'compositionupdate',
    'compositionend',
    'select',
    'selectionchange',
  ]) {
    container.addEventListener(type, (event) => event.stopPropagation(), {
      signal: inputEvents.signal,
    });
  }
  let handlers: BubbleHandlers | undefined;
  let page: PageSnapshot = {
    url: location.href,
    result: { status: 'unknown' },
    revision: 0,
    authRevision: 0,
  };
  let notifyPage: (() => void) | undefined;
  function updatePage(next: PageSnapshot) {
    page = next;
    notifyPage?.();
  }
  function subscribeToPage(listener: () => void) {
    notifyPage = listener;
    return () => {
      notifyPage = undefined;
    };
  }
  function connect(next: BubbleHandlers) {
    handlers = next;
    return () => {
      handlers = undefined;
    };
  }
  const app = createRoot(root);
  app.render(
    <QueryProvider>
      <MateBubble
        root={root}
        mate={mate}
        character={character}
        connect={connect}
        getPage={() => page}
        subscribeToPage={subscribeToPage}
      />
    </QueryProvider>,
  );
  return {
    handlePress: (input: Input) => handlers?.onPress(input),
    handlePlacement: (nextCharacter: string) => handlers?.onPlacement(nextCharacter),
    handleUnavailable: () => handlers?.onUnavailable(),
    handleLinkResult: (result: UrlIndexResult) => updatePage({ ...page, result }),
    handlePageChange: (url: string, sameLink: boolean) =>
      updatePage({
        ...page,
        url,
        result: sameLink ? page.result : { status: 'unknown' },
        revision: page.revision + 1,
      }),
    handleAuthChange: () =>
      updatePage({
        ...page,
        result: { status: 'unknown' },
        revision: page.revision + 1,
        authRevision: page.authRevision + 1,
      }),
    dispose() {
      inputEvents.abort();
      app.unmount();
      page = { ...page, revision: page.revision + 1, authRevision: page.authRevision + 1 };
    },
  };
}
