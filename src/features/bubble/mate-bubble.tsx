import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { useAuthState } from '@/features/auth/client/use-auth-state';
import type { mountMate } from '@/features/mate/mount-mate';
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
}

function focus(element: HTMLElement, visible: boolean) {
  const options = { preventScroll: true, focusVisible: visible };
  element.focus(options);
}

function MateBubble({ root, mate, character: initialCharacter, connect }: MateBubbleProps) {
  const { status, checkFailed, recheck } = useAuthState();
  const [character, setCharacter] = useState(initialCharacter);
  const [phase, setPhase] = useState<Phase>('closed');
  const [retrying, setRetrying] = useState(false);
  const dialog = useRef<HTMLDivElement>(null);
  const scrollArea = useRef<HTMLDivElement>(null);
  const tail = useRef<HTMLSpanElement>(null);
  const arrange = useRef<() => void>(undefined);
  const keyboardFocus = useRef(false);
  const titleId = useId();
  const descriptionId = useId();
  const opened = phase === 'open';
  const failed = status === 'checking' && !!checkFailed && !retrying;
  const checking = status === 'checking' && !failed;
  const { body } = mate;
  const shadow = root.getRootNode() as ShadowRoot;

  if (opened && status === 'signed-in') setPhase('closing');

  useLayoutEffect(() => {
    if (status === 'signed-in') {
      body.removeAttribute('aria-haspopup');
      body.removeAttribute('aria-expanded');
    } else {
      body.setAttribute('aria-haspopup', 'dialog');
      body.setAttribute('aria-expanded', String(opened));
    }
    body.setAttribute('tabindex', opened ? '-1' : '0');
  }, [body, opened, status]);

  useLayoutEffect(() => {
    if (phase === 'closing' && status === 'signed-in') {
      if (dialog.current?.contains(shadow.activeElement)) focus(body, false);
      mate.releasePressPose();
    }
  }, [body, mate, phase, shadow, status]);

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
          mate.poseForPress(status !== 'signed-in');
          if (status === 'signed-in') return;
          keyboardFocus.current = input === 'keyboard';
          setPhase('open');
          confirm();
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
  }, [body, connect, failed, mate, opened, recheck, status]);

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
    focus(element.querySelector('button') ?? element, keyboardFocus.current);
    return () => {
      arrange.current = undefined;
      resize.disconnect();
    };
  }, [mate, opened]);

  useLayoutEffect(() => {
    const element = dialog.current;
    const button = element?.querySelector('button');
    if (opened && button && shadow.activeElement === element) focus(button, keyboardFocus.current);
  }, [checking, opened, shadow]);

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
        (shadow.mode === 'closed' && path.includes(shadow.host))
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

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      focus(body, true);
      mate.releasePressPose();
      setPhase('closing');
    } else if (event.key === 'Tab') {
      const targets = event.currentTarget.querySelectorAll<HTMLElement>(
        'button:not(:disabled), [href], [tabindex="0"]',
      );
      const index = [...targets].indexOf(shadow.activeElement as HTMLElement);
      const next = event.shiftKey ? index - 1 : index + 1;
      if (next >= 0 && next < targets.length) return;
      event.preventDefault();
      keyboardFocus.current = true;
      event.currentTarget.dataset.keyboard = 'true';
      focus(
        (event.shiftKey ? targets[targets.length - 1] : targets[0]) ?? event.currentTarget,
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
            <AuthPanel
              status={status === 'signed-in' ? 'signed-out' : status}
              checkFailed={failed}
              titleId={titleId}
              descriptionId={descriptionId}
              surface="bubble"
            />
          </div>
        </div>
      )}
    </ThemeProvider>
  );
}

export function mountMateBubble(container: HTMLElement, mate: Mate, character: string) {
  const style = document.createElement('style');
  style.textContent = panelCss + bubbleCss;
  const root = document.createElement('div');
  container.append(style, root);
  let handlers: BubbleHandlers | undefined;
  function connect(next: BubbleHandlers) {
    handlers = next;
    return () => {
      handlers = undefined;
    };
  }
  const app = createRoot(root);
  app.render(
    <QueryProvider>
      <MateBubble root={root} mate={mate} character={character} connect={connect} />
    </QueryProvider>,
  );
  return {
    handlePress: (input: Input) => handlers?.onPress(input),
    handlePlacement: (nextCharacter: string) => handlers?.onPlacement(nextCharacter),
    handleUnavailable: () => handlers?.onUnavailable(),
    dispose: () => app.unmount(),
  };
}
