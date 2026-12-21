import { Check, ChevronDown, CircleAlert, Link, LoaderCircle, Save, Sparkles } from 'lucide-react';
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { Button } from '@/components/ui/button';
import { FolderSelect, type FolderCreateResult } from '@/components/ui/folder-select';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import {
  saveLink,
  type SaveLinkRequest,
  type SavePageInfoResult,
  type SaveProvider,
} from './messages';
import { ProviderLogo } from './provider-logo';
import { useCreateFolderMutation } from './use-create-folder-mutation';
import { useSaveDefaults } from './use-save-defaults';
import type { useSaveOptionsQuery } from './use-save-options-query';

const linkLabel = '링크,';

export interface SaveDraft {
  title: string;
  folderId: number | null;
  providerKey: string | null;
  generateAction: boolean | null;
  memo: string;
  actionTitle: string;
  memoOpen: boolean;
}

export function createSaveDraft(title: string): SaveDraft {
  return {
    title,
    folderId: null,
    providerKey: null,
    generateAction: null,
    memo: '',
    actionTitle: '',
    memoOpen: false,
  };
}

interface SaveFormProps {
  page: SavePageInfoResult;
  target?: 'page' | 'link';
  draft: SaveDraft;
  options: ReturnType<typeof useSaveOptionsQuery>;
  unknown: boolean;
  saving?: SaveLinkRequest['kind'];
  submitBlocked?: boolean;
  failed: boolean;
  portrait?: ReactNode;
  titleId?: string;
  onDraftChange: (draft: SaveDraft) => void;
  onSignedOut: () => void;
  onSubmit: (request: SaveLinkRequest) => void;
}

interface ProviderPickerProps {
  providers: SaveProvider[];
  defaultProvider?: SaveProvider;
  selected?: SaveProvider;
  loading: boolean;
  disabled: boolean;
  onChange: (provider: SaveProvider) => void;
}

