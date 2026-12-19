import { Check, ChevronDown, Folder, FolderPlus, LoaderCircle } from 'lucide-react';
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { cn } from '@/lib/cn';
import { Input } from './input';

interface FolderOption {
  id: string;
  name: string;
}

type FolderCreateResult =
  { status: 'created'; folder: FolderOption } | { status: 'duplicate' | 'failed' | 'signed-out' };

interface FolderSelectProps {
  folders: readonly FolderOption[];
  value: string | null;
  onChange: (folder: FolderOption) => void;
  onCreate?: (name: string) => Promise<FolderCreateResult>;
  onCreatingChange?: (creating: boolean) => void;
  placeholder: string;
  emptyText: string;
  disabled?: boolean;
  defaultOpen?: boolean;
  className?: string;
  'aria-label'?: string;
}

function FolderSelect({
  folders,
  value,
  onChange,
  onCreate,
  onCreatingChange,
  placeholder,
  emptyText,
  disabled,
  defaultOpen = false,
  className,
  'aria-label': label,
}: FolderSelectProps) {
  const listId = useId();
  const triggerId = useId();
  const errorId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const createButton = useRef<HTMLButtonElement>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  const restoreCreateFocus = useRef(false);
  const listRef = useRef<HTMLUListElement>(null);
  const focusList = useRef(false);
  const activeRef = useRef<HTMLLIElement>(null);
  const latestChange = useRef(onChange);
  const creatingRef = useRef(false);
  const selectedIndex = folders.findIndex((folder) => folder.id === value);
  const [open, setOpen] = useState(defaultOpen);
  const [activeIndex, setActiveIndex] = useState(Math.max(0, selectedIndex));
  const [name, setName] = useState<string | null>(null);
  const [error, setError] = useState<string>();
  const [creating, setCreating] = useState(false);
  const expanded = open && !disabled;
  const activeFolder = folders[activeIndex];

  useLayoutEffect(() => {
    latestChange.current = onChange;
  }, [onChange]);

  useLayoutEffect(() => {
    if (name === null && restoreCreateFocus.current) {
      restoreCreateFocus.current = false;
      createButton.current?.focus({ preventScroll: true });
    }
  }, [name]);

  useEffect(() => {
    const root = rootRef.current;
    if (!expanded || !root) return;
    const tree = root.getRootNode();
    const document = root.ownerDocument;
    const insideClicks = new WeakSet<Event>();
    const handleShadowClick = (event: Event) => {
      if (event.composedPath().includes(root)) insideClicks.add(event);
    };
    const handleOutsideClick = (event: Event) => {
      if (insideClicks.has(event) || event.composedPath().includes(root)) return;
      setOpen(false);
      setName(null);
      setError(undefined);
    };
    if (tree !== document) tree.addEventListener('pointerdown', handleShadowClick, true);
    document.addEventListener('pointerdown', handleOutsideClick);
    return () => {
      if (tree !== document) tree.removeEventListener('pointerdown', handleShadowClick, true);
      document.removeEventListener('pointerdown', handleOutsideClick);
    };
  }, [expanded]);

  function handleOpen(index: number) {
    focusList.current = true;
    setActiveIndex(index);
    setOpen(true);
  }

  function handleClose() {
    setOpen(false);
    setName(null);
    setError(undefined);
    triggerRef.current?.focus({ preventScroll: true });
  }

  function handleSelect(folder: FolderOption) {
    if (disabled || creatingRef.current) return;
    onChange(folder);
    handleClose();
  }

  function handleListRef(list: HTMLUListElement | null) {
    listRef.current = list;
    if (list && focusList.current) {
      focusList.current = false;
      list.focus();
    }
  }

  async function handleCreate() {
    if (!onCreate || name === null || creatingRef.current) return;
    const trimmed = name.trim();
    if (!trimmed) {
      setError('폴더 이름을 입력해주세요.');
      return;
    }
    creatingRef.current = true;
    setCreating(true);
    setError(undefined);
    onCreatingChange?.(true);
    try {
      const result = await onCreate(trimmed).catch(() => ({ status: 'failed' as const }));
      if (!rootRef.current) return;
      if (result.status === 'created') {
        latestChange.current(result.folder);
        handleClose();
      } else if (result.status !== 'signed-out' && nameInput.current) {
        setError(
          result.status === 'duplicate'
            ? '같은 이름의 폴더가 이미 있어요.'
            : '폴더 생성에 실패했어요. 잠시 후 다시 시도해주세요.',
        );
        nameInput.current.focus({ preventScroll: true });
      }
    } finally {
      creatingRef.current = false;
      if (rootRef.current) {
        setCreating(false);
        onCreatingChange?.(false);
      }
    }
  }

  function handleNameKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Tab') return;
    event.stopPropagation();
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      void handleCreate();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      if (creatingRef.current) {
        handleClose();
      } else {
        restoreCreateFocus.current = true;
        setName(null);
        setError(undefined);
      }
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const { key } = event;
    if (disabled) return;
    if (key === 'Escape' && expanded) {
      event.preventDefault();
      event.stopPropagation();
      handleClose();
    } else if (key === 'Tab' && expanded) {
      if (onCreate) {
        event.stopPropagation();
        handleClose();
      } else setOpen(false);
    } else if (creatingRef.current) {
      if (key === 'ArrowDown' || key === 'ArrowUp') event.preventDefault();
    } else if (key === 'Enter' && expanded && event.target === listRef.current) {
      event.preventDefault();
      if (activeFolder) handleSelect(activeFolder);
    } else if (key === 'ArrowDown' || key === 'ArrowUp') {
      event.preventDefault();
      if (!expanded) {
        handleOpen(
          selectedIndex >= 0 ? selectedIndex : key === 'ArrowDown' ? 0 : folders.length - 1,
        );
        return;
      }
      if (event.target === createButton.current) {
        if (key === 'ArrowDown') {
          setActiveIndex(0);
          listRef.current?.focus({ preventScroll: true });
          listRef.current?.scrollTo?.({ top: 0 });
        }
        return;
      }
      if (key === 'ArrowUp' && activeIndex === 0 && createButton.current) {
        createButton.current.focus({ preventScroll: true });
        return;
      }
      const offset = key === 'ArrowDown' ? 1 : -1;
      setActiveIndex(Math.max(0, Math.min(activeIndex + offset, folders.length - 1)));
      listRef.current?.focus();
    }
  }

  useEffect(() => {
    if (expanded && listRef.current?.matches(':focus')) {
      activeRef.current?.scrollIntoView?.({ block: 'nearest' });
    }
  }, [expanded, activeIndex]);

  const list = expanded && (
    <ul
      id={listId}
      ref={handleListRef}
      tabIndex={-1}
      role="listbox"
      aria-labelledby={triggerId}
      aria-disabled={creating || undefined}
      aria-activedescendant={activeFolder ? `${listId}-${activeIndex}` : undefined}
      className={cn(
        'max-h-56 overflow-y-auto overscroll-contain p-1 outline-none',
        !onCreate &&
          'absolute inset-x-0 top-full z-10 mt-1 rounded-md border border-border bg-popover text-popover-foreground',
      )}
    >
      {folders.length === 0 && (
        <li role="presentation" className="px-2 py-1.5 text-sm text-muted-foreground">
          {emptyText}
        </li>
      )}
      {folders.map((folder, index) => (
        <li
          key={folder.id}
          id={`${listId}-${index}`}
          ref={index === activeIndex ? activeRef : undefined}
          role="option"
          aria-selected={folder.id === value}
          className={cn(
            'flex cursor-default items-center gap-2 rounded-sm px-2 py-1.5 text-sm',
            !creating && 'hover:bg-accent',
            index === activeIndex && 'bg-accent text-accent-foreground',
          )}
          onClick={() => handleSelect(folder)}
        >
          <Folder aria-hidden className="size-4 shrink-0 text-muted-foreground" />
          <span className="min-w-0 flex-1 truncate">{folder.name}</span>
          {folder.id === value && <Check aria-hidden className="size-4 shrink-0 text-primary" />}
        </li>
      ))}
    </ul>
  );

  return (
    <div
      ref={rootRef}
      className={cn('relative w-56 max-w-full', className)}
      onKeyDown={handleKeyDown}
    >
      <button
        ref={triggerRef}
        id={triggerId}
        type="button"
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={expanded}
        aria-controls={expanded ? listId : undefined}
        aria-disabled={creating || undefined}
        disabled={disabled}
        className="flex h-9 w-full items-center justify-between gap-2 rounded-md border border-input bg-background px-3 py-1.5 text-sm outline-none transition-[color,box-shadow] focus:border-ring focus:ring-[3px] focus:ring-primary/15 disabled:cursor-not-allowed disabled:opacity-50 aria-disabled:cursor-not-allowed aria-disabled:opacity-50 dark:bg-input/30 dark:hover:bg-input/50 dark:active:bg-input/50"
        onClick={() => {
          if (creatingRef.current) return;
          if (expanded) handleClose();
          else handleOpen(Math.max(0, selectedIndex));
        }}
      >
        <span className="min-w-0 truncate">{folders[selectedIndex]?.name ?? placeholder}</span>
        <ChevronDown aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      </button>
      {expanded &&
        (onCreate ? (
          <div
            data-folder-popover
            className="absolute inset-x-0 top-full z-10 mt-1 flex max-h-56 flex-col rounded-md border border-border bg-popover text-popover-foreground"
          >
            <div className="shrink-0 border-b border-border p-1">
              {name === null ? (
                <button
                  ref={createButton}
                  type="button"
                  tabIndex={-1}
                  aria-label="새 폴더"
                  title="새 폴더"
                  className="grid size-8 place-items-center rounded-sm text-muted-foreground outline-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring"
                  onClick={() => {
                    setName('');
                  }}
                >
                  <FolderPlus aria-hidden className="size-4" />
                </button>
              ) : (
                <>
                  <div className="flex h-8 items-center">
                    <span className="grid size-8 shrink-0 place-items-center text-muted-foreground">
                      {creating ? (
                        <LoaderCircle aria-hidden className="size-4 motion-safe:animate-spin" />
                      ) : (
                        <FolderPlus aria-hidden className="size-4" />
                      )}
                    </span>
                    <Input
                      ref={nameInput}
                      autoFocus
                      tabIndex={-1}
                      aria-label="폴더 이름"
                      aria-busy={creating || undefined}
                      aria-invalid={error ? true : undefined}
                      aria-describedby={error ? errorId : undefined}
                      placeholder="예: 디자인 레퍼런스"
                      className="h-7 bg-background px-2 text-sm dark:bg-background"
                      maxLength={100}
                      readOnly={creating}
                      value={name}
                      onChange={(event) => {
                        setName(event.target.value);
                        setError(undefined);
                      }}
                      onKeyDown={handleNameKeyDown}
                    />
                  </div>
                  {error && (
                    <p id={errorId} role="alert" className="pl-8 text-xs text-destructive">
                      {error}
                    </p>
                  )}
                </>
              )}
            </div>
            {list}
          </div>
        ) : (
          list
        ))}
    </div>
  );
}

export { FolderSelect };
export type { FolderCreateResult, FolderOption, FolderSelectProps };
