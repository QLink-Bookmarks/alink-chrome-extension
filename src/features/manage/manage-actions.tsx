import { Check, Clock, Repeat } from 'lucide-react';
import type { Ref } from 'react';
import type { ManageLeafProps } from './manage-panel';
import type { ManageTodo } from './messages';

export interface ManageActionsHandle {
  handleEscape: () => boolean;
}

const weekdayLabels = {
  MON: '월',
  TUE: '화',
  WED: '수',
  THU: '목',
  FRI: '금',
  SAT: '토',
  SUN: '일',
};

function formatTodoSchedule(todo: ManageTodo, now: number) {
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

export function ManageActions({
  link: { todos },
  now,
}: ManageLeafProps & { now: number; ref?: Ref<ManageActionsHandle> }) {
  return (
    <div className="manage-body">
      {todos.length === 0 ? (
        <p className="manage-actions-empty">아직 액션이 없어요</p>
      ) : (
        <ul className="manage-actions-list">
          {todos.map((todo) => {
            const schedule = formatTodoSchedule(todo, now);
            const completed = !!todo.completedAt;
            return (
              <li key={todo.id} className="manage-action" data-completed={completed}>
                <button
                  type="button"
                  className="manage-action-check"
                  role="checkbox"
                  aria-label={todo.title}
                  aria-checked={completed}
                  disabled
                >
                  {completed && <Check size={12} aria-hidden="true" />}
                </button>
                <div className="manage-action-content">
                  <span className="manage-action-title" dir="auto">
                    {todo.title}
                  </span>
                  {schedule && (
                    <span className="manage-action-schedule" data-overdue={schedule.overdue}>
                      {schedule.repeat ? (
                        <Repeat size={12} aria-hidden="true" />
                      ) : (
                        <Clock size={12} aria-hidden="true" />
                      )}
                      {schedule.label}
                      {schedule.overdue && ' (지남)'}
                    </span>
                  )}
                  {schedule?.repeat && (
                    <span className="manage-action-schedule">
                      반복 액션은 앱에서 고칠 수 있어요
                    </span>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
