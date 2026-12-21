import { useMutationState, useQueryClient } from '@tanstack/react-query';
import { AlarmClock, Check, CircleAlert, Clock, Repeat, SquareCheck, Users } from 'lucide-react';
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  type Ref,
} from 'react';
import { requestCompleteAction } from '@/features/manage/client/manage-client';
import type { ManageEntry } from '@/features/manage/manage-route';
import type {
  ManageCompleteActionRequest,
  ManageDetailResult,
  ManageLink,
  ManageAction,
} from '@/features/manage/messages';
import { formatActionSchedule } from '@/features/manage/action-drafts';
import { useCompleteActionMutation } from '@/features/manage/use-complete-action-mutation';
import type { SavedFolder } from '@/features/url-index/messages';
import { previewTitle, shortenMemo, summarizeActions } from './preview-content';
import { fitPreviewList } from './preview-layout';
import type { PreviewSettings } from './preview-settings';
import { previewLinkKey } from './use-preview-link-query';

interface SavedPreviewProps {
  ref?: Ref<HTMLDivElement>;
  folder: SavedFolder;
  othersCount: number;
  settings: PreviewSettings;
  shown: boolean;
  inert?: boolean;
  tabIndex?: number;
  detail?: ManageLink;
  loading?: boolean;
  openActions?: number;
  authRevision: number;
  now: number;
  onOpen: (input: 'pointer' | 'keyboard', entry: ManageEntry) => void;
}

const listMaxHeight = 160;
const scrollKeys = 'ArrowUp ArrowDown PageUp PageDown Home End';

function markScroll(scroll: HTMLElement) {
  scroll.toggleAttribute('data-more-above', scroll.scrollTop > 0);
  scroll.toggleAttribute(
    'data-more-below',
    scroll.scrollTop + scroll.clientHeight < scroll.scrollHeight - 1,
  );
}

export function fitSavedPreview(card: HTMLElement, maxHeight: number) {
  const list = card.querySelector<HTMLElement>('.saved-preview-scroll[data-kind="actions"]');
  const memo = card.querySelector<HTMLElement>('.saved-preview-scroll[data-kind="memo"]');
  const skeleton = card.querySelector<HTMLElement>('.saved-preview-skeletons');
  const listTop = list?.scrollTop ?? 0;
  const memoTop = memo?.scrollTop ?? 0;
  card.style.maxHeight = 'none';
  memo?.style.removeProperty('max-height');
  skeleton?.style.removeProperty('max-height');

  if (list) {
    fitPreviewList(list, listMaxHeight);
    const overflow = card.offsetHeight - maxHeight;
    if (overflow > 0) fitPreviewList(list, list.offsetHeight - overflow);
  } else if (skeleton && card.offsetHeight > maxHeight) {
    skeleton.style.maxHeight = `${Math.max(24, maxHeight - card.offsetHeight + skeleton.offsetHeight)}px`;
  }

  const overflow = card.offsetHeight - maxHeight;
  if (memo && overflow > 0) {
    const lines = Math.max(1, Math.floor((memo.offsetHeight - overflow - 2 - 10) / 16));
    memo.style.maxHeight = `${2 + lines * 16 + 10}px`;
  }
  card.style.maxHeight = `${maxHeight}px`;
  if (list) {
    list.scrollTop = listTop;
    markScroll(list);
  }
  if (memo) {
    memo.scrollTop = memoTop;
    markScroll(memo);
  }
}

interface PreviewSectionProps {
  kind: 'actions' | 'memo';
  label: string;
  loading: boolean;
  scroll?: boolean;
  tabIndex?: number;
  onOpen: SavedPreviewProps['onOpen'];
  children: ReactNode;
}