function ProviderPicker({
  providers,
  defaultProvider,
  selected,
  loading,
  disabled,
  onChange,
}: ProviderPickerProps) {
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const popover = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const listId = useId();
  const triggerId = useId();
  const noticeId = useId();
  const [active, setActive] = useState<number | null>(null);
  const open = active !== null && providers.length > 0 && !disabled && !loading;
  const selectedIndex = Math.max(
    0,
    providers.findIndex((provider) => provider === selected),
  );
  const name = loading ? '불러오는 중' : selected?.label;

  useLayoutEffect(() => {
    if (open) list.current?.focus({ preventScroll: true });
  }, [open]);

  useEffect(() => {
    if (!open || active === null) return;
    const element = popover.current;
    const option = list.current?.children[active];
    if (!element || !option) return;
    const bounds = element.getBoundingClientRect();
    const row = option.getBoundingClientRect();
    if (row.bottom > bounds.bottom) element.scrollTop += row.bottom - bounds.bottom;
    else if (row.top < bounds.top) element.scrollTop += row.top - bounds.top;
  }, [active, open]);

  useEffect(() => {
    const element = root.current;
    if (!open || !element) return;
    const tree = element.getRootNode();
    const insideClicks = new WeakSet<Event>();
    function handleShadowPress(event: Event) {
      if (event.composedPath().includes(element!)) insideClicks.add(event);
    }
    function handleOutsidePress(event: Event) {
      if (!insideClicks.has(event) && !event.composedPath().includes(element!)) setActive(null);
    }
    if (tree !== document) tree.addEventListener('pointerdown', handleShadowPress, true);
    document.addEventListener('pointerdown', handleOutsidePress);
    return () => {
      if (tree !== document) tree.removeEventListener('pointerdown', handleShadowPress, true);
      document.removeEventListener('pointerdown', handleOutsidePress);
    };
  }, [open]);

  function handleClose() {
    setActive(null);
    trigger.current?.focus({ preventScroll: true });
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (disabled || loading) return;
    const { key } = event;
    if (key === 'ArrowUp' || key === 'ArrowDown') {
      event.preventDefault();
      const step = key === 'ArrowDown' ? 1 : -1;
      setActive(
        active === null
          ? selectedIndex
          : Math.max(0, Math.min(active + step, providers.length - 1)),
      );
    } else if (open && key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      handleClose();
    } else if (open && (key === 'Enter' || key === ' ')) {
      event.preventDefault();
      const provider = providers[active];
      if (provider) onChange(provider);
      handleClose();
    } else if (open && key === 'Tab') {
      handleClose();
    }
  }

  return (
    <div ref={root} className="save-provider-picker" onKeyDown={handleKeyDown}>
      <Button
        ref={trigger}
        id={triggerId}
        variant="ghost"
        className="save-provider-trigger"
        aria-label={`AI 제공자, ${name}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        disabled={loading || disabled}
        data-loading={loading}
        onClick={() => (open ? handleClose() : setActive(selectedIndex))}
      >
        {loading && <LoaderCircle className="save-spinner" aria-hidden />}
        {!loading && selected && <ProviderLogo kind={selected.kind} />}
        <span className="save-provider-name">{name}</span>
        {!loading && selected && selected === defaultProvider && (
          <span className="save-provider-default">기본</span>
        )}
        {!loading && <ChevronDown aria-hidden />}
      </Button>
      {open && (
        <div ref={popover} className="save-provider-list">
          <ul
            ref={list}
            className="save-provider-options"
            id={listId}
            role="listbox"
            tabIndex={-1}
            aria-labelledby={triggerId}
            aria-describedby={noticeId}
            aria-activedescendant={`${listId}-${active}`}
          >
            {providers.map((provider, index) => (
              <li
                key={provider.key}
                id={`${listId}-${index}`}
                role="option"
                aria-selected={provider === selected}
                data-active={index === active}
                onClick={() => {
                  onChange(provider);
                  handleClose();
                }}
              >
                <ProviderLogo kind={provider.kind} />
                <span className="save-provider-name">{provider.label}</span>
                {provider === defaultProvider && (
                  <span className="save-provider-default">기본</span>
                )}
                {provider === selected && <Check className="save-provider-check" aria-hidden />}
              </li>
            ))}
          </ul>
          <p id={noticeId} className="save-provider-notice">
            제공사 별 모델은 서비스의 사용량 제한에 따라 순차적으로 선택되어 사용됩니다.
          </p>
        </div>
      )}
    </div>
  );
}

export function SaveForm({
  page,
  target,
  draft,
  options,
  unknown,
  saving,
  submitBlocked,
  failed,
  titleId,
  portrait,
  onDraftChange,
  onSignedOut,
  onSubmit,
}: SaveFormProps) {
  const form = useRef<HTMLDivElement>(null);
  const folderField = useRef<HTMLDivElement>(null);
  const footer = useRef<HTMLDivElement>(null);
  const titleHint = useId();
  const memoId = useId();
  const actionId = useId();
  const fieldsId = useId();
  const { data, isError } = options;
  const createFolder = useCreateFolderMutation();
  const [creatingFolder, setCreatingFolder] = useState(false);
  const saveDefaults = useSaveDefaults();
  const generateAction = draft.generateAction ?? saveDefaults.generateAction;
  const loading = !data && !isError;
  const folders = isError ? [] : (data?.folders ?? []);
  const providers = isError ? [] : (data?.providers ?? []);
  const folder = folders.find(({ id }) => id === draft.folderId);
  const defaultProvider = providers.find(({ isDefault }) => isDefault) ?? providers[0];
  const provider = providers.find(({ key }) => key === draft.providerKey) ?? defaultProvider;
  const hasAi = !!provider || loading;
  const locked = saving !== undefined;
  const title = draft.title.trim();
  const canSubmit = !!title && !!data && !isError && !locked && !creatingFolder && !submitBlocked;
  const memoSummary = [draft.memo.trim() && '메모', draft.actionTitle.trim() && '액션 1개']
    .filter(Boolean)
    .join(' · ');

  useLayoutEffect(() => {
    const element = form.current!;
    const folder = folderField.current!;
    const bottom = footer.current!;
    const area = element.closest('.mate-bubble-scroll') ?? element.parentElement!;
    let frame = 0;
    let folderOpen = false;
    const resize = new ResizeObserver(() => {
      bottom.dataset.overflow = String(area.scrollHeight > area.clientHeight);
    });
    resize.observe(area);
    resize.observe(element);

    function fitLists() {
      const folderList = folder.querySelector('[data-folder-popover]');
      const expanded = folder.querySelector('button[aria-expanded="true"]');
      const providerList = bottom.querySelector('.save-provider-list');
      const formTop = element.getBoundingClientRect().top;
      element.style.minHeight =
        expanded && folderList
          ? `${folderList.getBoundingClientRect().bottom - formTop + 8 + bottom.offsetHeight}px`
          : '';
      const currentPadding = Number.parseFloat(element.style.paddingTop) || 16;
      const extra = providerList
        ? currentPadding - (providerList.getBoundingClientRect().top - formTop)
        : 0;
      element.style.paddingTop = extra > 16 ? `${Math.ceil(extra)}px` : '';
      if (expanded && !folderOpen) {
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(() => {
          area.scrollTop = area.scrollHeight;
        });
      }
      folderOpen = !!expanded;
    }

    const observer = new MutationObserver(fitLists);
    const config = {
      attributes: true,
      attributeFilter: ['aria-expanded'],
      childList: true,
      subtree: true,
    };
    observer.observe(folder, config);
    observer.observe(bottom, config);
    return () => {
      observer.disconnect();
      resize.disconnect();
      cancelAnimationFrame(frame);
    };
  }, []);

  async function handleCreateFolder(name: string): Promise<FolderCreateResult> {
    const result = await createFolder.mutateAsync(name);
    if (result.status === 'signed-out') onSignedOut();
    if (result.status !== 'created') return result;
    await options.applyCreatedFolder(result);
    const { id } = result.folder;
    return { status: 'created', folder: { id: String(id), name } };
  }

  function handleSubmit(kind: SaveLinkRequest['kind']) {
    if (!canSubmit) return;
    const fields = {
      type: saveLink,
      url: page.url,
      title,
      folderId: folder?.id ?? null,
      memo: draft.memo,
      actionTitle: draft.actionTitle,
    } as const;
    if (kind === 'save') onSubmit({ ...fields, kind });
    else if (provider) {
      const { userProviderId, modelId } = provider;
      onSubmit({
        ...fields,
        kind,
        provider: { userProviderId, modelId },
        generateAction,
      });
    }
  }

  return (
    <div ref={form} className="save-form">
      <div className="save-form-header">
        {portrait}
        {target === 'link' ? (
          <div id={titleId} className="save-form-link-header">
            <Link size={12} aria-hidden="true" />
            <span className="save-form-link-label">{linkLabel}</span>
            <span dir="auto">{page.hostname}</span>
          </div>
        ) : (
          <span id={titleId} dir="auto">
            {page.hostname}
          </span>
        )}
      </div>
      <div className="save-fields">
        <Input
          aria-label="제목"
          aria-invalid={!title || undefined}
          aria-describedby={!title ? titleHint : undefined}
          data-save-title
          dir="auto"
          size="sm"
          maxLength={300}
          disabled={locked}
          value={draft.title}
          onChange={(event) => onDraftChange({ ...draft, title: event.target.value })}
        />
        {!title && (
          <p id={titleHint} className="save-title-hint">
            제목을 입력해주세요
          </p>
        )}
        {target !== 'link' && unknown && (
          <p className="save-index-status" role="status">
            <LoaderCircle className="save-spinner" aria-hidden />
            저장 여부를 확인하고 있어요
          </p>
        )}
      </div>
      <div ref={folderField} className="save-fields save-folder">
        <span className="save-label">폴더</span>
        {loading ? (
          <Skeleton className="save-folder-skeleton" />
        ) : isError ? (
          <div className="save-load-failed">
            <span>폴더를 불러오지 못했어요</span>
            <Button variant="ghost" size="xs" onClick={() => void options.refetch()}>
              다시 시도
            </Button>
          </div>
        ) : (
          <FolderSelect
            folders={[
              { id: '', name: '미분류' },
              ...folders.map(({ id, name }) => ({ id: String(id), name })),
            ]}
            value={folder ? String(folder.id) : ''}
            aria-label={`폴더, ${folder?.name ?? '미분류'}`}
            placeholder=""
            emptyText=""
            disabled={locked}
            onCreate={handleCreateFolder}
            onCreatingChange={setCreatingFolder}
            onChange={({ id }) => {
              const folderId = id === '' ? null : Number(id);
              if (folderId !== draft.folderId) onDraftChange({ ...draft, folderId });
            }}
          />
        )}
      </div>
      <div className="save-memo-actions">
        <Button
          variant="ghost"
          disabled={locked}
          aria-expanded={draft.memoOpen}
          aria-controls={draft.memoOpen ? fieldsId : undefined}
          onClick={() => onDraftChange({ ...draft, memoOpen: !draft.memoOpen })}
        >
          <strong>메모·액션</strong>
          {!draft.memoOpen && <span>{memoSummary || '선택'}</span>}
          <ChevronDown aria-hidden />
        </Button>
        {draft.memoOpen && (
          <div id={fieldsId} className="save-fields">
            <label htmlFor={memoId} className="save-label">
              메모
            </label>
            <textarea
              id={memoId}
              rows={1}
              dir="auto"
              placeholder="간단한 메모"
              disabled={locked}
              value={draft.memo}
              onChange={(event) => onDraftChange({ ...draft, memo: event.target.value })}
            />
            <label htmlFor={actionId} className="save-label">
              액션
            </label>
            <Input
              id={actionId}
              dir="auto"
              size="sm"
              placeholder="액션 제목"
              maxLength={50}
              disabled={locked}
              value={draft.actionTitle}
              onChange={(event) => onDraftChange({ ...draft, actionTitle: event.target.value })}
            />
          </div>
        )}
      </div>
      <div ref={footer} className="save-footer">
        {failed && (
          <div className="save-failed" role="alert">
            <CircleAlert aria-hidden />
            저장에 실패했어요. 잠시 후 다시 시도해주세요
          </div>
        )}
        {hasAi && (
          <>
            <div className="save-ai-options" role="group" aria-label="AI 정리 옵션">
              <span className="save-label">AI 정리 옵션</span>
              <div className="save-ai-row">
                <ProviderPicker
                  providers={providers}
                  defaultProvider={defaultProvider}
                  selected={provider}
                  loading={loading}
                  disabled={locked}
                  onChange={({ key }) => {
                    if (key !== provider?.key) onDraftChange({ ...draft, providerKey: key });
                  }}
                />
                <Button
                  className="save-action-switch"
                  variant="ghost"
                  role="switch"
                  aria-checked={generateAction}
                  disabled={locked || loading}
                  onClick={() => onDraftChange({ ...draft, generateAction: !generateAction })}
                >
                  액션 자동 추가
                  <span className="save-action-track" aria-hidden />
                </Button>
              </div>
            </div>
            <p className="save-caption">AI 정리는 요약·태그·폴더를 AI가 정해요</p>
          </>
        )}
        <div className="save-buttons">
          {(hasAi ? (['save', 'ai'] as const) : (['save'] as const)).map((kind) => {
            const busy = saving === kind;
            const Icon = busy ? LoaderCircle : kind === 'save' ? Save : Sparkles;
            return (
              <Button
                key={kind}
                className={kind === 'save' && hasAi ? 'save-subtle' : undefined}
                aria-busy={busy || undefined}
                aria-disabled={busy || undefined}
                disabled={!busy && !canSubmit}
                onClick={() => handleSubmit(kind)}
              >
                <Icon className={busy ? 'save-spinner' : undefined} aria-hidden />
                {busy ? '저장하는 중' : kind === 'save' ? '저장' : 'AI 정리'}
              </Button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
