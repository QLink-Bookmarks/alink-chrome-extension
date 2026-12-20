import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Browser } from 'wxt/browser';
import content from '@/entrypoints/content';
import { dockedPoint, type MatePosition } from '@/features/mate/position';
import { ArchivedPill, placeArchivedPill } from './archived-pill';
import { calculateLinerLayout } from './liner-layout';
import { saveArchived } from './messages';

type MessageListener = Parameters<
  typeof import('wxt/browser').browser.runtime.onMessage.addListener
>[0];

const mocks = vi.hoisted(() => ({
  addMessageListener: vi.fn<(listener: MessageListener) => void>(),
  handleArchived: vi.fn(),
}));

vi.mock('wxt/browser', () => ({
  browser: {
    runtime: { id: 'extension', onMessage: { addListener: mocks.addMessageListener } },
    storage: {
      sync: { onChanged: { addListener: vi.fn() }, get: vi.fn(async () => ({})) },
      local: { get: vi.fn(async () => ({})) },
    },
  },
}));

vi.mock('@/features/mate/assets', () => ({
  loadMateAssets: vi.fn(async () => ({})),
  readMateSettings: () => ({ visible: true, character: 'juni', size: 32 }),
}));

vi.mock('@/lib/shadow-root', () => ({
  createArcalinkiShadowRoot: async () => ({
    mounted: { value: { setAssets: vi.fn(), bubble: { handleArchived: mocks.handleArchived } } },
  }),
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('ArchivedPill', () => {
  it('renders only Archived and starts each letter at the badge center', () => {
    vi.spyOn(HTMLElement.prototype, 'offsetLeft', 'get').mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.classList.contains('archived-pill-badge')
        ? 6
        : 27 + Number(this.style.getPropertyValue('--i')) * 6;
    });
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.classList.contains('archived-pill-badge') ? 16 : 6;
    });
    const ref = { current: null as HTMLDivElement | null };
    const { container } = render(<ArchivedPill reduced={false} onFinished={vi.fn()} ref={ref} />);
    expect(ref.current).toBe(container.firstElementChild);
    expect(ref.current?.outerHTML).toContain('aria-hidden="true"');
    expect(ref.current?.textContent).toBe('Archived');
    expect(ref.current?.querySelector('svg')?.getAttribute('viewBox')).toBe('0 0 32 32');
    expect(ref.current?.querySelectorAll('path')).toHaveLength(2);
    expect(ref.current?.querySelector('[tabindex], button, a')).toBeNull();
    const letters = ref.current!.querySelectorAll<HTMLElement>('.archived-pill-letter');
    expect([...letters].map(({ style }) => style.getPropertyValue('--i'))).toEqual([
      '0',
      '1',
      '2',
      '3',
      '4',
      '5',
      '6',
      '7',
    ]);
    expect([...letters].map(({ style }) => style.getPropertyValue('--from'))).toEqual([
      '-16px',
      '-22px',
      '-28px',
      '-34px',
      '-40px',
      '-46px',
      '-52px',
      '-58px',
    ]);
  });

  it.each([
    [false, 2250],
    [true, 1300],
  ] as const)('finishes exactly once (reduced: %s)', (reduced, duration) => {
    vi.useFakeTimers();
    const onFinished = vi.fn();
    const { container } = render(<ArchivedPill reduced={reduced} onFinished={onFinished} />);
    expect(container.firstElementChild?.getAttribute('data-reduced')).toBe(reduced ? 'true' : null);
    vi.advanceTimersByTime(duration - 1);
    expect(onFinished).not.toHaveBeenCalled();
    expect(container.firstElementChild).not.toBeNull();
    vi.advanceTimersByTime(1);
    expect(onFinished).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(duration);
    expect(onFinished).toHaveBeenCalledTimes(1);
  });

  it('cancels its timer on unmount', () => {
    vi.useFakeTimers();
    const onFinished = vi.fn();
    const pill = render(<ArchivedPill reduced={false} onFinished={onFinished} />);
    vi.advanceTimersByTime(1000);
    pill.unmount();
    vi.advanceTimersByTime(2250);
    expect(onFinished).not.toHaveBeenCalled();
  });
});

describe('placeArchivedPill', () => {
  const viewport = { width: 800, height: 600 };

  it.each([32, 64])('shares the liner side across all edges for size %i', (size) => {
    const scale = size / 32;
    const edges: MatePosition['edge'][] = ['left', 'right', 'top', 'bottom'];
    for (const edge of edges) {
      const { x, y } = dockedPoint({ edge, anchor: 'start', px: 260, v: 1 }, viewport, 48 * scale);
      const body = { x: x + 2 * scale, y, width: size, height: size };
      const head = { x, y: y + 4 * scale, width: 12 * scale, height: 12 * scale };
      const anchor = { edge, viewport, body, head };
      const width = 86;
      const liner = calculateLinerLayout(anchor, { width, height: 24 });
      const pill = placeArchivedPill(anchor, width);
      expect(pill).toEqual({ ...liner, y: liner.side === 'above' ? liner.y - 4 : liner.y });
      expect(pill.x).toBeGreaterThanOrEqual(8);
      expect(pill.x + width).toBeLessThanOrEqual(viewport.width - 8);
    }
  });

  it('uses the liner height to choose a side in the narrow space above', () => {
    const body = { x: 760, y: 46, width: 32, height: 32 };
    const head = { x: 770, y: 36, width: 12, height: 12 };
    const anchor = { edge: 'right' as const, viewport, body, head };
    expect(placeArchivedPill(anchor, 86)).toEqual({ x: 706, y: 4, side: 'above' });
    expect(placeArchivedPill({ ...anchor, head: { ...head, y: 35 } }, 86)).toEqual({
      x: 706,
      y: 82,
      side: 'below',
    });
  });
});

it('accepts a string URL only from an extension sender outside a content tab', async () => {
  const controller = new AbortController();
  const ctx = { isInvalid: false, signal: controller.signal, onInvalidated: vi.fn() };
  await content.main(ctx as unknown as NonNullable<Parameters<typeof content.main>[0]>);
  const listener = mocks.addMessageListener.mock.calls[0]![0];
  const sendResponse = vi.fn();
  const url = 'https://example.com/';
  listener({ type: saveArchived, url }, { id: 'other' }, sendResponse);
  listener(
    { type: saveArchived, url },
    { id: 'extension', tab: {} as Browser.tabs.Tab },
    sendResponse,
  );
  listener({ type: saveArchived }, { id: 'extension' }, sendResponse);
  listener({ type: saveArchived, url: 4 }, { id: 'extension' }, sendResponse);
  expect(mocks.handleArchived).not.toHaveBeenCalled();
  listener({ type: saveArchived, url }, { id: 'extension' }, sendResponse);
  expect(mocks.handleArchived).toHaveBeenCalledExactlyOnceWith(url);
  expect(sendResponse).not.toHaveBeenCalled();
  controller.abort();
});
