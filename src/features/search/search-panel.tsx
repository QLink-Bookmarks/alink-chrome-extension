import { ChevronLeft, LoaderCircle, Search, X } from 'lucide-react';
import {
  useEffect,
  useEffectEvent,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type Ref,
} from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { getSnippetLabel, splitSnippet, splitTitle, type TextSegment } from './highlight';
import type { SearchLink } from './messages';
import { SearchSignedOutError, useSearchLinksQuery } from './use-search-links-query';

export interface SearchPanelHandle {
  focusInput: () => void;
}

interface SearchPanelProps {
  ref?: Ref<SearchPanelHandle>;
  surface: 'bubble' | 'popup';
  authRevision: number;
  openCount: number;
  onBack: () => void;
  onOpen: (link: SearchLink) => void;
  onSignedOut: () => void;
  onExpand?: () => void;
}

interface ActiveOption {
  index: number;
  query: string;
  keyboard: boolean;
}

function HighlightedText({ segments }: { segments: TextSegment[] }) {
  return segments.map(({ value, match }, index) =>
    match ? <mark key={index}>{value}</mark> : value,
  );
}

export function SearchPanel({
  ref,
  surface,
  authRevision,
  openCount,
  onBack,
  onOpen,
  onSignedOut,
  onExpand,
}: SearchPanelProps) {
  const input = useRef<HTMLInputElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const listId = useId();
  const [value, setValue] = useState('');
  const [query, setQuery] = useState('');
  const [composing, setComposing] = useState(false);
  const [active, setActive] = useState<ActiveOption>();
  const [expanded, setExpanded] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [slow, setSlow] = useState(false);
  const results = useSearchLinksQuery(query, query !== '', authRevision, openCount);
  const pages = results.data?.pages;
  const links = pages?.flatMap(({ links }) => links) ?? [];
  const resultsQuery = pages?.[0]?.query ?? '';
  const activeOption =
    active && active.query === resultsQuery && links[active.index] ? active : undefined;
  const activeId = activeOption ? `${listId}-${activeOption.index}` : undefined;
  const waitingForInput = composing || value.trim() !== query;
  const current = query !== '' && !waitingForInput && !results.isPlaceholderData;
  const signedOut = results.error instanceof SearchSignedOutError;
  const firstPageFailed = results.isError && !pages && !signedOut;
  const searching =
    query !== '' && !waitingForInput && results.isFetching && !results.isFetchingNextPage;
  const loadingMore = current && results.isFetchingNextPage;
  const canLoadMore = current && results.hasNextPage;

  if (links.length > 0 && !expanded) setExpanded(true);

  useImperativeHandle(ref, () => ({
    focusInput() {
      input.current?.focus({ preventScroll: true });
    },
  }));

  useLayoutEffect(() => {
    input.current?.focus({ preventScroll: true });
  }, []);

  const notifyExpanded = useEffectEvent(() => onExpand?.());
  useLayoutEffect(() => {
    if (expanded) notifyExpanded();
  }, [expanded]);

  const notifySignedOut = useEffectEvent(onSignedOut);
  useEffect(() => {
    if (signedOut) notifySignedOut();
  }, [signedOut]);

  const submitKeyword = useEffectEvent((keyword: string) => {
    if (keyword !== query) setQuery(keyword);
    else if (firstPageFailed && !results.isFetching) void results.refetch();
  });

  useEffect(() => {
    const keyword = value.trim();
    if (!keyword || composing) return;
    const timer = window.setTimeout(() => submitKeyword(keyword), 300);
    return () => window.clearTimeout(timer);
  }, [composing, value]);

  useEffect(() => {
    if (!searching) return;
    const timer = window.setTimeout(() => setSlow(true), 1000);
    return () => window.clearTimeout(timer);
  }, [query, searching]);

  useLayoutEffect(() => {
    if (activeOption?.keyboard) {
      list.current?.children[activeOption.index]?.scrollIntoView({ block: 'nearest' });
    }
  }, [activeOption]);

  const loadVisiblePage = useEffectEvent(() => {
    if (canLoadMore && !results.isFetching) {
      void results.fetchNextPage({ cancelRefetch: false });
    }
  });

  useEffect(() => {
    if (!canLoadMore || !body.current || !end.current) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some(({ isIntersecting }) => isIntersecting)) loadVisiblePage();
      },
      { root: body.current },
    );
    observer.observe(end.current);
    return () => observer.disconnect();
  }, [canLoadMore, query]);

  function handleValue(nextValue: string) {
    setValue(nextValue);
    setActive(undefined);
    setSlow(false);
    if (!nextValue.trim()) setQuery('');
  }

  function handleInputKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (composing || event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.key === 'Enter') {
      const activeLink = activeOption && links[activeOption.index];
      if (activeLink) {
        event.preventDefault();
        onOpen(activeLink);
      } else if (current && firstPageFailed && !results.isFetching) {
        event.preventDefault();
        setSlow(false);
        void results.refetch();
      }
      return;
    }
    if ((event.key !== 'ArrowDown' && event.key !== 'ArrowUp') || !links.length) return;
    event.preventDefault();

    const index = activeOption?.index ?? -1;
    if (event.key === 'ArrowUp') {
      setActive(index <= 0 ? undefined : { index: index - 1, query: resultsQuery, keyboard: true });
    } else if (index < links.length - 1) {
      setActive({ index: index + 1, query: resultsQuery, keyboard: true });
    } else if (canLoadMore) {
      void results.fetchNextPage({ cancelRefetch: false }).then(({ data }) => {
        const count = data?.pages.reduce((total, page) => total + page.links.length, 0) ?? 0;
        if (count > index + 1) {
          setActive((current) =>
            current === activeOption
              ? { index: index + 1, query: resultsQuery, keyboard: true }
              : current,
          );
        }
      });
    }
  }

  const status =
    searching && slow
      ? '검색 중…'
      : current && firstPageFailed && !searching
        ? '링크를 불러오지 못했어요'
        : current && results.isSuccess && !links.length && !searching
          ? `'${query}'에 맞는 링크가 없어요`
          : undefined;
  const announcement = loadingMore
    ? '더 불러오는 중…'
    : current && links.length > 0 && !results.isFetching && !results.isFetchNextPageError
      ? `링크 ${links.length}개${results.hasNextPage ? ' 이상을' : '를'} 찾았어요`
      : undefined;

  return (
    <section className="search-panel" data-surface={surface} data-expanded={expanded}>
      <header className="search-header" data-scrolled={scrolled}>
        <Button
          variant="ghost"
          size="icon"
          className="search-back"
          aria-label="뒤로"
          onClick={onBack}
        >
          <ChevronLeft aria-hidden="true" />
        </Button>
        <div className="search-field">
          {searching ? (
            <LoaderCircle className="search-leading save-spinner" aria-hidden="true" />
          ) : (
            <Search className="search-leading" aria-hidden="true" />
          )}
          <Input
            ref={input}
            size="sm"
            className="search-input placeholder:text-muted-foreground"
            aria-label="링크 검색"
            placeholder="링크 검색"
            role="combobox"
            aria-expanded={links.length > 0}
            aria-controls={listId}
            aria-activedescendant={activeId}
            maxLength={200}
            value={value}
            onChange={(event) => handleValue(event.currentTarget.value)}
            onCompositionStart={() => setComposing(true)}
            onCompositionEnd={(event) => {
              setComposing(false);
              handleValue(event.currentTarget.value);
            }}
            onKeyDown={handleInputKeyDown}
          />
          {value && (
            <Button
              variant="ghost"
              size="icon"
              className="search-clear"
              aria-label="검색어 지우기"
              onClick={() => {
                handleValue('');
                input.current?.focus({ preventScroll: true });
              }}
            >
              <X aria-hidden="true" />
            </Button>
          )}
        </div>
      </header>
      <div
        ref={body}
        className="search-body"
        onScroll={(event) => setScrolled(event.currentTarget.scrollTop > 0)}
      >
        <div role="status" aria-live="polite">
          {status && (
            <p className="search-status">
              {searching && <LoaderCircle className="save-spinner" aria-hidden="true" />}
              {status}
            </p>
          )}
          {announcement && <span className="sr-only">{announcement}</span>}
        </div>
        <ul ref={list} id={listId} className="search-list" role="listbox">
          {links.map((link, index) => {
            const id = `${listId}-${index}`;
            const selected = activeOption?.index === index;
            const { folderName, folderEmoji, title, url, snippet } = link;
            const host = URL.canParse(url) ? new URL(url).hostname : '';
            return (
              <li
                key={`${link.linkId}-${index}`}
                id={id}
                className="search-option"
                role="option"
                aria-selected={selected}
                aria-labelledby={`${id}-title`}
                aria-describedby={`${id}-meta${snippet ? ` ${id}-snippet` : ''}`}
                tabIndex={-1}
                data-keyboard={selected && activeOption.keyboard}
                data-snippet={!!snippet}
                onPointerMove={() => {
                  if (!selected || activeOption.keyboard) {
                    setActive({ index, query: resultsQuery, keyboard: false });
                  }
                }}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => onOpen(link)}
              >
                <span className="search-emoji" aria-hidden="true">
                  {folderName ? folderEmoji : '🗂️'}
                </span>
                <span className="search-result-text">
                  <span id={`${id}-title`} className="search-title" dir="auto">
                    <HighlightedText segments={splitTitle(title, resultsQuery)} />
                  </span>
                  <span id={`${id}-meta`} className="search-meta">
                    <span className="search-folder" dir="auto">
                      {folderName ?? '미분류'}
                    </span>
                    {host && (
                      <>
                        · <span className="search-host">{host}</span>
                      </>
                    )}
                  </span>
                  {snippet && (
                    <>
                      <span className="search-snippet" aria-hidden="true" dir="auto">
                        <HighlightedText
                          segments={splitSnippet(snippet.text, snippet.highlights)}
                        />
                      </span>
                      <span id={`${id}-snippet`} className="sr-only">
                        {getSnippetLabel(snippet.text)}
                      </span>
                    </>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
        {canLoadMore && <div className="search-end" ref={end} aria-hidden="true" />}
        {loadingMore && (
          <div className="search-more" aria-hidden="true">
            <LoaderCircle className="save-spinner" />
          </div>
        )}
      </div>
    </section>
  );
}
