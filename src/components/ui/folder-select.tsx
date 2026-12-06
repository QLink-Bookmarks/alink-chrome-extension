import { Check, ChevronDown, Folder } from 'lucide-react';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { cn } from '@/lib/cn';

interface FolderOption {
  id: string;
  name: string;
}

interface FolderSelectProps {
  folders: readonly FolderOption[];
  value: string | null;
  onChange: (folder: FolderOption) => void;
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
  placeholder,
  emptyText,
  disabled,
  defaultOpen = false,
  className,
  'aria-label': label,
}: FolderSelectProps) {
  const listId = useId();
  const triggerId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const focusList = useRef(false);
  const activeRef = useRef<HTMLLIElement>(null);
  const selectedIndex = folders.findIndex((folder) => folder.id === value);
  const [open, setOpen] = useState(defaultOpen);
  const [activeIndex, setActiveIndex] = useState(Math.max(0, selectedIndex));
  const expanded = open && !disabled;
  const activeFolder = folders[activeIndex];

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
      if (!insideClicks.has(event) && !event.composedPath().includes(root)) setOpen(false);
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
    triggerRef.current?.focus();
  }

  function handleSelect(folder: FolderOption) {
    if (disabled) return;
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

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const { key } = event;
    if (disabled) return;
    if (key === 'Escape' && expanded) {
      event.preventDefault();
      event.stopPropagation();
      handleClose();
    } else if (key === 'Tab' && expanded) {
      setOpen(false);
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
        disabled={disabled}
        className="flex h-9 w-full items-center justify-between gap-2 rounded-md border border-input bg-background px-3 py-1.5 text-sm shadow-sm shadow-black/5 outline-none transition-[color,box-shadow] focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 dark:bg-input/30 dark:hover:bg-input/50 dark:active:bg-input/50"
        onClick={() => (expanded ? handleClose() : handleOpen(Math.max(0, selectedIndex)))}
      >
        <span className="truncate">{folders[selectedIndex]?.name ?? placeholder}</span>
        <ChevronDown aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      </button>
      {expanded && (
        <ul
          id={listId}
          ref={handleListRef}
          tabIndex={-1}
          role="listbox"
          aria-labelledby={triggerId}
          aria-activedescendant={activeFolder ? `${listId}-${activeIndex}` : undefined}
          className="absolute inset-x-0 top-full z-10 mt-1 max-h-56 overflow-y-auto overscroll-contain rounded-md border border-border bg-popover p-1 text-popover-foreground shadow-md outline-none"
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
                'flex cursor-default items-center gap-2 rounded-sm px-2 py-1.5 text-sm hover:bg-accent',
                index === activeIndex && 'bg-accent text-accent-foreground',
              )}
              onClick={() => handleSelect(folder)}
            >
              <Folder aria-hidden className="size-4 shrink-0 text-muted-foreground" />
              <span className="flex-1 truncate">{folder.name}</span>
              {folder.id === value && (
                <Check aria-hidden className="size-4 shrink-0 text-primary" />
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export { FolderSelect };
export type { FolderOption, FolderSelectProps };