function PreviewSection({
  kind,
  label,
  loading,
  scroll,
  tabIndex,
  onOpen,
  children,
}: PreviewSectionProps) {
  const area = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const element = area.current;
    if (!element) return;
    const resize = new ResizeObserver(() => {
      const card = element.closest<HTMLElement>('.saved-preview');
      const maxHeight = Number.parseFloat(card?.style.maxHeight ?? '');
      if (card && Number.isFinite(maxHeight)) fitSavedPreview(card, maxHeight);
      else markScroll(element);
    });
    resize.observe(element);
    for (const content of element.children) resize.observe(content);
    return () => resize.disconnect();
  }, [children, scroll]);

  function handleOpen(event: MouseEvent<HTMLElement>) {
    if (event.isTrusted) onOpen(event.detail === 0 ? 'keyboard' : 'pointer', kind);
  }

  function handleScrollClick(event: MouseEvent<HTMLDivElement>) {
    if (event.target instanceof Element && event.target.closest('.saved-preview-check')) return;
    handleOpen(event);
  }

  function handleScrollKey(event: KeyboardEvent<HTMLButtonElement>) {
    const element = area.current;
    if (!element || !event.isTrusted) return;
    const line = kind === 'actions' ? 24 : 16;
    const page = Math.max(0, element.clientHeight - line);
    switch (event.key) {
      case 'ArrowUp':
        element.scrollTop -= line;
        break;
      case 'ArrowDown':
        element.scrollTop += line;
        break;
      case 'PageUp':
        element.scrollTop -= page;
        break;
      case 'PageDown':
        element.scrollTop += page;
        break;
      case 'Home':
        element.scrollTop = 0;
        break;
      case 'End':
        element.scrollTop = element.scrollHeight;
        break;
      default:
        return;
    }
    event.preventDefault();
    event.stopPropagation();
  }

  return (
    <>
      <div className="saved-preview-divider" aria-hidden="true" />
      <div
        className="saved-preview-section"
        data-kind={kind}
        data-checks={(scroll && kind === 'actions') || undefined}
      >
        {!loading && (
          <button
            type="button"
            className="saved-preview-open"
            aria-label={label}
            aria-haspopup="dialog"
            aria-keyshortcuts={scroll ? scrollKeys : undefined}
            tabIndex={tabIndex}
            onClick={handleOpen}
            onKeyDown={scroll ? handleScrollKey : undefined}
          />
        )}
        {scroll ? (
          <div
            ref={area}
            className="saved-preview-scroll"
            data-kind={kind}
            role={kind === 'actions' ? 'list' : undefined}
            tabIndex={-1}
            onClick={handleScrollClick}
            onScroll={(event) => markScroll(event.currentTarget)}
          >
            {children}
          </div>
        ) : (
          children
        )}
      </div>
    </>
  );
}

