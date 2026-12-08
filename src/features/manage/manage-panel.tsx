import { useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, ExternalLink, Lock, Users } from 'lucide-react';
import {
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type Dispatch,
  type ReactNode,
  type Ref,
  type SetStateAction,
} from 'react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { SearchButton } from '@/features/search/search-button';
import type { SavedFolder } from '@/features/url-index/messages';
import { ManageActions, type ManageActionsHandle } from './manage-actions';
import { ManageDelete } from './manage-delete';
import { clearDraft, hasDraft, reconcileDrafts, type ManageDrafts } from './manage-drafts';
import { ManageInfo } from './manage-info';
import { ManageMemo } from './manage-memo';
import {
  back,
  initialStack,
  pickLink,
  push,
  rootOf,
  type ManageEntry,
  type ManageStack,
} from './manage-route';
import type { ManageDetailResult, ManageLink, ManageLinkEntry } from './messages';
import { useManageLinkQuery } from './use-manage-link-query';
import { useManageLinksQuery } from './use-manage-links-query';

export const manageTitleId = 'manage-panel-title';

export interface ManagePanelHandle {
  handleEscape: () => boolean;
  showsMissingLink: () => boolean;
}

interface ManagePanelProps {
  ref?: Ref<ManagePanelHandle>;
  surface: 'bubble' | 'popup';
  url: string;
  authRevision: number;
  openCount: number;
  entry?: ManageEntry;
  optimisticLink?: SavedFolder & Pick<ManageLinkEntry, 'savedAt'>;
  drafts: ManageDrafts;
  onDraftsChange: Dispatch<SetStateAction<ManageDrafts>>;
  onActivity: (activity: 'saving' | 'archive_success' | 'error' | null) => void;
  onAnnounce: (text: string) => void;
  onOpenLink: (linkId: number) => void;
  onClose: () => void;
  onSignedOut: () => void;
  onSearch?: () => void;
  searchShortcut?: string;
  portrait?: ReactNode;
}

export interface ManageLeafProps extends Pick<
  ManagePanelProps,
  'drafts' | 'onDraftsChange' | 'onActivity' | 'onAnnounce' | 'onSignedOut' | 'onClose'
> {
  linkId: number;
  link: ManageLink;
  readOnly: boolean;
  updateLink: (next: ManageLink) => void;
  onMissing: () => void;
  onBack: () => void;
}

const screenTitles = {
  info: '저장된 링크 정보',
  actions: '액션',
  memo: '메모',
  delete: '링크 삭제',
};

const menuScreens = ['info', 'actions', 'memo', 'delete'] as const;

function folderLabel(name: string | null, emoji: string | null) {
  return name ? [emoji, name].filter(Boolean).join(' ') : '🗂️ 미분류';
}

