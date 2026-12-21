import { useMutationState, useQueryClient } from '@tanstack/react-query';
import {
  Check,
  ChevronUp,
  Clock,
  LoaderCircle,
  Pencil,
  Plus,
  Repeat,
  Trash2,
  X,
} from 'lucide-react';
import { useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { requestCompleteAction, requestSaveActions } from './client/manage-client';
import {
  clearDraft,
  hasDraft,
  rebaseActionDraft,
  actionDraftRow,
  type ActionDraftRow,
} from './manage-drafts';
import type { ManageLeafProps } from './manage-panel';
import type {
  ManageCompleteActionRequest,
  ManageDetailResult,
  ManageSaveActionsRequest,
  ManageSaveActionsResult,
  ManageAction,
  ActionStep,
} from './messages';
import {
  defaultActionTime,
  formatActionSchedule,
  pastReminderError,
  planActionSave,
  actionReminderAt,
  type ActionDraftError,
  type ActionDraftField,
} from './action-drafts';
import { useCompleteActionMutation } from './use-complete-action-mutation';
import { useSaveActionsMutation } from './use-save-actions-mutation';

export interface ManageActionsHandle {
  handleEscape: () => boolean;
}

const collapseLabel = '접기';
const lockedCheckDescription = '접으면 완료를 표시할 수 있어요';
const savedLabel = '저장했어요';
const saveFailure = '액션을 저장하지 못했어요. 잠시 후 다시 시도해주세요.';
const rowFailure = '저장하지 못한 액션이에요';
const scrollOptions: ScrollIntoViewOptions & { container: 'nearest' } = {
  block: 'nearest',
  container: 'nearest',
};

type SaveFeedback =
  { kind: 'saved' | 'failed' } | { kind: 'partial'; savedKeys: string[]; failedKey: string };

type FocusTarget = { key: string; field: ActionDraftField | 'expand'; showAdd?: boolean };

function applySavedStep(
  actions: ManageAction[],
  step: ActionStep,
  created: ManageSaveActionsResult['created'],
): ManageAction[] {
  if (step.kind === 'delete') return actions.filter(({ id }) => id !== step.actionId);
  const { title, reminderAt } = step;
  if (step.kind === 'update') {
    return actions.map((action) =>
      action.id === step.actionId ? { ...action, title, reminderAt } : action,
    );
  }
  const id = created.find(({ draftId }) => draftId === step.draftId)?.id;
  if (id === undefined || actions.some((action) => action.id === id)) return actions;
  return [
    ...actions,
    {
      id,
      title,
      reminderAt,
      completedAt: null,
      repeatUntil: null,
      repeatDays: null,
      repeatTime: null,
    },
  ];
}

export function ManageActions({
  link,
  linkId,
  canFocus,
  drafts,
  readOnly,
  onDraftsChange,
  onActivity,
  onMissing,
  onSignedOut,
  onAnnounce,
  ref,
  now,
}: ManageLeafProps & { now: number; ref?: Ref<ManageActionsHandle> }) {
  const root = useRef<HTMLDivElement>(null);
  const add = useRef<HTMLButtonElement>(null);
  const checkAlert = useRef<HTMLParagraphElement>(null);
  const [openKeys, setOpenKeys] = useState<string[]>([]);
  const [focusTarget, setFocusTarget] = useState<FocusTarget>();
  const [checkFailures, setCheckFailures] = useState<number[]>([]);
  const [errors, setErrors] = useState<ActionDraftError[]>([]);
  const [feedback, setFeedback] = useState<SaveFeedback>();
  const queryClient = useQueryClient();
  const { mutateAsync: complete } = useCompleteActionMutation();
  const { mutateAsync: save } = useSaveActionsMutation();
  const pending = useMutationState({
    filters: {
      status: 'pending',
      predicate: ({ options, state }) =>
        (options.mutationFn === requestCompleteAction ||
          options.mutationFn === requestSaveActions) &&
        (state.variables as ManageCompleteActionRequest | ManageSaveActionsRequest).linkId ===
          linkId,
    },
    select: ({ state }) =>
      state.variables as ManageCompleteActionRequest | ManageSaveActionsRequest,
  });
  const saving = pending.some((request) => 'steps' in request);
  const checks = pending.filter((request) => 'actionId' in request);
  const draft = readOnly ? undefined : drafts.links[linkId]?.actions;
  const baseline = draft?.baseline ?? link.actions.map(actionDraftRow);
  const rows = draft?.rows ?? baseline;
  const dirty = hasDraft(drafts, linkId, 'actions');
  const actions = new Map(link.actions.map((action) => [action.id, action]));
  const today = new Date(now).toLocaleDateString('en-CA');
  const failedKey = feedback?.kind === 'partial' ? feedback.failedKey : undefined;
  const failedDelete = !rows.some(({ key }) => key === failedKey)
    ? baseline.find(({ key }) => key === failedKey)
    : undefined;

  useLayoutEffect(() => {
    if (!focusTarget || canFocus?.() === false) return;
    const row = root.current?.querySelector(`[data-action-key="${CSS.escape(focusTarget.key)}"]`);
    const target = row?.querySelector<HTMLElement>(`[data-action-field="${focusTarget.field}"]`);
    target?.focus({ preventScroll: true });
    (focusTarget.showAdd ? add.current : target)?.scrollIntoView(scrollOptions);
  }, [canFocus, focusTarget]);

  useLayoutEffect(() => {
    if (checkFailures.length) {
      checkAlert.current?.scrollIntoView(scrollOptions);
    }
  }, [checkFailures]);

  function handleCollapse(key: string) {
    setOpenKeys((current) => current.filter((open) => open !== key));
    setFocusTarget({ key, field: 'expand' });
  }

  useImperativeHandle(ref, () => ({
    handleEscape() {
      const dom = root.current?.getRootNode() as Document | ShadowRoot | undefined;
      const activeKey =
        dom?.activeElement?.closest<HTMLElement>('[data-action-key]')?.dataset.actionKey;
      const key = activeKey && openKeys.includes(activeKey) ? activeKey : openKeys.at(-1);
      if (!key) return false;
      handleCollapse(key);
      return true;
    },
  }));

  function handleRowsChange(nextRows: ActionDraftRow[], key?: string) {
    onDraftsChange((current) => ({
      ...current,
      links: {
        ...current.links,
        [linkId]: { ...current.links[linkId], actions: { baseline, rows: nextRows } },
      },
    }));
    setFeedback(undefined);
    setErrors((current) => current.filter((error) => error.key !== key));
  }

  function handleChange(row: ActionDraftRow, field: ActionDraftField, value: string) {
    const next = { ...row, [field]: value };
    if (field === 'date' && value && !row.time) next.time = defaultActionTime;
    if (field === 'time' && value && !row.date) next.date = today;
    handleRowsChange(
      rows.map((item) => (item.key === row.key ? next : item)),
      row.key,
    );
  }

  function handleAdd() {
    const key = crypto.randomUUID();
    handleRowsChange([...rows, { key, title: '', date: '', time: '' }]);
    setOpenKeys((current) => [...current, key]);
    setFocusTarget({ key, field: 'title', showAdd: true });
  }

  function handleRevert() {
    onDraftsChange((current) => clearDraft(current, linkId, 'actions'));
    setOpenKeys([]);
    setErrors([]);
    setFeedback(undefined);
  }

  function updateActions(update: (items: ManageAction[]) => ManageAction[]) {
    queryClient.setQueriesData<ManageDetailResult>(
      { queryKey: ['manage', 'link', linkId, drafts.authRevision] },
      (current) =>
        current?.status === 'ready'
          ? { status: 'ready', link: { ...current.link, actions: update(current.link.actions) } }
          : current,
    );
  }

  async function handleComplete(action: ManageAction) {
    if (
      queryClient.isMutating({
        predicate: ({ options, state }) =>
          options.mutationFn === requestCompleteAction &&
          (state.variables as ManageCompleteActionRequest).actionId === action.id,
      })
    )
      return;
    setCheckFailures((current) => current.filter((id) => id !== action.id));
    const result = await complete({
      linkId,
      actionId: action.id,
      isCompleted: !action.completedAt,
    }).catch(() => ({ status: 'failed' as const }));
    if (result.status === 'saved') {
      updateActions((items) =>
        items.map((item) =>
          item.id === action.id ? { ...item, completedAt: result.completedAt } : item,
        ),
      );
    } else if (result.status === 'not-found') {
      onMissing();
    } else if (result.status === 'signed-out') {
      onSignedOut();
    } else {
      setCheckFailures((current) => [...current, action.id]);
    }
  }

  async function handleSave() {
    if (
      !draft ||
      !dirty ||
      queryClient.isMutating({
        predicate: ({ options, state }) =>
          options.mutationFn === requestSaveActions &&
          (state.variables as ManageSaveActionsRequest).linkId === linkId,
      })
    )
      return;
    const { steps, errors, blankKeys } = planActionSave(draft, link.actions);
    const keptRows = rows.filter(({ key }) => !blankKeys.includes(key));
    if (blankKeys.length) {
      handleRowsChange(keptRows);
      setOpenKeys((current) => current.filter((key) => !blankKeys.includes(key)));
    }
    setFeedback(undefined);
    setErrors(errors);
    const firstError = errors[0];
    if (firstError) {
      setOpenKeys((current) => [...new Set([...current, ...errors.map(({ key }) => key)])]);
      setFocusTarget(firstError);
      return;
    }
    if (!steps.length) {
      onDraftsChange((current) => clearDraft(current, linkId, 'actions'));
      return;
    }

    onActivity('saving');
    const result: ManageSaveActionsResult = await save({ linkId, steps }).catch(() => ({
      status: 'failed',
      done: 0,
      created: [],
    }));
    if (result.status === 'signed-out') {
      onSignedOut();
      return;
    }
    if (result.status === 'not-found') {
      onActivity('error');
      onMissing();
      return;
    }
    const applied = steps.slice(0, result.done);
    if (applied.length) {
      onDraftsChange((current) => {
        if (result.status === 'saved') return clearDraft(current, linkId, 'actions');
        const currentDraft = current.links[linkId]?.actions;
        if (!currentDraft) return current;
        const rebased = applied.reduce(
          (draft, step) => rebaseActionDraft(draft, step, result),
          currentDraft,
        );
        return {
          ...current,
          links: {
            ...current.links,
            [linkId]: { ...current.links[linkId], actions: rebased },
          },
        };
      });
      updateActions((items) =>
        applied.reduce((actions, step) => applySavedStep(actions, step, result.created), items),
      );
    }
    if (result.status === 'saved') {
      setOpenKeys([]);
      setFeedback({ kind: 'saved' });
      onAnnounce(savedLabel);
      onActivity('archive_success');
      return;
    }
    onActivity('error');
    const remaining = steps.slice(result.done);
    const failed = remaining[0];
    if (!failed) {
      setFeedback({ kind: 'failed' });
      return;
    }
    const keyOf = (step: ActionStep) =>
      step.kind === 'create' ? step.draftId : String(step.actionId);
    const failedKey = keyOf(failed);
    const pastTime = result.status === 'past-time' && failed.kind !== 'delete';
    if (applied.length) {
      setFeedback({
        kind: 'partial',
        savedKeys: applied.flatMap((step) =>
          step.kind === 'create'
            ? result.created
                .filter(({ draftId }) => draftId === step.draftId)
                .map(({ id }) => String(id))
            : [keyOf(step)],
        ),
        failedKey,
      });
      setOpenKeys(remaining.filter((step) => step.kind !== 'delete').map(keyOf));
    } else if (!pastTime) {
      setFeedback({ kind: 'failed' });
      return;
    }
    if (pastTime) {
      const error = { key: failedKey, field: 'time', message: pastReminderError } as const;
      setErrors([error]);
      setOpenKeys((current) => (current.includes(failedKey) ? current : [...current, failedKey]));
      setFocusTarget(error);
    } else {
      setFocusTarget({ key: failedKey, field: 'title' });
    }
  }

  return (
    <>
      <div ref={root} className="manage-body">
        {checkFailures.length > 0 && (
          <p ref={checkAlert} className="manage-action-alert" role="alert">
            완료 표시를 바꾸지 못했어요
          </p>
        )}
        {rows.length === 0 && !failedDelete && (
          <p className="manage-actions-empty">아직 액션이 없어요</p>
        )}
        {(rows.length > 0 || failedDelete) && (
          <ul className="manage-actions-list">
            {(failedDelete ? [...rows, failedDelete] : rows).map((row, index) => {
              const action = row.actionId === undefined ? undefined : actions.get(row.actionId);
              const check = checks.find(({ actionId }) => row.actionId === actionId);
              const completed = check?.isCompleted ?? Boolean(action?.completedAt);
              const repeating = !!action?.repeatDays?.length;
              const expanded = openKeys.includes(row.key) || row === failedDelete;
              const failed = row.key === failedKey;
              const settled = feedback?.kind === 'partial' && feedback.savedKeys.includes(row.key);
              const error = errors.find(({ key }) => key === row.key);
              const failedNotice = failed && error?.message !== pastReminderError;
              const reminderAt = actionReminderAt(row);
              const overdue =
                expanded && !completed && !!reminderAt && Date.parse(reminderAt) <= now;
              const schedule = formatActionSchedule(
                {
                  id: action?.id ?? 0,
                  title: row.title,
                  reminderAt,
                  repeatDays: action?.repeatDays ?? null,
                  repeatTime: action?.repeatTime ?? null,
                  repeatUntil: action?.repeatUntil ?? null,
                  completedAt: completed
                    ? (action?.completedAt ?? reminderAt ?? new Date(now).toISOString())
                    : null,
                },
                now,
              );
              const checkLocked = expanded || !action || !!check || saving;
              const checkbox = (
                <button
                  type="button"
                  className="manage-action-check"
                  role="checkbox"
                  aria-label={row.title.trim() || '액션 제목'}
                  aria-checked={completed}
                  aria-disabled={checkLocked || undefined}
                  aria-description={expanded ? lockedCheckDescription : undefined}
                  title={expanded ? lockedCheckDescription : undefined}
                  disabled={readOnly}
                  data-manage-focus={index === 0 && !readOnly ? '' : undefined}
                  onClick={() => {
                    if (action && !checkLocked) void handleComplete(action);
                  }}
                >
                  {completed && <Check size={12} aria-hidden="true" />}
                </button>
              );
              const Summary = readOnly || repeating ? 'div' : 'button';
              const errorId = `manage-action-error-${row.key}`;
              return (
                <li
                  key={row.key}
                  className="manage-action"
                  data-action-key={row.key}
                  data-completed={completed}
                  data-expanded={expanded || undefined}
                  data-failed={failed || checkFailures.includes(action?.id ?? 0) || undefined}
                  data-settled={settled || undefined}
                >
                  {expanded ? (
                    <>
                      <div className="manage-action-line">
                        {checkbox}
                        <Input
                          size="sm"
                          placeholder="액션 제목"
                          aria-label="액션 제목"
                          aria-invalid={error?.field === 'title' || undefined}
                          aria-describedby={
                            failedNotice || error?.field === 'title' ? errorId : undefined
                          }
                          data-action-field="title"
                          dir="auto"
                          maxLength={50}
                          value={row.title}
                          readOnly={row === failedDelete}
                          disabled={saving}
                          onChange={(event) =>
                            handleChange(row, 'title', event.currentTarget.value)
                          }
                        />
                        {row !== failedDelete && (
                          <Button
                            size="icon"
                            variant="ghost"
                            className="manage-action-fold"
                            aria-label={collapseLabel}
                            aria-expanded="true"
                            disabled={saving}
                            onClick={() => handleCollapse(row.key)}
                          >
                            <ChevronUp aria-hidden="true" />
                          </Button>
                        )}
                      </div>
                      {(failedNotice || error?.field === 'title') && (
                        <p id={errorId} className="manage-action-error">
                          {failedNotice ? rowFailure : error?.message}
                        </p>
                      )}
                      {row !== failedDelete && (
                        <>
                          <div className="manage-action-when">
                            <label htmlFor={`manage-date-${row.key}`}>날짜</label>
                            <Input
                              id={`manage-date-${row.key}`}
                              size="sm"
                              type="date"
                              lang="ko"
                              min={today}
                              value={row.date}
                              data-action-field="date"
                              disabled={saving}
                              aria-invalid={error?.field === 'date' || undefined}
                              aria-describedby={
                                error?.field === 'date' ? `${errorId}-schedule` : undefined
                              }
                              onChange={(event) =>
                                handleChange(row, 'date', event.currentTarget.value)
                              }
                            />
                            <label htmlFor={`manage-time-${row.key}`}>시간</label>
                            <Input
                              id={`manage-time-${row.key}`}
                              size="sm"
                              type="time"
                              lang="ko"
                              value={row.time}
                              data-action-field="time"
                              disabled={saving}
                              aria-invalid={error?.field === 'time' || undefined}
                              aria-describedby={
                                error?.field === 'time' || overdue
                                  ? `${errorId}-schedule`
                                  : undefined
                              }
                              onChange={(event) =>
                                handleChange(row, 'time', event.currentTarget.value)
                              }
                            />
                          </div>
                          {(overdue || (error && error.field !== 'title')) && (
                            <p id={`${errorId}-schedule`} className="manage-action-error">
                              {error && error.field !== 'title' ? error.message : pastReminderError}
                            </p>
                          )}
                          <div className="manage-action-tools">
                            {(row.date || row.time) && (
                              <Button
                                size="xs"
                                variant="ghost"
                                disabled={saving}
                                onClick={() =>
                                  handleRowsChange(
                                    rows.map((item) =>
                                      item.key === row.key ? { ...item, date: '', time: '' } : item,
                                    ),
                                    row.key,
                                  )
                                }
                              >
                                <X aria-hidden="true" /> 알림 지우기
                              </Button>
                            )}
                            <Button
                              size="xs"
                              variant="ghost"
                              className="manage-action-delete"
                              disabled={saving}
                              onClick={() => {
                                handleRowsChange(
                                  rows.filter(({ key }) => key !== row.key),
                                  row.key,
                                );
                                setOpenKeys((current) => current.filter((key) => key !== row.key));
                              }}
                            >
                              <Trash2 aria-hidden="true" /> 삭제
                            </Button>
                          </div>
                        </>
                      )}
                    </>
                  ) : (
                    <>
                      {checkbox}
                      <Summary
                        className="manage-action-content"
                        {...(Summary === 'button' && {
                          type: 'button',
                          'aria-disabled': saving || undefined,
                          'aria-expanded': false,
                          'data-action-field': 'expand',
                          onClick: () => {
                            if (saving) return;
                            setOpenKeys((current) => [...current, row.key]);
                            setFocusTarget({ key: row.key, field: 'title' });
                          },
                        })}
                      >
                        <span className="manage-action-title" dir="auto">
                          {row.title || '액션 제목'}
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
                        {repeating && (
                          <span className="manage-action-schedule">
                            반복 액션은 앱에서 고칠 수 있어요
                          </span>
                        )}
                        {Summary === 'button' && (
                          <Pencil className="manage-action-pencil" size={13} aria-hidden="true" />
                        )}
                        {settled && (
                          <span className="manage-action-saved">
                            <Check size={12} aria-hidden="true" /> {savedLabel}
                          </span>
                        )}
                      </Summary>
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {!readOnly && (
          <Button
            ref={add}
            size="xs"
            variant="ghost"
            className="manage-action-add"
            data-manage-focus={rows.length === 0 ? '' : undefined}
            disabled={saving}
            onClick={handleAdd}
          >
            <Plus aria-hidden="true" /> 액션 추가
          </Button>
        )}
      </div>
      {!readOnly && (
        <div className="manage-footer manage-actions-footer">
          {feedback?.kind === 'failed' && (
            <p className="manage-action-alert" role="alert">
              {saveFailure}
            </p>
          )}
          <div className="manage-actions-buttons">
            {dirty && (
              <div className="manage-actions-draft">
                저장 전
                <Button size="xs" variant="ghost" disabled={saving} onClick={handleRevert}>
                  되돌리기
                </Button>
              </div>
            )}
            {feedback?.kind === 'saved' && (
              <span className="manage-action-saved">
                <Check size={12} aria-hidden="true" /> {savedLabel}
              </span>
            )}
            <Button
              size="sm"
              className="manage-action-save"
              disabled={!dirty}
              aria-disabled={saving || undefined}
              aria-busy={saving || undefined}
              onClick={() => void handleSave()}
            >
              {saving && <LoaderCircle className="save-spinner" aria-hidden="true" />}
              {saving ? '저장하는 중' : '저장'}
            </Button>
          </div>
        </div>
      )}
    </>
  );
}
