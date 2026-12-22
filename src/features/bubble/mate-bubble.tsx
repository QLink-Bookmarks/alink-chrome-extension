import { useQueryClient } from '@tanstack/react-query';
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type Dispatch,
  type KeyboardEvent,
  type SetStateAction,
} from 'react';
import { createRoot } from 'react-dom/client';
import { browser } from 'wxt/browser';
import { useAuthState } from '@/features/auth/client/use-auth-state';
import manageActionsCss from '@/features/manage/manage-actions.css?inline';
import type { ManageDrafts } from '@/features/manage/manage-drafts';
import manageCss from '@/features/manage/manage-panel.css?inline';
import { ManagePanel, manageTitleId, type ManagePanelHandle } from '@/features/manage/manage-panel';
import type { ManageEntry } from '@/features/manage/manage-route';
import type { ManageDetailResult } from '@/features/manage/messages';
import type { mountMate } from '@/features/mate/mount-mate';
import { orderActions } from '@/features/preview/preview-content';
import { previewMaxHeight } from '@/features/preview/preview-layout';
import previewCss from '@/features/preview/saved-preview.css?inline';
import { fitSavedPreview, SavedPreview } from '@/features/preview/saved-preview';
import { previewLinkKey, usePreviewLinkQuery } from '@/features/preview/use-preview-link-query';
import { usePreviewSettings } from '@/features/preview/use-preview-settings';
import archivedCss from '@/features/save/archived-pill.css?inline';
import { ArchivedPill, placeArchivedPill } from '@/features/save/archived-pill';
import { CannotSavePanel } from '@/features/save/cannot-save-panel';
import { calculateLinerLayout } from '@/features/save/liner-layout';
import confirmCss from '@/features/save/link-confirm-panel.css?inline';
import { LinkConfirmPanel } from '@/features/save/link-confirm-panel';
import {
  saveOpenLink,
  type SaveLinkRequest,
  type SaveLinkResult,
  type SaveOpenLinkMessage,
  type SavePageInfoResult,
} from '@/features/save/messages';
import { readPageInfo } from '@/features/save/page-info';
import saveCss from '@/features/save/save-form.css?inline';
import { createSaveDraft, SaveForm, type SaveDraft } from '@/features/save/save-form';
import linerCss from '@/features/save/saved-liner.css?inline';
import {
  describeLinkSavedLiner,
  describeSavedLiner,
  SavedLiner,
  type SavedLinerFolder,
} from '@/features/save/saved-liner';
import { useSaveLinkMutation } from '@/features/save/use-save-link-mutation';
import { useSaveOptionsQuery } from '@/features/save/use-save-options-query';
import { requestOpenSearchLink } from '@/features/search/client/search-client';
import type { SearchLink } from '@/features/search/messages';
import searchCss from '@/features/search/search-panel.css?inline';
import { SearchPanel, type SearchPanelHandle } from '@/features/search/search-panel';
import { addHiddenSite } from '@/features/settings/hidden-sites';
import { readAccentSetting, settingsKeys, siteHost } from '@/features/settings/settings-keys';
import { useSyncSetting } from '@/features/settings/use-sync-setting';
import {
  urlIndexLookup,
  type SavedFolder,
  type UrlIndexResult,
} from '@/features/url-index/messages';
import { isHttpUrl, normalizeUrl } from '@/lib/url/normalize-url';
import { QueryProvider } from '@/providers/query-provider';
import { ThemeProvider } from '@/providers/theme-provider';
import panelCss from './auth-panel.css?inline';
import { AuthPanel } from './auth-panel';
import { calculateBubbleLayout } from './bubble-layout';
import bubbleCss from './mate-bubble.css?inline';
import { calculateOptionRailLayout } from './option-rail-layout';
import railCss from './option-rail.css?inline';
import { OptionRail } from './option-rail';

type Mate = ReturnType<typeof mountMate>;
type Input = 'pointer' | 'keyboard';
type Phase = 'closed' | 'open' | 'closing';
type Panel = 'auth' | 'save' | 'cannot-save' | 'confirm-link' | 'manage';
type FormKind = 'page' | 'link';
type Entry =
  | { kind: 'page' | 'same-page'; input: Input }
  | { kind: 'link'; input: Input; target: SavePageInfoResult; result: UrlIndexResult };

const linkLinerDurationMs = 5000;
const linkLinerTransitionMs = 120;

interface PageSnapshot {
  url: string;
  result: UrlIndexResult;
  revision: number;
  authRevision: number;
  authSignedOut?: boolean;
}

interface FormState {
  target: SavePageInfoResult;
  revision: number;
  draft: SaveDraft;
  edited: boolean;
  failed: boolean;
}

interface LinkConfirmation {
  target: SavePageInfoResult;
  title: string;
  result: Extract<UrlIndexResult, { status: 'saved' }>;
  revision: number;
}

interface BubbleHandlers {
  onPress: (input: Input) => void;
  onEntry: (entry: Entry) => void;
  onSearchEntry: () => boolean;
  canLookupEntry: () => boolean;
  onArchived: (url: string) => void;
  onPlacement: () => void;
  onUnavailable: () => void;
}

interface MateBubbleProps {
  mate: Mate;
  root: HTMLElement;
  connect: (handlers: BubbleHandlers, ready: boolean) => () => void;
  getPage: () => PageSnapshot;
  subscribeToPage: (listener: () => void) => () => void;
}

function focus(element: HTMLElement, visible: boolean) {
  const options = { preventScroll: true, focusVisible: visible };
  element.focus(options);
}

function bubbleFocusTarget(element: HTMLElement) {
  if (element.getAttribute('role') === 'alertdialog') return element;
  return (
    element.querySelector<HTMLElement>('[data-manage-focus]') ??
    element.querySelector<HTMLElement>('[aria-busy="true"], [data-save-title]:not(:disabled)') ??
    element.querySelector('.mate-bubble-scroll button') ??
    element
  );
}

function isSameLink(currentUrl: string, targetUrl: string) {
  const normalized = normalizeUrl(targetUrl);
  return currentUrl === targetUrl || (!!normalized && normalizeUrl(currentUrl) === normalized);
}

