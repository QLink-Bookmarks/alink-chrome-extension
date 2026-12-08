import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createSummonIdle } from './summon-idle';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

it('runs after 30 idle seconds and starts over on activity', () => {
  const expire = vi.fn();
  const idle = createSummonIdle(expire);
  idle.start();
  vi.advanceTimersByTime(29_999);
  expect(expire).not.toHaveBeenCalled();
  idle.touch();
  vi.advanceTimersByTime(29_999);
  expect(expire).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  expect(expire).toHaveBeenCalledOnce();
});

it('waits while held and counts a full 30 seconds after release', () => {
  const expire = vi.fn();
  const idle = createSummonIdle(expire);
  idle.start();
  vi.advanceTimersByTime(20_000);
  idle.hold();
  vi.advanceTimersByTime(30_000);
  idle.touch();
  vi.advanceTimersByTime(30_000);
  expect(expire).not.toHaveBeenCalled();
  idle.release();
  vi.advanceTimersByTime(29_999);
  idle.release();
  expect(expire).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  expect(expire).toHaveBeenCalledOnce();
});

it('disposes the timer and can start a new summon', () => {
  const expire = vi.fn();
  const idle = createSummonIdle(expire);
  idle.start();
  idle.hold();
  idle.dispose();
  idle.touch();
  vi.advanceTimersByTime(30_000);
  expect(expire).not.toHaveBeenCalled();
  idle.start();
  vi.advanceTimersByTime(30_000);
  expect(expire).toHaveBeenCalledOnce();
});
