import { describe, expect, it } from 'vitest';
import type { ManageTodo } from '@/features/manage/messages';
import { orderTodos, previewTitle, shortenMemo, summarizeTodos } from './preview-content';

const now = Date.parse('2026-12-08T00:00:00Z');
const instant = (offset: number) => new Date(now + offset).toISOString();
const dayMs = 24 * 60 * 60_000;

function todo(id: number, fields: Partial<ManageTodo> = {}): ManageTodo {
  return {
    id,
    title: `Todo ${id}`,
    completedAt: null,
    reminderAt: null,
    repeatUntil: null,
    repeatDays: null,
    repeatTime: null,
    ...fields,
  };
}

it('orders unfinished todos first and preserves server order within both groups', () => {
  const todos = [
    todo(5, { completedAt: instant(-2) }),
    todo(4),
    todo(3, { completedAt: instant(-1) }),
    todo(2),
  ];
  expect(orderTodos(todos).map(({ id }) => id)).toEqual([4, 2, 5, 3]);
  expect(todos.map(({ id }) => id)).toEqual([5, 4, 3, 2]);
});

describe('summarizeTodos', () => {
  it('counts unfinished reminders at the boundaries and uses the reminder for a repeat', () => {
    const todos = [
      todo(1, { reminderAt: instant(-1) }),
      todo(2, { reminderAt: instant(0) }),
      todo(3, { reminderAt: instant(dayMs - 1), repeatDays: ['TUE'], repeatTime: '23:59' }),
      todo(4, { reminderAt: instant(dayMs) }),
      todo(5),
      todo(6, { reminderAt: instant(-10), completedAt: instant(-5) }),
    ];
    expect(summarizeTodos(todos, now)).toEqual({
      normal: 2,
      dueSoon: 2,
      overdue: 1,
      allDone: false,
      label: '액션 2개, 임박 2개, 기한 지남 1개',
    });
  });

  it('omits zero counts from the accessible name', () => {
    expect(summarizeTodos([todo(1, { reminderAt: instant(-1) })], now)).toMatchObject({
      label: '기한 지남 1개',
    });
  });

  it('distinguishes no todos from all completed', () => {
    expect(summarizeTodos([], now)).toBeNull();
    expect(summarizeTodos([todo(1, { completedAt: instant(-1) })], now)).toEqual({
      normal: 0,
      dueSoon: 0,
      overdue: 0,
      allDone: true,
      label: '액션 모두 완료',
    });
  });
});

describe('shortenMemo', () => {
  it('collapses line breaks and consecutive spaces before counting 15 characters', () => {
    expect(shortenMemo('가나다라마\r\n  바사아자차\t카타파하')).toBe(
      '가나다라마 바사아자차 카타파...',
    );
  });

  it('keeps a 15-character memo and preserves whole graphemes when truncating', () => {
    const memo = `${'가'.repeat(14)}👩‍💻`;
    expect(shortenMemo(memo)).toBe(memo);
    expect(shortenMemo(`${memo}나`)).toBe(`${memo}...`);
  });
});

it('uses the link liner rule for the preview title', () => {
  expect(previewTitle('  가나다라마바사아자차  ')).toBe('가나다라마바사아자차');
  expect(previewTitle('  가나다라마바사아자👩‍💻차  ')).toBe('가나다라마바사아자👩‍💻...');
});
