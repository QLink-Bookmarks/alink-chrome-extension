import type { ManageAction } from '@/features/manage/messages';

export { shortenLinkTitle as previewTitle } from '@/features/save/saved-liner';

const dayMs = 24 * 60 * 60_000;

export function orderActions(actions: readonly ManageAction[]): ManageAction[] {
  return [
    ...actions.filter(({ completedAt }) => completedAt == null),
    ...actions.filter(({ completedAt }) => completedAt != null),
  ];
}

export function summarizeActions(actions: readonly ManageAction[], now: number) {
  if (actions.length === 0) return null;

  let normal = 0;
  let dueSoon = 0;
  let overdue = 0;
  for (const { completedAt, reminderAt } of actions) {
    if (completedAt != null) continue;
    const reminder = reminderAt == null ? NaN : Date.parse(reminderAt);
    if (reminder < now) overdue += 1;
    else if (reminder < now + dayMs) dueSoon += 1;
    else normal += 1;
  }

  const allDone = normal + dueSoon + overdue === 0;
  const counts = [
    [normal, '액션'],
    [dueSoon, '임박'],
    [overdue, '기한 지남'],
  ] as const;
  const label = allDone
    ? '액션 모두 완료'
    : counts
        .filter(([count]) => count > 0)
        .map(([count, name]) => `${name} ${count}개`)
        .join(', ');

  return { normal, dueSoon, overdue, allDone, label };
}

export function shortenMemo(memo: string): string {
  const singleLine = memo.replace(/\s+/g, ' ');
  const graphemes = Array.from(
    new Intl.Segmenter('ko', { granularity: 'grapheme' }).segment(singleLine),
    ({ segment }) => segment,
  );
  return graphemes.length > 15 ? `${graphemes.slice(0, 15).join('')}...` : singleLine;
}
