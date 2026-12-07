import type { TodoDraft, TodoDraftRow } from './manage-drafts';
import type { ManageTodo, TodoStep } from './messages';

export const defaultTodoTime = '09:00';
export const pastReminderError = '이미 지난 시간이에요';

const weekdayLabels = {
  MON: '월',
  TUE: '화',
  WED: '수',
  THU: '목',
  FRI: '금',
  SAT: '토',
  SUN: '일',
};

export function todoReminderAt({ date, time }: Pick<TodoDraftRow, 'date' | 'time'>) {
  if (!date || !time) return null;
  const [year, month, day] = date.split('-').map(Number);
  const [hour, minute] = time.split(':').map(Number);
  return new Date(year!, month! - 1, day, hour, minute).toISOString();
}

export function formatTodoSchedule(todo: ManageTodo, now: number) {
  const days = Object.keys(weekdayLabels) as (keyof typeof weekdayLabels)[];
  const repeatDays = todo.repeatDays?.map((day) => day.toUpperCase()) ?? [];
  const selected = days.filter((day) => repeatDays.includes(day));
  const time = /^(\d{1,2}):(\d{1,2})/.exec(todo.repeatTime ?? '');

  if (selected.length && time) {
    const hour = Number(time[1]);
    const minute = Number(time[2]);
    if (hour < 24 && minute < 60) {
      const weekdays = selected.join(',') === 'MON,TUE,WED,THU,FRI';
      const weekend = selected.join(',') === 'SAT,SUN';
      const dayLabel =
        selected.length === 7
          ? '매일'
          : weekdays
            ? '평일'
            : weekend
              ? '주말'
              : `매주 ${selected.map((day) => weekdayLabels[day]).join('·')}`;
      const until = todo.repeatUntil ? new Date(todo.repeatUntil) : null;
      const untilLabel =
        until && Number.isFinite(until.getTime())
          ? ` · ${until.getMonth() + 1}월 ${until.getDate()}일까지`
          : '';
      return {
        repeat: true,
        overdue: !todo.completedAt && !!until && until.getTime() < now,
        label: `${dayLabel} ${hour < 12 ? '오전' : '오후'} ${hour % 12 || 12}:${String(minute).padStart(2, '0')}${untilLabel}`,
      };
    }
  }

  const reminder = todo.reminderAt ? new Date(todo.reminderAt) : null;
  if (!reminder || !Number.isFinite(reminder.getTime())) return;
  const date = reminder.toLocaleDateString('en-US', { month: '2-digit', day: '2-digit' });
  const clock = reminder.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  return {
    repeat: false,
    overdue: !todo.completedAt && reminder.getTime() <= now,
    label: `${date} ${clock}`,
  };
}

export type TodoDraftField = 'title' | 'date' | 'time';

export interface TodoDraftError {
  key: string;
  field: TodoDraftField;
  message: string;
}

export function planTodoSave(draft: TodoDraft, todos: ManageTodo[], now = Date.now()) {
  const todosById = new Map(todos.map((todo) => [todo.id, todo]));
  const baseline = new Map(draft.baseline.map((row) => [row.key, row]));
  const rowKeys = new Set(draft.rows.map((row) => row.key));
  const deletes: TodoStep[] = [];
  const updates: TodoStep[] = [];
  const creates: TodoStep[] = [];
  const errors: TodoDraftError[] = [];
  const blankKeys: string[] = [];

  for (const row of draft.baseline) {
    const todo = row.todoId === undefined ? undefined : todosById.get(row.todoId);
    if (todo && !todo.repeatDays?.length && !rowKeys.has(row.key)) {
      deletes.push({ kind: 'delete', todoId: todo.id });
    }
  }

  for (const { key, todoId, date, time, title: rawTitle } of draft.rows) {
    const todo = todoId === undefined ? undefined : todosById.get(todoId);
    if (todo?.repeatDays?.length) continue;
    const title = rawTitle.trim();
    const saved = baseline.get(key);
    if (saved && saved.title.trim() === title && saved.date === date && saved.time === time) {
      continue;
    }
    if (!saved && !title && !date && !time) {
      blankKeys.push(key);
      continue;
    }

    const reminderAt = todoReminderAt({ date, time });
    const past = reminderAt !== null && Date.parse(reminderAt) <= now;
    if (!title) {
      errors.push({ key, field: 'title', message: '액션 제목을 입력해 주세요' });
    } else if (!date && time) {
      errors.push({ key, field: 'date', message: '날짜를 선택해주세요.' });
    } else if (date && !time) {
      errors.push({ key, field: 'time', message: '시간을 선택해주세요.' });
    } else if (past && !todo?.completedAt) {
      errors.push({ key, field: 'time', message: pastReminderError });
    } else {
      const payload = { title, reminderAt: past ? null : reminderAt };
      if (todoId === undefined) creates.push({ kind: 'create', draftId: key, ...payload });
      else updates.push({ kind: 'update', todoId, ...payload });
    }
  }

  return { steps: [...deletes, ...updates, ...creates], errors, blankKeys };
}
