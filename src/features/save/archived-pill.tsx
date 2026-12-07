import { useLayoutEffect, useRef, type CSSProperties, type Ref } from 'react';
import { calculateLinerLayout } from './liner-layout';

const WORD = 'Archived';
const RING_PATH = 'M16 1.25a14.75 14.75 0 1 1 0 29.5a14.75 14.75 0 1 1 0 -29.5';
const TICK_PATH = 'M9.5 16.5l4.4 4.3 8.6-9.1';

interface ArchivedPillProps {
  reduced: boolean;
  onFinished: () => void;
  ref?: Ref<HTMLDivElement>;
}

export function placeArchivedPill(
  anchor: Parameters<typeof calculateLinerLayout>[0],
  width: number,
) {
  const layout = calculateLinerLayout(anchor, { width, height: 24 });
  return { ...layout, y: layout.side === 'above' ? anchor.head.y - 4 - 28 : layout.y };
}

export function ArchivedPill({ reduced, onFinished, ref }: ArchivedPillProps) {
  const badge = useRef<HTMLSpanElement>(null);
  const word = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const origin = badge.current!.offsetLeft + badge.current!.offsetWidth / 2;
    for (const letter of word.current!.querySelectorAll('span')) {
      const center = letter.offsetLeft + letter.offsetWidth / 2;
      letter.style.setProperty('--from', `${origin - center}px`);
    }
  }, []);

  useLayoutEffect(() => {
    const timer = window.setTimeout(onFinished, reduced ? 1300 : 2250);
    return () => window.clearTimeout(timer);
  }, [onFinished, reduced]);

  return (
    <div ref={ref} className="archived-pill" aria-hidden="true" data-reduced={reduced || undefined}>
      <div className="archived-pill-exit">
        <div className="archived-pill-chip">
          <span className="archived-pill-surface" />
          <div className="archived-pill-row">
            <span ref={badge} className="archived-pill-badge">
              <svg viewBox="0 0 32 32">
                <path className="archived-pill-ring" d={RING_PATH} />
                <path className="archived-pill-tick" d={TICK_PATH} />
              </svg>
            </span>
            <span ref={word} className="archived-pill-word">
              {[...WORD].map((letter, index) => (
                <span
                  key={letter}
                  className="archived-pill-letter"
                  style={{ '--i': index } as CSSProperties}
                >
                  {letter}
                </span>
              ))}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
