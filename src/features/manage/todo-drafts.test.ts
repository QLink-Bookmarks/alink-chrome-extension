import { afterEach, describe, expect, it, vi } from 'vitest';
import { rebaseTodoDraft, todoDraftRow } from './manage-drafts';
import type { ManageTodo } from './messages';
import { formatTodoSchedule, planTodoSave, todoReminderAt } from './todo-drafts';

function todo(id: number, fields: Partial<ManageTodo> = {}): ManageTodo {
  return {
    id,
    title: `액션 ${id}`,
    completedAt: null,
    reminderAt: null,
    repeatDays: null,
    repeatTime: null,
    repeatUntil: null,
    ...fields,
  };
}

const emptyRow = { key: 'new', title: '', date: '', time: '' };

afterEach(() => vi.unstubAllEnvs());

describe('action reminders', () => {
  it.each([
    ['Asia/Seoul', '2026-12-08T00:30:00.000Z'],
    ['America/Los_Angeles', '2026-12-08T17:30:00.000Z'],
  ])('round-trips a local reminder in %s', (timezone, expected) => {
    vi.stubEnv('TZ', timezone);
    const wallTime = { date: '2026-12-08', time: '09:30' };
    const reminderAt = todoReminderAt(wallTime);
    expect(reminderAt).toBe(expected);
    expect(todoDraftRow(todo(1, { reminderAt }))).toMatchObject(wallTime);
  });

  it('uses the app labels for one-time and repeating actions', () => {
    vi.stubEnv('TZ', 'Asia/Seoul');
    const reminderAt = '2026-12-08T09:00:00Z';
    const now = Date.parse('2026-12-08T09:01:00Z');
    expect(formatTodoSchedule(todo(1, { reminderAt }), now)).toEqual({
      label: '12/08 18:00',
      overdue: true,
      repeat: false,
    });
    expect(formatTodoSchedule(todo(1, { reminderAt, completedAt: reminderAt }), now)?.overdue).toBe(
      false,
    );
    expect(
      formatTodoSchedule(
        todo(2, {
          repeatDays: ['THU', 'MON'],
          repeatTime: '08:00:00',
          repeatUntil: '2026-12-31T14:59:59Z',
        }),
        now,
      ),
    ).toEqual({ label: '매주 월·목 오전 8:00 · 12월 31일까지', overdue: false, repeat: true });
  });
});

describe('action save plan', () => {
  it('sends deletions, updates and creations in app order and retries only unapplied steps', () => {
    const todos = [
      todo(1),
      todo(2),
      todo(3),
      todo(4, { repeatDays: ['MON'], repeatTime: '09:00' }),
    ];
    const baseline = todos.map(todoDraftRow);
    const draft = {
      baseline,
      rows: [
        { ...baseline[1]!, title: '  바꾼 액션  ' },
        baseline[2]!,
        { ...baseline[3]!, title: '반복 액션은 그대로' },
        { ...emptyRow, title: '추가 액션' },
      ],
    };
    const plan = planTodoSave(draft, todos);
    expect(plan.steps).toEqual([
      { kind: 'delete', todoId: 1 },
      { kind: 'update', todoId: 2, title: '바꾼 액션', reminderAt: null },
      { kind: 'create', draftId: 'new', title: '추가 액션', reminderAt: null },
    ]);
    const rebased = plan.steps
      .slice(0, 2)
      .reduce((current, step) => rebaseTodoDraft(current, step, { created: [] }), draft);
    expect(planTodoSave(rebased, todos.slice(1)).steps).toEqual(plan.steps.slice(2));
  });

  it('discards only blank new rows and locates the fields that must be corrected', () => {
    const todos = [
      todo(1),
      todo(2, { reminderAt: '2020-01-01T00:00:00Z' }),
      todo(3, { reminderAt: '2020-01-01T00:00:00Z' }),
    ];
    const baseline = todos.map(todoDraftRow);
    const rows = [
      { ...baseline[0]!, title: ' ' },
      { ...baseline[1]!, title: '제목만 수정' },
      baseline[2]!,
      emptyRow,
      { ...emptyRow, key: 'reminder-only', date: '2090-01-01', time: '09:00' },
      { ...emptyRow, key: 'missing-date', title: '날짜 없음', time: '09:00' },
      { ...emptyRow, key: 'missing-time', title: '시간 없음', date: '2090-01-01' },
    ];
    expect(planTodoSave({ baseline, rows }, todos)).toEqual({
      blankKeys: ['new'],
      steps: [],
      errors: [
        { key: '1', field: 'title', message: '액션 제목을 입력해 주세요' },
        { key: '2', field: 'time', message: '이미 지난 시간이에요' },
        { key: 'reminder-only', field: 'title', message: '액션 제목을 입력해 주세요' },
        { key: 'missing-date', field: 'date', message: '날짜를 선택해주세요.' },
        { key: 'missing-time', field: 'time', message: '시간을 선택해주세요.' },
      ],
    });
  });

  it('drops a past reminder on edit using the latest completion value', () => {
    const original = todo(1, { reminderAt: '2020-01-01T00:00:00Z' });
    const row = todoDraftRow(original);
    const draft = { baseline: [row], rows: [{ ...row, title: '수정한 액션' }] };
    expect(planTodoSave(draft, [original]).errors).toHaveLength(1);
    const completed = { ...original, completedAt: '2020-01-02T00:00:00Z' };
    expect(planTodoSave(draft, [completed]).steps).toEqual([
      { kind: 'update', todoId: 1, title: '수정한 액션', reminderAt: null },
    ]);
  });
});