function MateBubble({ root, mate, connect, getPage, subscribeToPage }: MateBubbleProps) {
  const { status, checkFailed, recheck } = useAuthState();
  const queryClient = useQueryClient();
  const previewSettings = usePreviewSettings();
  const page = useSyncExternalStore(subscribeToPage, getPage);
  const [accent] = useSyncSetting(settingsKeys.accent, readAccentSetting);
  const [phase, setPhase] = useState<Phase>('closed');
  const [panel, setPanel] = useState<Panel>('auth');
  const [retrying, setRetrying] = useState(false);
  const [formKind, setFormKind] = useState<FormKind>('page');
  const [pageForm, setPageForm] = useState<FormState>();
  const [linkForm, setLinkForm] = useState<FormState>();
  const [linkConfirmation, setLinkConfirmation] = useState<LinkConfirmation>();
  const [manageOpen, setManageOpen] = useState<{
    count: number;
    revision: number;
    entry?: ManageEntry;
  }>({ count: 0, revision: page.revision });
  const [manageAuthRequired, setManageAuthRequired] = useState(false);
  const [search, setSearch] = useState<{
    count: number;
    closeOnEscape: boolean;
    expanded: boolean;
    revision: number;
    origin: { scrollTop: number; active: HTMLElement | null };
  }>();
  const searchCount = useRef(0);
  const openedSearchResult = useRef(0);
  const searchPanel = useRef<SearchPanelHandle>(null);
  const pendingSearchReturn = useRef<{ scrollTop: number; active: HTMLElement | null }>(null);
  const searchOpened = search !== undefined;
  const searchExpanded = search?.expanded ?? false;
  const [manageDrafts, setManageDrafts] = useState<ManageDrafts>(() => ({
    revision: page.revision,
    authRevision: page.authRevision,
    links: {},
  }));
  const manage = useRef<ManagePanelHandle>(null);
  const [entryFocus, setEntryFocus] = useState(0);
  const focusedEntry = useRef(0);
  const form = formKind === 'page' ? pageForm : linkForm;
  const setForm = formKind === 'page' ? setPageForm : setLinkForm;
  const [optimisticSave, setOptimisticSave] = useState<{
    revision: number;
    primary: SavedFolder;
    savedAt?: string;
    othersCount: number;
  }>();
  const [linkLiner, setLinkLiner] = useState<{
    revision: number;
    title: string;
    folder: SavedLinerFolder;
    expiresAt: number;
    phase: 'waiting' | 'counting' | 'collapsing' | 'crossfading';
    hovered?: boolean;
    focused?: boolean;
  }>();
  const [announcement, setAnnouncement] = useState<{ revision: number; text: string }>();
  const { body } = mate;
  const [available, setAvailable] = useState(() => !body.parentElement?.hidden);
  const [archived, setArchived] = useState<{ key: number; revision: number; reduced: boolean }>();
  const archivedKey = useRef(0);
  const archivedPill = useRef<HTMLDivElement>(null);
  const [pending, setPending] = useState<{
    revision: number;
    formKind: FormKind;
    kind: SaveLinkRequest['kind'];
  }>();
  const saving = useRef(false);
  const [manageSavingRevision, setManageSavingRevision] = useState<number>();
  const hidingSite = useRef(false);
  const [seenAuth, setSeenAuth] = useState(page.authRevision);
  const dialog = useRef<HTMLDivElement>(null);
  const scrollArea = useRef<HTMLDivElement>(null);
  const rail = useRef<HTMLDivElement>(null);
  const tail = useRef<HTMLSpanElement>(null);
  const arrange = useRef<() => void>(undefined);
  const linkedLiner = useRef<HTMLAnchorElement>(null);
  const pagePreview = useRef<HTMLDivElement>(null);
  const arrangeLiner = useRef<() => void>(undefined);
  const restoreSavedFocus = useRef(false);
  const openedFrom = useRef<{ kind: 'mate' } | { kind: 'entry'; previous: Element | null }>({
    kind: 'mate',
  });
  const openingFocus = useRef<Element | null>(undefined);
  const hadBubbleFocus = useRef(false);
  const keyboardFocus = useRef(false);
  const keyboardOpened = useRef(false);
  const titleId = useId();
  const linkTitleId = useId();
  const descriptionId = useId();
  const linerDescriptionId = useId();
  const opened = phase === 'open';
  const host = siteHost(page.url);
  const manageSaving = manageSavingRevision === page.authRevision;
  const failed = status === 'checking' && !!checkFailed && !retrying;
  const checking = status === 'checking' && !failed;
  const optimistic = optimisticSave?.revision === page.revision ? optimisticSave : undefined;
  const optimisticEntry = manageOpen.entry ? optimistic?.savedAt : undefined;
  const savedLink =
    page.result.status === 'saved'
      ? { primary: page.result.primary, othersCount: page.result.others.length }
      : optimistic;
  const saved = savedLink !== undefined;
  const crossfading = linkLiner?.phase === 'crossfading';
  const hasLinkLiner = status === 'signed-in' && !!linkLiner;
  const previewLink = typeof savedLink?.primary.title === 'string' ? savedLink : undefined;
  const previewEnabled =
    status === 'signed-in' && previewLink !== undefined && previewSettings?.visible === true;
  const hasPagePreview = previewEnabled && (!linkLiner || crossfading);
  const previewSections =
    previewSettings?.visible && (previewSettings.actions || previewSettings.memo);
  const previewLinkId = previewLink?.primary.linkId ?? null;
  const previewDetailEnabled = previewEnabled && !!previewSections && available && !archived;
  const previewDetail = usePreviewLinkQuery(previewLinkId, previewDetailEnabled, page.authRevision);
  const previousPreviewPage = useRef(page);
  const previousPreviewSections = useRef(previewSections);
  const previousPhase = useRef(phase);
  const linerShown = phase === 'closed' && available && !archived;
  const formPanel = status === 'signed-in' && panel === 'save';
  const confirmPanel = status === 'signed-in' && panel === 'confirm-link';
  const managePanel = status === 'signed-in' && panel === 'manage';
  const cannotSave = status === 'signed-in' && panel === 'cannot-save';
  const options = useSaveOptionsQuery(opened && formPanel, page.authRevision);
  const { mutateAsync: save } = useSaveLinkMutation();
  const shadow = root.getRootNode() as ShadowRoot;
  const canFocusBubble = useCallback(() => {
    const active = shadow.activeElement ?? document.activeElement;
    return (
      active === body ||
      dialog.current?.contains(active) === true ||
      openingFocus.current === active ||
      (active === document.body && hadBubbleFocus.current)
    );
  }, [body, shadow]);
  const autoClosing =
    (searchOpened && search.revision !== page.revision) ||
    (status === 'signed-in' && panel === 'auth' && !manageAuthRequired) ||
    (confirmPanel && linkConfirmation?.revision !== page.revision) ||
    (managePanel && manageOpen.revision !== page.revision) ||
    (formPanel &&
      form &&
      (form.revision !== page.revision ||
        (formKind === 'page' && saved && !form.edited && !pending)));

  const handleArchivedFinished = useCallback(() => {
    setArchived(undefined);
    const expiresAt = Date.now() + linkLinerDurationMs;
    setLinkLiner((current) =>
      current?.phase === 'waiting' ? { ...current, phase: 'counting', expiresAt } : current,
    );
  }, []);

  const startArchived = useCallback(
    (revision: number) => {
      const stage = body.parentElement;
      if (
        status !== 'signed-in' ||
        !stage?.isConnected ||
        stage.hidden ||
        stage.dataset.state === 'dragging' ||
        document.fullscreenElement ||
        document.hidden
      )
        return false;
      setArchived({
        key: ++archivedKey.current,
        revision,
        reduced: matchMedia('(prefers-reduced-motion: reduce)').matches,
      });
      return true;
    },
    [body, status],
  );

  const returnEntryFocus = useCallback(
    (afterPointerDown = false) => {
      const opener = openedFrom.current;
      if (opener.kind !== 'entry' || !dialog.current?.contains(shadow.activeElement)) return;
      const previous = opener.previous;
      if (!(previous instanceof HTMLElement || previous instanceof SVGElement)) return;
      const restore = () => {
        if (previous.isConnected && previous.ownerDocument === document) {
          previous.focus({ preventScroll: true });
        }
      };
      if (afterPointerDown) {
        window.setTimeout(() => {
          if (document.activeElement === document.body) restore();
        }, 0);
      } else {
        restore();
      }
    },
    [shadow],
  );

  const handleConfirmDismiss = useCallback(() => {
    if (openedFrom.current.kind === 'entry') returnEntryFocus();
    else if (dialog.current?.contains(shadow.activeElement)) focus(body, keyboardFocus.current);
    mate.releasePressPose();
    setPhase('closing');
  }, [body, mate, returnEntryFocus, shadow]);

  const handleManageClose = useCallback(() => {
    if (!opened || getPage().revision !== page.revision) return;
    handleConfirmDismiss();
  }, [getPage, handleConfirmDismiss, opened, page.revision]);

  const handleManageSignedOut = useCallback(() => {
    if (!opened) return;
    setSearch(undefined);
    setManageAuthRequired(true);
    setManageDrafts({ revision: page.revision, authRevision: page.authRevision, links: {} });
    setPanel('auth');
    mate.setActivity(null);
    void recheck().catch(() => undefined);
  }, [mate, opened, page.authRevision, page.revision, recheck]);

  const handleManageDraftsChange: Dispatch<SetStateAction<ManageDrafts>> = useCallback(
    (change) => {
      setManageDrafts((current) => {
        if (current.revision !== page.revision || current.authRevision !== page.authRevision)
          return current;
        return typeof change === 'function' ? change(current) : change;
      });
    },
    [page.authRevision, page.revision],
  );

  const showForm = useCallback(
    (kind: FormKind, target?: SavePageInfoResult) => {
      setPanel('save');
      setFormKind(kind);
      const current = kind === 'page' ? pageForm : linkForm;
      if (
        current?.revision === page.revision &&
        (!target || isSameLink(current.target.url, target.url))
      )
        return;
      const info = target ?? readPageInfo();
      const setDraft = kind === 'page' ? setPageForm : setLinkForm;
      setDraft({
        target: info,
        revision: page.revision,
        draft: createSaveDraft(info.title),
        edited: false,
        failed: false,
      });
    },
    [linkForm, page.revision, pageForm],
  );

  const confirm = useCallback(() => {
    if (status === 'checking') setRetrying(true);
    void recheck()
      .catch(() => undefined)
      .finally(() => setRetrying(false));
  }, [recheck, status]);

  const open = useCallback(
    (input: Input, opener: 'mate' | 'entry') => {
      if (opened) return;
      handleArchivedFinished();
      setLinkLiner(undefined);
      const active = document.activeElement;
      const previous = active === shadow.host ? shadow.activeElement : active;
      openingFocus.current = previous;
      hadBubbleFocus.current = false;
      if (opener === 'mate') openedFrom.current = { kind: 'mate' };
      else if (phase !== 'closing' || !dialog.current?.contains(previous)) {
        openedFrom.current = { kind: 'entry', previous };
      }
      mate.poseForPress(true);
      keyboardFocus.current = input === 'keyboard';
      keyboardOpened.current = keyboardFocus.current;
      setPhase('open');
    },
    [handleArchivedFinished, mate, opened, phase, shadow],
  );

  const showPage = useCallback(
    (input: Input, opener: 'mate' | 'entry', entry?: ManageEntry) => {
      setSearch(undefined);
      if (status === 'signed-in' && pending?.revision === page.revision) {
        open(input, opener);
        setPanel('save');
        setFormKind(pending.formKind);
        return;
      }
      if (status === 'signed-in' && saved && isHttpUrl(location.href)) {
        if (opened && managePanel) return;
        open(input, opener);
        setPanel('manage');
        setManageOpen((current) => ({ count: current.count + 1, revision: page.revision, entry }));
        return;
      }
      open(input, opener);
      if (status !== 'signed-in') {
        setManageAuthRequired(false);
        setPanel('auth');
        confirm();
      } else if (!isHttpUrl(location.href)) {
        setPanel('cannot-save');
      } else {
        showForm('page');
      }
    },
    [confirm, managePanel, open, opened, page.revision, pending, saved, showForm, status],
  );

  if (opened && search && seenAuth !== page.authRevision && page.authSignedOut) {
    setPanel('auth');
    setManageAuthRequired(true);
  } else if (opened && autoClosing) {
    setPhase('closing');
  }
  if (manageDrafts.revision !== page.revision || manageDrafts.authRevision !== page.authRevision) {
    setManageDrafts({ revision: page.revision, authRevision: page.authRevision, links: {} });
  }
  if (manageAuthRequired && status !== 'signed-in') setManageAuthRequired(false);
  if (search && (phase === 'closed' || status !== 'signed-in' || seenAuth !== page.authRevision)) {
    setSearch(undefined);
  }
  if (phase === 'closed') {
    if (pageForm && pageForm.revision !== page.revision) setPageForm(undefined);
    if (linkForm && linkForm.revision !== page.revision) setLinkForm(undefined);
    if (linkConfirmation) setLinkConfirmation(undefined);
  }
  if (seenAuth !== page.authRevision) {
    setSeenAuth(page.authRevision);
    setPageForm(undefined);
    setLinkForm(undefined);
    setLinkLiner(undefined);
  }
  if (archived && (archived.revision !== page.revision || status !== 'signed-in')) {
    handleArchivedFinished();
  }
  if (optimisticSave && (!optimistic || page.result.status === 'saved'))
    setOptimisticSave(undefined);
  if (linkLiner && (linkLiner.revision !== page.revision || status !== 'signed-in')) {
    setLinkLiner(undefined);
  }
  if (opened && status !== 'signed-in' && panel !== 'auth') {
    setPanel('auth');
    setPageForm(undefined);
    setLinkForm(undefined);
  }

  useEffect(() => {
    const previous = previousPreviewPage.current;
    previousPreviewPage.current = page;
    const wasEnabled = previousPreviewSections.current;
    previousPreviewSections.current = previewSections;
    const before = previous.result;
    const after = page.result;
    const changed =
      previous.authRevision === page.authRevision &&
      before.status === 'saved' &&
      after.status === 'saved' &&
      before.primary.linkId === after.primary.linkId &&
      ((!after.detailChange?.local &&
        before.detailChange?.revision !== after.detailChange?.revision) ||
        before.primary.title !== after.primary.title ||
        before.primary.folderId !== after.primary.folderId ||
        before.openActions !== after.openActions);
    if (previewLinkId !== null && (changed || (wasEnabled === false && previewSections))) {
      void queryClient.invalidateQueries(
        {
          queryKey: previewLinkKey(previewLinkId, page.authRevision),
          refetchType: document.hidden ? 'none' : 'active',
        },
        { cancelRefetch: false },
      );
    }
  }, [page, previewLinkId, previewSections, queryClient]);

  useLayoutEffect(() => {
    const wasOpen = previousPhase.current === 'open';
    previousPhase.current = phase;
    if (
      !wasOpen ||
      phase !== 'closing' ||
      !managePanel ||
      !previewSections ||
      previewLinkId === null ||
      manageOpen.revision !== page.revision
    )
      return;

    const detail = queryClient.getQueryData<ManageDetailResult>([
      'manage',
      'link',
      previewLinkId,
      page.authRevision,
      manageOpen.count,
    ]);
    if (detail?.status === 'ready') {
      queryClient.setQueryData(previewLinkKey(previewLinkId, page.authRevision), {
        ...detail,
        link: { ...detail.link, actions: orderActions(detail.link.actions) },
      });
    }
  }, [
    manageOpen,
    managePanel,
    page.authRevision,
    page.revision,
    phase,
    previewLinkId,
    previewSections,
    queryClient,
  ]);

  useLayoutEffect(() => {
    body.setAttribute('aria-haspopup', 'dialog');
    body.setAttribute('aria-expanded', String(opened));
    if (status === 'signed-in' && saved) {
      body.setAttribute('aria-describedby', linerDescriptionId);
    } else {
      body.removeAttribute('aria-describedby');
    }
    body.setAttribute('tabindex', opened ? '-1' : '0');
    if (restoreSavedFocus.current) {
      restoreSavedFocus.current = false;
      if (canFocusBubble()) focus(body, keyboardOpened.current);
    }
  }, [body, canFocusBubble, linerDescriptionId, opened, saved, status]);

  useLayoutEffect(() => {
    if (
      managePanel &&
      page.result.status === 'not-saved' &&
      !optimisticEntry &&
      !manage.current?.showsMissingLink()
    ) {
      handleManageClose();
    }
  }, [handleManageClose, managePanel, optimisticEntry, page.result.status]);

  useLayoutEffect(() => {
    const elements = [linkedLiner.current, pagePreview.current].filter(
      (element) => element !== null,
    );
    const pill = archivedPill.current;
    if (!elements.length && !pill) return;
    const place = () => {
      const anchor = mate.getAnchor();
      for (const element of elements) {
        if (element === pagePreview.current) {
          if (element.dataset.shape === 'card') fitSavedPreview(element, previewMaxHeight(anchor));
          else element.style.removeProperty('max-height');
        }
        const layout = calculateLinerLayout(anchor, element.getBoundingClientRect());
        element.style.left = `${layout.x}px`;
        element.style.top = `${layout.y}px`;
        element.dataset.side = layout.side;
      }
      if (pill) {
        const layout = placeArchivedPill(anchor, pill.getBoundingClientRect().width);
        pill.style.left = `${layout.x}px`;
        pill.style.top = `${layout.y}px`;
      }
    };
    arrangeLiner.current = place;
    place();
    const resize = new ResizeObserver(place);
    for (const element of elements) resize.observe(element);
    if (pill) resize.observe(pill);
    return () => {
      arrangeLiner.current = undefined;
      resize.disconnect();
    };
  }, [
    archived,
    hasLinkLiner,
    hasPagePreview,
    mate,
    previewDetail.data,
    previewDetail.isPending,
    previewSettings,
  ]);

  useEffect(() => {
    if (!linkLiner || linkLiner.phase === 'waiting') return;
    const { phase } = linkLiner;
    if (phase === 'counting' && (linkLiner.hovered || linkLiner.focused)) return;
    const delay =
      phase === 'counting' ? Math.max(0, linkLiner.expiresAt - Date.now()) : linkLinerTransitionMs;
    const timer = window.setTimeout(() => {
      const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
      setLinkLiner((current) => {
        if (current !== linkLiner) return current;
        if (reduceMotion) return;
        if (phase === 'counting') return { ...current, phase: 'collapsing' };
        if (phase === 'collapsing' && previewEnabled) return { ...current, phase: 'crossfading' };
      });
    }, delay);
    return () => window.clearTimeout(timer);
  }, [linkLiner, previewEnabled]);

  useEffect(() => {
    if (!announcement) return;
    const timer = window.setTimeout(() => setAnnouncement(undefined), 1000);
    return () => window.clearTimeout(timer);
  }, [announcement]);

  useLayoutEffect(() => {
    if (phase === 'closing' && autoClosing) {
      if (openedFrom.current.kind === 'entry') returnEntryFocus();
      else if (dialog.current?.contains(shadow.activeElement))
        focus(body, formPanel && keyboardOpened.current);
      mate.releasePressPose();
    }
  }, [autoClosing, body, formPanel, mate, phase, returnEntryFocus, shadow]);

  useLayoutEffect(() => {
    if (optimistic) mate.setLinkLook(optimistic.primary.folderId === null ? 'no-folder' : 'folder');
  }, [mate, optimistic, page]);

  useLayoutEffect(() => {
    if (page.authRevision) mate.setActivity(null);
  }, [mate, page.authRevision]);

  const openSearch = useCallback(
    (closeOnEscape: boolean) => {
      const active = shadow.activeElement;
      openingFocus.current = active ?? document.activeElement;
      setSearch({
        count: ++searchCount.current,
        closeOnEscape,
        expanded: false,
        revision: page.revision,
        origin: {
          scrollTop: closeOnEscape ? 0 : (scrollArea.current?.scrollTop ?? 0),
          active:
            !closeOnEscape && active instanceof HTMLElement && dialog.current?.contains(active)
              ? active
              : null,
        },
      });
    },
    [page.revision, shadow],
  );

  useLayoutEffect(() => {
    function resumeLiner() {
      const expiresAt = Date.now() + linkLinerDurationMs;
      setLinkLiner((current) =>
        current?.phase === 'counting' && (current.hovered || current.focused)
          ? { ...current, hovered: false, focused: false, expiresAt }
          : current,
      );
    }

    function close(input: Input) {
      if (openedFrom.current.kind === 'entry') returnEntryFocus();
      else focus(body, input === 'keyboard');
      mate.releasePressPose();
      setPhase('closing');
    }

    const handlers: BubbleHandlers = {
      onPress(input) {
        if (!opened) {
          showPage(input, 'mate');
        } else if (failed) {
          keyboardFocus.current = input === 'keyboard';
          focus(dialog.current!, keyboardFocus.current);
          confirm();
        } else {
          close(input);
        }
      },
      canLookupEntry: () => status === 'signed-in' && !saving.current,
      onArchived(url) {
        if (phase === 'closed' && available && isSameLink(location.href, url)) {
          startArchived(page.revision);
        }
      },
      onEntry(entry) {
        const { input } = entry;
        if (entry.kind === 'page' && opened) {
          close(input);
          return;
        }
        if (saving.current && status === 'signed-in') {
          if (!opened && (entry.kind === 'page' || pending?.revision === page.revision))
            showPage(input, 'entry');
          return;
        }
        if (entry.kind === 'link' && status === 'signed-in') {
          const { target, result } = entry;
          if (
            opened &&
            confirmPanel &&
            linkConfirmation &&
            isSameLink(linkConfirmation.target.url, target.url)
          ) {
            setLinkConfirmation({ ...linkConfirmation });
            return;
          }
          setSearch(undefined);
          open(input, 'entry');
          const sameDraft =
            linkForm?.revision === page.revision && isSameLink(linkForm.target.url, target.url);
          const sameOpenForm = opened && formPanel && formKind === 'link' && sameDraft;
          if (result.status === 'saved' && !sameOpenForm) {
            if (linkForm && !sameDraft) setLinkForm(undefined);
            setLinkConfirmation({
              target,
              title: (sameDraft ? linkForm.draft.title.trim() : '') || target.title,
              result,
              revision: page.revision,
            });
            setPanel('confirm-link');
          } else {
            showForm('link', target);
          }
        } else if (!opened || (entry.kind === 'same-page' && status === 'signed-in')) {
          showPage(input, 'entry');
        }
        if (opened && status === 'signed-in' && (entry.kind === 'link' || !saved)) {
          keyboardFocus.current = input === 'keyboard';
          setEntryFocus((current) => current + 1);
        }
      },
      onSearchEntry() {
        const stage = body.parentElement;
        if (!stage || stage.hidden || document.hidden) return false;
        if (stage.dataset.state === 'dragging') return true;
        if (status !== 'signed-in') {
          showPage('keyboard', 'entry');
          return true;
        }
        keyboardFocus.current = true;
        if (dialog.current) dialog.current.dataset.keyboard = 'true';
        if (opened && searchOpened) {
          searchPanel.current?.focusInput();
          return true;
        }
        const direct = !opened || confirmPanel;
        if (direct) showPage('keyboard', 'entry');
        openSearch(direct);
        return true;
      },
      onPlacement() {
        if (document.hidden) {
          handleArchivedFinished();
          resumeLiner();
        }
        if (body.parentElement?.dataset.state !== 'dragging') setAvailable(true);
        arrange.current?.();
        arrangeLiner.current?.();
      },
      onUnavailable() {
        setAvailable(false);
        handleArchivedFinished();
        resumeLiner();
        if (!opened) return;
        returnEntryFocus();
        mate.releasePressPose();
        setPhase('closed');
      },
    };
    return connect(handlers, status !== 'checking' || !!checkFailed);
  }, [
    available,
    body,
    checkFailed,
    confirm,
    confirmPanel,
    connect,
    failed,
    formKind,
    formPanel,
    handleArchivedFinished,
    linkConfirmation,
    linkForm,
    mate,
    open,
    openSearch,
    opened,
    page.revision,
    pending,
    phase,
    returnEntryFocus,
    saved,
    searchOpened,
    showForm,
    showPage,
    startArchived,
    status,
  ]);

  useLayoutEffect(() => {
    if (!opened) return;
    const element = dialog.current!;
    const area = scrollArea.current!;
    const pointer = tail.current!;
    const controls = rail.current!;
    let anchorKey: string;
    let initial: ReturnType<typeof calculateBubbleLayout> | undefined;

    function place() {
      const anchor = mate.getAnchor();
      const key = JSON.stringify(anchor);
      if (anchorKey !== key) initial = undefined;
      anchorKey = key;
      const { viewport, stage, edge } = anchor;
      const sideRoom =
        edge === 'left'
          ? viewport.width - stage.x - stage.width - 16
          : edge === 'right'
            ? stage.x - 16
            : viewport.width - 16;
      const width = Math.min(320, searchOpened ? Math.max(0, sideRoom) : viewport.width - 16);
      element.style.width = `${width}px`;
      const viewportMaxHeight = Math.min(480, viewport.height - 16);
      let layout: ReturnType<typeof calculateBubbleLayout>;
      if (searchOpened) {
        const header = area.querySelector<HTMLElement>('.search-header')!;
        const headerHeight = header.offsetHeight + 2;
        const side = edge === 'left' || edge === 'right';
        const headerLayout = calculateBubbleLayout(anchor, headerHeight);
        const fixed = edge === 'bottom' || (side && viewport.height - headerLayout.y - 8 < 200);
        const position =
          fixed && side ? calculateBubbleLayout(anchor, viewportMaxHeight) : headerLayout;
        const room = edge === 'bottom' ? stage.y - 16 : viewport.height - position.y - 8;
        const maxHeight = Math.min(viewportMaxHeight, room);
        const contentHeight = Math.max(0, maxHeight - 2);
        area.style.maxHeight = `${contentHeight}px`;
        if (fixed || searchExpanded) {
          area.style.setProperty('--search-panel-height', `${contentHeight}px`);
        } else {
          area.style.removeProperty('--search-panel-height');
        }
        layout =
          edge === 'bottom'
            ? calculateBubbleLayout(anchor, maxHeight)
            : side
              ? {
                  ...position,
                  x: edge === 'left' ? stage.x + stage.width + 8 : stage.x - width - 8,
                  tail: headerHeight / 2,
                }
              : position;
      } else {
        area.style.removeProperty('--search-panel-height');
        area.style.maxHeight = `${viewportMaxHeight - 2}px`;
        layout = calculateBubbleLayout(anchor, area.scrollHeight + 2, initial);
        initial ??= layout;
      }
      const labels = controls.querySelectorAll<HTMLElement>('.option-rail-label');
      const panelHeight = element.offsetHeight;
      const position = calculateOptionRailLayout(
        { ...layout, width: element.offsetWidth, height: panelHeight },
        anchor,
        labels.length,
        !!controls.querySelector('.option-rail-divider'),
      );
      if (position.side === 'bottom' && position.y < layout.y + panelHeight) {
        const bottom = position.y - 8;
        const height = Math.max(0, Math.min(panelHeight, bottom - 8));
        const y = Math.max(8, bottom - height);
        const scrollHeight = `${Math.max(0, height - 2)}px`;
        area.style.maxHeight = scrollHeight;
        if (area.style.getPropertyValue('--search-panel-height')) {
          area.style.setProperty('--search-panel-height', scrollHeight);
        }
        const tail = searchOpened
          ? layout.tail
          : calculateBubbleLayout(anchor, height, { y, height }).tail;
        layout = { ...layout, y, height, tail };
      }
      element.style.left = `${layout.x}px`;
      element.style.top = `${layout.y}px`;
      element.dataset.side = anchor.edge;
      pointer.hidden = layout.tail === null;
      pointer.style.setProperty('--tail-offset', `${layout.tail ?? 0}px`);

      controls.dataset.side = position.side;
      controls.style.left = `${position.x - layout.x - element.clientLeft}px`;
      controls.style.top = `${position.y - layout.y - element.clientTop}px`;
      for (const label of labels) {
        const labelWidth = label.offsetWidth;
        label.dataset.side =
          labelWidth <= position.labelRoom
            ? position.labelSide
            : position.labelSide === 'left'
              ? 'right'
              : 'left';
      }
    }

    arrange.current = place;
    place();
    const resize = new ResizeObserver(place);
    resize.observe(area.lastElementChild!);
    resize.observe(controls);
    element.dataset.keyboard = String(keyboardFocus.current);
    const canFocus = canFocusBubble();
    openingFocus.current = undefined;
    if (!searchOpened) {
      const origin = pendingSearchReturn.current;
      pendingSearchReturn.current = null;
      if (origin) area.scrollTop = origin.scrollTop;
      const target = origin
        ? (controls.querySelector<HTMLElement>('[data-search-opener]') ??
          (origin.active?.isConnected ? origin.active : null))
        : null;
      const next = target ?? bubbleFocusTarget(element);
      if (canFocus && shadow.activeElement !== next) focus(next, keyboardFocus.current);
    }
    return () => {
      arrange.current = undefined;
      resize.disconnect();
    };
  }, [canFocusBubble, mate, opened, searchExpanded, searchOpened, shadow]);

  useLayoutEffect(() => {
    const element = dialog.current;
    const refocus = entryFocus !== focusedEntry.current;
    focusedEntry.current = entryFocus;
    if (
      !opened ||
      !element ||
      searchOpened ||
      !canFocusBubble() ||
      (!refocus && shadow.activeElement && shadow.activeElement !== element)
    )
      return;
    if (refocus) element.dataset.keyboard = String(keyboardFocus.current);
    const target = bubbleFocusTarget(element);
    if (shadow.activeElement !== target) focus(target, keyboardFocus.current);
  }, [
    canFocusBubble,
    checking,
    confirmPanel,
    entryFocus,
    formPanel,
    managePanel,
    opened,
    searchOpened,
    shadow,
  ]);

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
        (!searchOpened && element.querySelector('.save-provider-picker [aria-expanded="true"]'))
      )
        return;
      returnEntryFocus(true);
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
  }, [body, mate, opened, recheck, returnEntryFocus, searchOpened, shadow]);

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
      request.url !== (formKind === 'link' ? form.target.url : attempt.url)
    )
      return;
    saving.current = true;
    setPending({ revision: attempt.revision, formKind, kind: request.kind });
    setForm({ ...form, failed: false });

    try {
      let result = attempt.result;
      if (formKind === 'page' && result.status === 'unknown') {
        const current: UrlIndexResult | undefined = await browser.runtime
          .sendMessage({ type: urlIndexLookup, url: request.url })
          .catch(() => undefined);
        if (getPage().revision !== attempt.revision) return;
        const latest = getPage().result;
        result = latest.status === 'saved' ? latest : (current ?? latest);
      }
      if (formKind === 'page' && result.status === 'saved') {
        returnEntryFocus();
        restoreSavedFocus.current =
          openedFrom.current.kind === 'mate' && !!dialog.current?.contains(shadow.activeElement);
        mate.setLinkLook(result.primary.folderId === null ? 'no-folder' : 'folder');
        setOptimisticSave({
          revision: attempt.revision,
          primary: result.primary,
          othersCount: result.others.length,
        });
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
          const playingArchived = startArchived(attempt.revision);
          const folder = options.data?.folders.find(({ id }) => id === reply.folderId);
          const selectedFolder = {
            linkId: reply.linkId,
            title: request.title,
            folderId: reply.folderId,
            name: folder?.name ?? null,
            emoji: folder?.emoji ?? null,
            isShared: false,
          };
          returnEntryFocus();
          if (formKind === 'link') {
            if (
              openedFrom.current.kind === 'mate' &&
              dialog.current?.contains(shadow.activeElement)
            ) {
              focus(body, keyboardOpened.current);
            }
            setLinkLiner({
              revision: attempt.revision,
              title: request.title,
              folder: selectedFolder,
              expiresAt: Date.now() + linkLinerDurationMs,
              phase: playingArchived ? 'waiting' : 'counting',
            });
            setAnnouncement({
              revision: attempt.revision,
              text: describeLinkSavedLiner(request.title, selectedFolder),
            });
          } else {
            const indexedFolder =
              currentPage.result.status === 'saved'
                ? [currentPage.result.primary, ...currentPage.result.others].find(
                    ({ folderId }) => folderId === reply.folderId,
                  )
                : undefined;
            const primary = indexedFolder ?? selectedFolder;
            if (currentPage.result.status !== 'saved') {
              mate.setLinkLook(reply.folderId === null ? 'no-folder' : 'folder');
              setOptimisticSave({
                revision: attempt.revision,
                primary,
                savedAt: new Date().toISOString(),
                othersCount: 0,
              });
            }
            restoreSavedFocus.current =
              openedFrom.current.kind === 'mate' &&
              !!dialog.current?.contains(shadow.activeElement);
            if (!restoreSavedFocus.current) {
              setAnnouncement({ revision: attempt.revision, text: describeSavedLiner(primary) });
            }
          }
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

  function handleOpenLiner(linkId: number) {
    const message: SaveOpenLinkMessage = { type: saveOpenLink, linkId };
    void browser.runtime.sendMessage(message).catch(() => undefined);
  }

  function handleLinerInteraction(target: 'hovered' | 'focused', active: boolean) {
    if (active && document.hidden) return;
    const expiresAt = Date.now() + linkLinerDurationMs;
    setLinkLiner((current) => {
      if (current?.phase !== 'counting' || !!current[target] === active) return current;
      return { ...current, [target]: active, expiresAt };
    });
  }

  function handleLinkConfirm(keyboard: boolean) {
    if (!opened || !confirmPanel || !linkConfirmation) return;
    keyboardFocus.current = keyboard;
    showForm('link', linkConfirmation.target);
    setEntryFocus((current) => current + 1);
  }

  function handleSearchBack() {
    if (!search) return;
    pendingSearchReturn.current = search.origin;
    setSearch(undefined);
  }

  function handleToggleSearch() {
    if (!opened) return;
    if (search) handleSearchBack();
    else openSearch(false);
  }

  function handleOpenSettings() {
    if (!opened) return;
    void browser.runtime.sendMessage({ type: 'settings/open' }).catch(() => undefined);
    if (openedFrom.current.kind === 'entry') returnEntryFocus();
    else focus(body, keyboardFocus.current);
    mate.releasePressPose();
    setPhase('closing');
  }

  async function handleHideSite() {
    if (!host || !opened || saving.current || manageSaving || hidingSite.current) return;
    hidingSite.current = true;
    const hidden = await addHiddenSite(host);
    hidingSite.current = false;
    if (!hidden || siteHost(getPage().url) !== host) return;
    if (openedFrom.current.kind === 'entry') returnEntryFocus();
    else if (canFocusBubble()) focus(body, keyboardFocus.current);
    mate.releasePressPose();
    setPhase((current) => (current === 'open' ? 'closing' : current));
  }

  function handleOpenSearchLink({ linkId }: SearchLink) {
    if (!opened || !search || openedSearchResult.current === search.count) return;
    openedSearchResult.current = search.count;
    void requestOpenSearchLink(linkId)
      .catch(() => ({ status: 'failed' as const }))
      .then(({ status }) => {
        if (getPage().authRevision !== page.authRevision) return;
        if (status === 'failed') mate.setActivity('error');
        if (status === 'signed-out') void recheck().catch(() => undefined);
      });
    if (openedFrom.current.kind === 'entry') returnEntryFocus();
    else focus(body, keyboardFocus.current);
    mate.releasePressPose();
    setPhase('closing');
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      if (search) {
        event.preventDefault();
        if (!search.closeOnEscape) {
          keyboardFocus.current = true;
          handleSearchBack();
          return;
        }
      } else if (managePanel && manage.current?.handleEscape()) {
        event.preventDefault();
        return;
      }
      if (openedFrom.current.kind === 'entry') returnEntryFocus();
      else focus(body, true);
      mate.releasePressPose();
      setPhase('closing');
    } else if (
      confirmPanel &&
      event.target === event.currentTarget &&
      (event.key === 'Enter' || event.key === ' ')
    ) {
      event.preventDefault();
      handleLinkConfirm(true);
    } else if (event.key === 'Tab') {
      keyboardFocus.current = true;
      event.currentTarget.dataset.keyboard = 'true';
      const targets = [
        ...event.currentTarget.querySelectorAll<HTMLElement>(
          'button:not(:disabled), input:not(:disabled), textarea:not(:disabled), [href], [tabindex="0"]',
        ),
      ].filter((target) => !target.closest('[hidden], [inert]'));
      const active = shadow.activeElement;
      const listTrigger =
        active?.matches('[role="listbox"]') &&
        shadow.getElementById(active.getAttribute('aria-labelledby') ?? '');
      const index = targets.indexOf((listTrigger || active) as HTMLElement);
      const next = targets[event.shiftKey ? index - 1 : index + 1];
      if (!listTrigger && next && rail.current?.contains(active) === rail.current?.contains(next))
        return;
      event.preventDefault();
      focus(next ?? (event.shiftKey ? targets.at(-1) : targets[0]) ?? event.currentTarget, true);
    }
  }

  return (
    <ThemeProvider root={root} accent={accent}>
      {archived && (
        <ArchivedPill
          key={archived.key}
          ref={archivedPill}
          reduced={archived.reduced}
          onFinished={handleArchivedFinished}
        />
      )}
      {status === 'signed-in' && savedLink && (
        <span id={linerDescriptionId} hidden>
          {describeSavedLiner(savedLink.primary, savedLink.othersCount)}
        </span>
      )}
      {hasLinkLiner && linkLiner && (
        <SavedLiner
          ref={linkedLiner}
          surface="mate"
          folder={linkLiner.folder}
          link={linkLiner}
          shown={linerShown}
          collapsing={linkLiner.phase === 'collapsing' || crossfading}
          leaving={crossfading || (linkLiner.phase === 'collapsing' && !previewEnabled)}
          onOpen={handleOpenLiner}
          onInteraction={handleLinerInteraction}
        />
      )}
      {hasPagePreview && previewLink && previewSettings && (
        <SavedPreview
          ref={pagePreview}
          folder={previewLink.primary}
          othersCount={previewLink.othersCount}
          settings={previewSettings}
          shown={linerShown}
          tabIndex={crossfading ? -1 : undefined}
          detail={
            previewDetailEnabled && previewDetail.data?.status === 'ready'
              ? previewDetail.data.link
              : undefined
          }
          loading={previewDetailEnabled && previewDetail.isPending}
          openActions={page.result.status === 'saved' ? page.result.openActions : 0}
          authRevision={page.authRevision}
          now={previewDetail.dataUpdatedAt}
          onOpen={(input, entry) => showPage(input, 'mate', entry)}
        />
      )}
      <span className="saved-liner-description" role="status" aria-atomic="true">
        {status === 'signed-in' && announcement?.revision === page.revision && announcement.text}
      </span>
      {phase !== 'closed' && (
        <div
          ref={dialog}
          className="mate-bubble"
          data-phase={phase}
          role={!search && confirmPanel ? 'alertdialog' : 'dialog'}
          aria-modal="true"
          aria-label={search ? '링크 검색' : checking ? 'ArcaLinki 메이트' : undefined}
          aria-labelledby={
            search || checking
              ? undefined
              : managePanel
                ? manageTitleId
                : confirmPanel
                  ? `${titleId} ${linkTitleId}`
                  : titleId
          }
          aria-describedby={!search && (failed || confirmPanel) ? descriptionId : undefined}
          aria-hidden={!opened || undefined}
          inert={!opened}
          tabIndex={-1}
          onFocus={() => {
            hadBubbleFocus.current = true;
          }}
          onBlur={(event) => {
            if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) {
              hadBubbleFocus.current = false;
            }
          }}
          onKeyDown={handleKeyDown}
          onPointerDownCapture={(event) => {
            keyboardFocus.current = false;
            event.currentTarget.dataset.keyboard = 'false';
          }}
        >
          <span ref={tail} className="mate-bubble-tail" aria-hidden="true" />
          <div ref={scrollArea} className="mate-bubble-scroll">
            <div hidden={searchOpened} inert={searchOpened}>
              {formPanel && form ? (
                <SaveForm
                  key={form.target.url}
                  page={form.target}
                  target={formKind}
                  draft={form.draft}
                  options={options}
                  unknown={page.result.status === 'unknown' && !optimistic}
                  saving={
                    pending?.revision === form.revision && pending.formKind === formKind
                      ? pending.kind
                      : undefined
                  }
                  submitBlocked={!!pending}
                  failed={form.failed}
                  titleId={titleId}
                  onDraftChange={(draft) =>
                    setForm({ ...form, draft, edited: true, failed: false })
                  }
                  onSignedOut={() => void recheck().catch(() => undefined)}
                  onSubmit={(request) => void handleSave(request)}
                />
              ) : confirmPanel && linkConfirmation ? (
                <LinkConfirmPanel
                  card={dialog}
                  confirmation={linkConfirmation}
                  opened={opened}
                  titleId={titleId}
                  linkTitleId={linkTitleId}
                  descriptionId={descriptionId}
                  onConfirm={handleLinkConfirm}
                  onDismiss={handleConfirmDismiss}
                />
              ) : cannotSave ? (
                <CannotSavePanel titleId={titleId} />
              ) : managePanel ? (
                <ManagePanel
                  key={manageOpen.count}
                  ref={manage}
                  surface="bubble"
                  url={page.url}
                  authRevision={page.authRevision}
                  openCount={manageOpen.count}
                  entry={manageOpen.entry}
                  optimisticLink={
                    optimisticEntry && optimistic
                      ? { ...optimistic.primary, savedAt: optimisticEntry }
                      : undefined
                  }
                  canFocus={canFocusBubble}
                  drafts={manageDrafts}
                  onDraftsChange={handleManageDraftsChange}
                  onActivity={(activity) => {
                    if (getPage().authRevision !== page.authRevision) return;
                    setManageSavingRevision(activity === 'saving' ? page.authRevision : undefined);
                    mate.setActivity(activity);
                  }}
                  onAnnounce={(text) => {
                    if (getPage().revision === page.revision)
                      setAnnouncement({ revision: page.revision, text });
                  }}
                  onOpenLink={handleOpenLiner}
                  onClose={handleManageClose}
                  onSignedOut={handleManageSignedOut}
                />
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
            {search && (
              <SearchPanel
                key={search.count}
                ref={searchPanel}
                surface="bubble"
                authRevision={page.authRevision}
                openCount={search.count}
                canFocus={canFocusBubble}
                onBack={handleSearchBack}
                onOpen={handleOpenSearchLink}
                onSignedOut={handleManageSignedOut}
                onExpand={() => setSearch((current) => current && { ...current, expanded: true })}
              />
            )}
          </div>
          <OptionRail
            ref={rail}
            variant="bubble"
            searchPressed={searchOpened}
            hideSiteDisabled={!!pending || manageSaving}
            onSearch={status === 'signed-in' ? handleToggleSearch : undefined}
            onSettings={handleOpenSettings}
            onHideSite={host ? () => void handleHideSite() : undefined}
            onClose={handleConfirmDismiss}
          />
        </div>
      )}
    </ThemeProvider>
  );
}

export function mountMateBubble(container: HTMLElement, mate: Mate) {
  const style = document.createElement('style');
  style.textContent =
    panelCss +
    bubbleCss +
    saveCss +
    confirmCss +
    linerCss +
    previewCss +
    manageCss +
    manageActionsCss +
    archivedCss +
    searchCss +
    railCss;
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
  const entryConnected = Promise.withResolvers<void>();
  const entryReady = Promise.withResolvers<void>();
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
  function connect(next: BubbleHandlers, ready: boolean) {
    handlers = next;
    entryConnected.resolve();
    if (ready) entryReady.resolve();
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
        connect={connect}
        getPage={() => page}
        subscribeToPage={subscribeToPage}
      />
    </QueryProvider>,
  );
  return {
    whenEntryConnected: () => entryConnected.promise,
    whenEntryReady: () => entryReady.promise,
    handlePress: (input: Input) => handlers?.onPress(input),
    handleEntry: (entry: Entry) => handlers?.onEntry(entry),
    handleSearchEntry: () => handlers?.onSearchEntry() ?? false,
    canLookupEntry: () => handlers?.canLookupEntry(),
    handleArchived: (url: string) => handlers?.onArchived(url),
    handlePlacement: () => handlers?.onPlacement(),
    handleUnavailable: () => handlers?.onUnavailable(),
    handleLinkResult: (result: UrlIndexResult) => updatePage({ ...page, result }),
    handlePageChange: (url: string, sameLink: boolean) =>
      updatePage({
        ...page,
        url,
        result: sameLink ? page.result : { status: 'unknown' },
        revision: page.revision + 1,
      }),
    handleAuthChange: (authSignedOut: boolean) =>
      updatePage({
        ...page,
        result: { status: 'unknown' },
        revision: page.revision + 1,
        authRevision: page.authRevision + 1,
        authSignedOut,
      }),
    dispose() {
      entryConnected.resolve();
      entryReady.resolve();
      inputEvents.abort();
      app.unmount();
      page = { ...page, revision: page.revision + 1, authRevision: page.authRevision + 1 };
    },
  };
}