function PreviewActions({
  link,
  full,
  authRevision,
  now,
  tabIndex,
}: {
  link: ManageLink;
  full: boolean;
  authRevision: number;
  now: number;
  tabIndex?: number;
}) {
  const queryClient = useQueryClient();
  const { mutateAsync: complete } = useCompleteActionMutation();
  const [failures, setFailures] = useState<number[]>([]);
  const timers = useRef(new Map<number, number>());
  const mounted = useRef(false);
  const checks = useMutationState({
    filters: {
      status: 'pending',
      predicate: ({ options, state }) =>
        options.mutationFn === requestCompleteAction &&
        (state.variables as ManageCompleteActionRequest).linkId === link.id,
    },
    select: ({ state }) => state.variables as ManageCompleteActionRequest,
  });

  useEffect(() => {
    mounted.current = true;
    const activeTimers = timers.current;
    return () => {
      mounted.current = false;
      for (const timer of activeTimers.values()) window.clearTimeout(timer);
      activeTimers.clear();
    };
  }, []);

  async function handleComplete(event: MouseEvent<HTMLButtonElement>, action: ManageAction) {
    if (
      !event.isTrusted ||
      !link.isOwner ||
      queryClient.isMutating({
        predicate: ({ options, state }) =>
          options.mutationFn === requestCompleteAction &&
          (state.variables as ManageCompleteActionRequest).actionId === action.id,
      })
    )
      return;

    window.clearTimeout(timers.current.get(action.id));
    timers.current.delete(action.id);
    setFailures((current) => current.filter((id) => id !== action.id));
    const result = await complete({
      linkId: link.id,
      actionId: action.id,
      isCompleted: !action.completedAt,
    }).catch(() => ({ status: 'failed' as const }));

    if (result.status === 'saved') {
      queryClient.setQueriesData<ManageDetailResult>(
        { queryKey: ['manage', 'link', link.id, authRevision] },
        (current) =>
          current?.status === 'ready'
            ? {
                ...current,
                link: {
                  ...current.link,
                  actions: current.link.actions.map((item) =>
                    item.id === action.id ? { ...item, completedAt: result.completedAt } : item,
                  ),
                },
              }
            : current,
      );
    } else if (result.status === 'not-found') {
      void queryClient.invalidateQueries({ queryKey: previewLinkKey(link.id, authRevision) });
    } else if (result.status !== 'signed-out' && mounted.current) {
      setFailures((current) => [...current, action.id]);
      timers.current.set(
        action.id,
        window.setTimeout(() => {
          timers.current.delete(action.id);
          setFailures((current) => current.filter((id) => id !== action.id));
        }, 3000),
      );
    }
  }

  return link.actions.map((action) => {
    const pending = checks.find(({ actionId }) => actionId === action.id);
    const completed = pending?.isCompleted ?? Boolean(action.completedAt);
    const schedule = full
      ? formatActionSchedule(
          {
            ...action,
            completedAt: completed ? (action.completedAt ?? new Date(now).toISOString()) : null,
          },
          now,
        )
      : undefined;
    return (
      <div
        className="saved-preview-action"
        role="listitem"
        data-completed={completed}
        key={action.id}
      >
        <button
          type="button"
          className="saved-preview-check"
          role="checkbox"
          aria-label={action.title}
          aria-checked={completed}
          disabled={!link.isOwner}
          tabIndex={tabIndex}
          onClick={(event) => void handleComplete(event, action)}
        >
          <span className="saved-preview-box" aria-hidden="true">
            {completed && <Check />}
          </span>
        </button>
        <div className="saved-preview-action-text">
          <span className="saved-preview-action-title" dir="auto">
            {action.title}
          </span>
          {failures.includes(action.id) ? (
            <span className="saved-preview-alert" role="alert">
              완료 표시를 바꾸지 못했어요
            </span>
          ) : (
            schedule && (
              <span className="saved-preview-schedule" data-overdue={schedule.overdue}>
                {schedule.repeat ? <Repeat aria-hidden="true" /> : <Clock aria-hidden="true" />}
                <span className="saved-preview-schedule-label">{schedule.label}</span>
                {schedule.overdue && <span className="saved-preview-late"> (지남)</span>}
              </span>
            )
          )}
        </div>
      </div>
    );
  });
}

