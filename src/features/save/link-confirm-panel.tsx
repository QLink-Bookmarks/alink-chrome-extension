import { Link } from 'lucide-react';
import { useEffect, type RefObject } from 'react';
import { Button } from '@/components/ui/button';
import type { UrlIndexResult } from '@/features/url-index/messages';
import type { SavePageInfoResult } from './messages';

const linkLabel = '링크,';
const confirmDurationMs = 5000;

interface LinkConfirmPanelProps {
  card: RefObject<HTMLDivElement | null>;
  confirmation: {
    target: SavePageInfoResult;
    title: string;
    result: Extract<UrlIndexResult, { status: 'saved' }>;
  };
  opened: boolean;
  titleId: string;
  linkTitleId: string;
  descriptionId: string;
  onConfirm: (keyboard: boolean) => void;
  onDismiss: () => void;
}

export function LinkConfirmPanel({
  card,
  confirmation,
  opened,
  titleId,
  linkTitleId,
  descriptionId,
  onConfirm,
  onDismiss,
}: LinkConfirmPanelProps) {
  const { target, title, result } = confirmation;

  useEffect(() => {
    const element = card.current;
    if (!opened || !element) return;
    const listeners = new AbortController();
    const { signal } = listeners;
    const shadow = element.getRootNode() as ShadowRoot;
    const hasControlFocus = (target: EventTarget | null) =>
      target instanceof Node && target !== element && element.contains(target);
    let hovered = element.matches(':hover');
    let controlFocused = hasControlFocus(shadow.activeElement);
    let timer: number | undefined;

    function updateTimer() {
      if (hovered || controlFocused || document.hidden) {
        window.clearTimeout(timer);
        timer = undefined;
      } else {
        timer ??= window.setTimeout(onDismiss, confirmDurationMs);
      }
    }

    element.addEventListener(
      'pointerenter',
      () => {
        hovered = true;
        updateTimer();
      },
      { signal },
    );
    element.addEventListener(
      'pointerleave',
      () => {
        hovered = false;
        updateTimer();
      },
      { signal },
    );
    element.addEventListener(
      'focusin',
      (event) => {
        controlFocused = hasControlFocus(event.target);
        updateTimer();
      },
      { signal },
    );
    element.addEventListener(
      'focusout',
      (event) => {
        controlFocused = hasControlFocus(event.relatedTarget);
        updateTimer();
      },
      { signal },
    );
    document.addEventListener('visibilitychange', updateTimer, { signal });
    updateTimer();
    return () => {
      listeners.abort();
      window.clearTimeout(timer);
    };
  }, [card, confirmation, onDismiss, opened]);

  return (
    <section className="link-confirm-panel">
      <div className="save-form-header">
        <div id={titleId} className="save-form-link-header">
          <Link size={12} aria-hidden="true" />
          <span className="save-form-link-label">{linkLabel}</span>
          <span dir="auto">{target.hostname}</span>
        </div>
      </div>
      <p id={linkTitleId} className="link-confirm-title" dir="auto">
        {title}
      </p>
      <p id={descriptionId} className="link-confirm-description">
        이미 <strong>{result.primary.name ?? '미분류'}</strong>
        {result.others.length > 0 && ` 외 ${result.others.length}개`}에 저장된 링크가 있어요. 그래도
        저장할까요?
      </p>
      <Button
        className="link-confirm-save shadow-none"
        size="sm"
        onClick={(event) => onConfirm(event.detail === 0)}
      >
        저장
      </Button>
    </section>
  );
}