export function ManagePanel({
  ref,
  surface,
  url,
  authRevision,
  openCount,
  entry: initialEntry,
  optimisticLink,
  drafts,
  onDraftsChange,
  onActivity,
  onAnnounce,
  onOpenLink,
  onClose,
  onSignedOut,
  onSearch,
  searchShortcut,
  portrait,
}: ManagePanelProps) {
  const root = useRef<HTMLElement>(null);
  const actions = useRef<ManageActionsHandle>(null);
  const queryClient = useQueryClient();
  const [stack, setStack] = useState<ManageStack>();
  const [returnTo, setReturnTo] = useState<string>();
  const [openedAt] = useState(Date.now);
  const entries = useManageLinksQuery(url, true, authRevision, openCount);
  const indexedLinks = entries.data?.status === 'ready' ? entries.data.links : undefined;
  const links =
    indexedLinks?.length || !entries.isSuccess || !optimisticLink ? indexedLinks : [optimisticLink];
  const route = stack?.at(-1);
  const isRoot = route === rootOf(stack ?? []);
  const screen = route?.screen;
  const leaf = screen && screen !== 'picker' && screen !== 'menu';
  const linkId = route && 'linkId' in route ? route.linkId : null;
  const indexed = links?.find((entry) => entry.linkId === linkId);
  const detail = useManageLinkQuery(linkId, linkId !== null, authRevision, openCount);
  const link = detail.data?.status === 'ready' ? detail.data.link : undefined;
  const missing = detail.data?.status === 'not-found';
  const signedOut = detail.data?.status === 'signed-out';
  const loading = linkId !== null && (detail.isPending || detail.isFetching);
  const failed = !loading && (detail.isError || detail.data?.status === 'failed');
  const readOnly = link?.isOwner === false;
  const leafReady = !!(leaf && link);
  const hostname = new URL(link?.url ?? url).hostname;
  const folder = link
    ? folderLabel(link.folderName, link.folderEmoji)
    : folderLabel(indexed?.name ?? null, indexed?.emoji ?? null);
  const backFocus = missing || failed || (leaf && readOnly);
  const resolvedDrafts = link ? reconcileDrafts(drafts, link) : drafts;

  if (!stack && (entries.isSuccess || entries.isError)) {
    setStack(initialStack(links ?? [], initialEntry));
  }

  useEffect(() => {
    if (stack?.length === 0) onClose();
    if (signedOut) onSignedOut();
  }, [onClose, onSignedOut, signedOut, stack]);

  useEffect(() => {
    if (link) onDraftsChange((current) => reconcileDrafts(current, link));
    else if (missing && linkId !== null) onDraftsChange((current) => clearDraft(current, linkId));
  }, [link, linkId, missing, onDraftsChange]);

  function handleBack() {
    if (!route || !stack || isRoot) return;
    setReturnTo(route.screen === 'menu' ? String(route.linkId) : route.screen);
    setStack(back(stack));
  }

  useImperativeHandle(ref, () => ({
    handleEscape() {
      if (actions.current?.handleEscape()) return true;
      if (isRoot) return false;
      handleBack();
      return true;
    },
    showsMissingLink: () => missing,
  }));

  useLayoutEffect(() => {
    const element = root.current;
    if (!element || !route || signedOut) return;
    const opener =
      returnTo &&
      element.querySelector<HTMLElement>(`[data-manage-opener="${returnTo}"]:not(:disabled)`);
    const target =
      (opener || null) ??
      (backFocus ? element.querySelector<HTMLElement>('[data-manage-back]') : null) ??
      element.querySelector<HTMLElement>('[data-manage-focus]') ??
      element.querySelector<HTMLElement>('button:not(:disabled)') ??
      element;
    const bubble = element.closest<HTMLElement>('.mate-bubble');
    const options = { preventScroll: true, focusVisible: bubble?.dataset.keyboard !== 'false' };
    if (bubble) {
      const scroll = bubble.querySelector('.mate-bubble-scroll');
      if (scroll) scroll.scrollTop = 0;
    }
    target.focus(options);
  }, [backFocus, leafReady, returnTo, route, signedOut]);

  const pickerRows =
    screen === 'picker'
      ? (links?.map((entry) => {
          const savedAt = new Date(entry.savedAt);
          const date = savedAt.toLocaleDateString('en-CA');
          return { entry, savedAt, date };
        }) ?? [])
      : [];
  const title =
    screen === 'picker'
      ? `유사한 링크가 ${pickerRows.length}개 있어요.`
      : screen && screen !== 'menu'
        ? screen === 'delete'
          ? '링크를 삭제할까요?'
          : screenTitles[screen]
        : (link?.title ??
          (indexed === optimisticLink ? optimisticLink?.title : undefined) ??
          hostname);
  const subtitle = leaf && link ? `${folder} · ${link.title}` : hostname;
  const incomplete = link?.todos.filter(({ completedAt }) => !completedAt).length ?? 0;
  const memo = Array.from(link?.memo?.split(/\r?\n/, 1)[0] ?? '');
  const summaries: Record<ManageEntry, string> = {
    info: folder,
    actions: link ? (incomplete ? `미완료 ${incomplete}개` : '—') : '',
    memo: link
      ? memo.length
        ? `${memo.slice(0, 15).join('')}${memo.length > 15 ? '…' : ''}`
        : '—'
      : '',
  };
  const detailFailure = failed && (
    <div className="manage-failure">
      <p>링크 상세를 불러오지 못했어요</p>
      <Button size="xs" variant="outline" onClick={() => void detail.refetch()}>
        다시 시도
      </Button>
    </div>
  );
  let leafProps: ManageLeafProps | undefined;
  if (leaf && link && linkId !== null) {
    const detailKey = ['manage', 'link', linkId, authRevision, openCount];
    leafProps = {
      linkId,
      link,
      readOnly,
      drafts: resolvedDrafts,
      onDraftsChange,
      onActivity,
      onAnnounce,
      updateLink: (next) =>
        queryClient.setQueryData<ManageDetailResult>(detailKey, (current) =>
          current?.status === 'ready' ? { status: 'ready', link: next } : current,
        ),
      onMissing: () => {
        onDraftsChange((current) => clearDraft(current, linkId));
        queryClient.setQueryData<ManageDetailResult>(detailKey, (current) =>
          current ? { status: 'not-found' } : current,
        );
      },
      onClose,
      onSignedOut,
      onBack: handleBack,
    };
  }

  return (
    <section ref={root} className="manage-panel" tabIndex={-1} data-surface={surface}>
      <header className="manage-header" data-root={isRoot}>
        {!isRoot && (
          <Button
            size="icon"
            variant="ghost"
            className="manage-back"
            data-manage-back
            aria-label="뒤로"
            onClick={handleBack}
          >
            <ChevronLeft aria-hidden="true" />
          </Button>
        )}
        {isRoot && portrait}
        <div className="manage-heading">
          <h2 id={manageTitleId} dir="auto">
            {loading && screen === 'menu' ? (
              <>
                <span className="sr-only">{title}</span>
                <Skeleton className="manage-title-skeleton" />
              </>
            ) : (
              title
            )}
          </h2>
          <p dir="auto">{subtitle}</p>
        </div>
        {onSearch && isRoot && screen && !signedOut && (
          <SearchButton onClick={onSearch} shortcut={searchShortcut} />
        )}
        {linkId !== null && screen !== 'delete' && !missing && !signedOut && (
          <Button
            size="xs"
            variant="ghost"
            className="manage-open"
            aria-label="ALink에서 열기"
            onClick={() => onOpenLink(linkId)}
          >
            ALink <ExternalLink aria-hidden="true" />
          </Button>
        )}
      </header>

      {screen === 'picker' && (
        <div className="manage-list">
          {pickerRows.map(({ entry, date, savedAt }, index) => {
            const sameDay = pickerRows.some(
              (other) =>
                other.entry !== entry &&
                other.entry.folderId === entry.folderId &&
                other.date === date,
            );
            return (
              <button
                key={entry.linkId}
                type="button"
                className="manage-row"
                data-manage-focus={index === 0 ? '' : undefined}
                data-manage-opener={entry.linkId}
                onClick={() => {
                  setReturnTo(undefined);
                  setStack((current) => pickLink(current ?? [], entry.linkId, initialEntry));
                }}
              >
                <span className="manage-emoji" aria-hidden="true">
                  {entry.name ? entry.emoji : '🗂️'}
                </span>
                <span className="manage-folder-name" dir="auto">
                  {entry.name ?? '미분류'}
                </span>
                {entry.isShared && <Users className="manage-shared" size={14} aria-hidden="true" />}
                <time className="manage-date" dateTime={entry.savedAt}>
                  {date.slice(5).replace('-', '.')}
                  {sameDay &&
                    ` ${savedAt.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`}
                </time>
                <ChevronRight size={16} aria-hidden="true" />
              </button>
            );
          })}
        </div>
      )}

      {screen === 'menu' && linkId !== null && !missing && !signedOut && (
        <div className="manage-list">
          {readOnly && (
            <p className="manage-read-only">
              <Lock size={14} aria-hidden="true" />
              읽기만 할 수 있는 링크예요
            </p>
          )}
          {detailFailure}
          {menuScreens.map((item, index) => (
            <button
              key={item}
              type="button"
              className="manage-row"
              data-manage-focus={index === 0 ? '' : undefined}
              data-manage-opener={item}
              disabled={item === 'delete' && readOnly}
              onClick={() => {
                setReturnTo(undefined);
                setStack((current) => push(current ?? [], { screen: item, linkId }));
              }}
            >
              <span className="manage-row-label">{screenTitles[item]}</span>
              <span className="manage-summary" dir="auto">
                {item !== 'delete' &&
                  (loading ? (
                    <Skeleton className="manage-summary-skeleton" />
                  ) : (
                    <>
                      {hasDraft(resolvedDrafts, linkId, item) && (
                        <strong>저장 전{summaries[item] && ' · '}</strong>
                      )}
                      {summaries[item]}
                    </>
                  ))}
              </span>
              {item === 'delete' && readOnly ? (
                <Lock size={14} aria-hidden="true" />
              ) : (
                <ChevronRight size={16} aria-hidden="true" />
              )}
            </button>
          ))}
        </div>
      )}

      {missing && (
        <div className="manage-body">
          <p>찾으시는 링크가 없어요</p>
        </div>
      )}
      {leaf && detailFailure && <div className="manage-body">{detailFailure}</div>}
      {leaf && loading && (
        <div className="manage-body">
          <Skeleton className="manage-title-skeleton" />
        </div>
      )}
      {leafProps && screen === 'info' && (
        <ManageInfo {...leafProps} hostname={hostname} folder={folder} />
      )}
      {leafProps && screen === 'actions' && (
        <ManageActions {...leafProps} ref={actions} now={openedAt} />
      )}
      {leafProps && screen === 'memo' && <ManageMemo {...leafProps} />}
      {leafProps && screen === 'delete' && <ManageDelete {...leafProps} />}
    </section>
  );
}