export function SavedPreview({
  ref,
  folder,
  othersCount,
  settings,
  shown,
  inert = false,
  tabIndex,
  detail,
  loading = false,
  openActions = 0,
  authRevision,
  now,
  onOpen,
}: SavedPreviewProps) {
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const showFolder =
    settings.folderStyle === 'always' ||
    (settings.folderStyle === 'hover' && shown && (hovered || focused));
  const summary =
    settings.actions && settings.actionsStyle === 'summary' && detail
      ? summarizeActions(detail.actions, now)
      : null;
  const showActions = settings.actions && (loading || !!detail?.actions.length);
  const memo = settings.memo && detail?.memo?.trim() ? detail.memo : null;
  const showMemo = settings.memo && (loading || memo !== null);
  const shape = showActions || showMemo ? 'card' : settings.title || showFolder ? 'line' : 'dot';
  const folderName = folder.name ?? '미분류';
  const more = othersCount > 0 ? `외 ${othersCount}개` : '';
  const description = [
    '저장됨',
    folder.title,
    (showFolder || settings.folderStyle === 'off') &&
      `${folder.isShared ? '공유 폴더 ' : ''}${folderName}`,
    (showFolder || settings.folderStyle === 'off') && more,
  ]
    .filter(Boolean)
    .join(', ');

  function handleOpen(event: MouseEvent<HTMLButtonElement>) {
    if (event.isTrusted) onOpen(event.detail === 0 ? 'keyboard' : 'pointer', 'info');
  }

  return (
    <div
      ref={ref}
      className="saved-preview"
      data-surface="mate"
      data-shape={shape}
      data-shown={shown}
      inert={inert || !shown}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false);
      }}
    >
      <button
        type="button"
        className="saved-preview-head"
        aria-label={description}
        aria-haspopup="dialog"
        tabIndex={tabIndex}
        onClick={handleOpen}
      >
        <span className="saved-preview-dot" aria-hidden="true" />
        {settings.title && (
          <span className="saved-preview-title" dir="auto">
            {shape === 'card' ? folder.title : previewTitle(folder.title)}
          </span>
        )}
        {showFolder && (
          <>
            {settings.folderStyle === 'always' ? (
              <span className="saved-preview-emoji" aria-hidden="true">
                {folder.emoji ?? (folder.folderId === null ? '🗂️' : '📁')}
              </span>
            ) : (
              settings.title && <span aria-hidden="true">·</span>
            )}
            {folder.isShared && <Users className="saved-preview-shared" aria-hidden="true" />}
            <span className="saved-preview-name" dir="auto">
              {folderName}
            </span>
            {more && <span className="saved-preview-more">{more}</span>}
          </>
        )}
      </button>
      {showActions && (
        <PreviewSection
          kind="actions"
          label={summary ? `액션 보기, ${summary.label}` : '액션 보기'}
          loading={loading}
          scroll={!loading && settings.actionsStyle !== 'summary'}
          tabIndex={tabIndex}
          onOpen={onOpen}
        >
          {loading ? (
            settings.actionsStyle === 'summary' ? (
              <span className="saved-preview-skeleton" aria-hidden="true" />
            ) : (
              <div className="saved-preview-skeletons" aria-hidden="true">
                {Array.from(
                  {
                    length: Math.min(
                      Math.max(openActions, 1),
                      Math.ceil(listMaxHeight / (settings.actionsStyle === 'full' ? 38 : 24)),
                    ),
                  },
                  (_, index) => (
                    <div
                      className="saved-preview-skeleton-row"
                      data-full={settings.actionsStyle === 'full'}
                      key={index}
                    >
                      <span className="saved-preview-skeleton" />
                      {settings.actionsStyle === 'full' && (
                        <span className="saved-preview-skeleton" />
                      )}
                    </div>
                  ),
                )}
              </div>
            )
          ) : summary ? (
            <div className="saved-preview-summary" aria-hidden="true">
              {summary.normal > 0 && (
                <span data-count="normal">
                  <SquareCheck />
                  {summary.normal}
                </span>
              )}
              {summary.dueSoon > 0 && (
                <span data-count="soon">
                  <AlarmClock />
                  {summary.dueSoon}
                </span>
              )}
              {summary.overdue > 0 && (
                <span data-count="overdue">
                  <CircleAlert />
                  {summary.overdue}
                </span>
              )}
              {summary.allDone && (
                <span data-count="done">
                  <Check />
                  모두 완료
                </span>
              )}
            </div>
          ) : (
            detail && (
              <PreviewActions
                key={detail.id}
                link={detail}
                full={settings.actionsStyle === 'full'}
                authRevision={authRevision}
                now={now}
                tabIndex={tabIndex}
              />
            )
          )}
        </PreviewSection>
      )}
      {showMemo && (
        <PreviewSection
          kind="memo"
          label="메모 보기"
          loading={loading}
          scroll={!loading && settings.memoStyle === 'full'}
          tabIndex={tabIndex}
          onOpen={onOpen}
        >
          {loading ? (
            <span className="saved-preview-skeleton" aria-hidden="true" />
          ) : (
            memo && (
              <p
                className="saved-preview-memo"
                data-full={settings.memoStyle === 'full'}
                dir="auto"
              >
                {settings.memoStyle === 'full' ? memo : shortenMemo(memo)}
              </p>
            )
          )}
        </PreviewSection>
      )}
    </div>
  );
}
