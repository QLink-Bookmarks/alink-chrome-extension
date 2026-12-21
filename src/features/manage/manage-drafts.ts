import type { ManageLink, ManageSaveActionsResult, ManageAction, ActionStep } from './messages';
import type { ManageEntry } from './manage-route';

export interface ActionDraftRow {
  key: string;
  actionId?: number;
  title: string;
  date: string;
  time: string;
}

interface InfoValue {
  title: string;
  folderId: number | null;
}

export interface ActionDraft {
  baseline: ActionDraftRow[];
  rows: ActionDraftRow[];
}

interface LinkDrafts {
  info?: { baseline: InfoValue; value: InfoValue };
  memo?: { baseline: string; value: string };
  actions?: ActionDraft;
}

export interface ManageDrafts {
  revision: number;
  authRevision: number;
  links: Record<number, LinkDrafts>;
}

const draftKeys = { info: 'info', memo: 'memo', actions: 'actions' } as const;

function sameInfo(left: InfoValue, right: InfoValue): boolean {
  return left.title === right.title && left.folderId === right.folderId;
}

function sameRows(left: ActionDraftRow[], right: ActionDraftRow[]): boolean {
  return (
    left.length === right.length &&
    left.every((row, index) => {
      const other = right[index];
      return (
        other &&
        row.actionId === other.actionId &&
        row.title === other.title &&
        row.date === other.date &&
        row.time === other.time
      );
    })
  );
}

export function actionDraftRow({
  id,
  title,
  reminderAt,
}: Pick<ManageAction, 'id' | 'title' | 'reminderAt'>): ActionDraftRow {
  const reminder = reminderAt ? new Date(reminderAt) : null;
  return {
    key: String(id),
    actionId: id,
    title,
    date: reminder?.toLocaleDateString('en-CA') ?? '',
    time: reminder?.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) ?? '',
  };
}

export function hasDraft(drafts: ManageDrafts, linkId: number, screen: ManageEntry): boolean {
  const draft = drafts.links[linkId];
  if (screen === 'info') return !!draft?.info && !sameInfo(draft.info.baseline, draft.info.value);
  if (screen === 'memo') return !!draft?.memo && draft.memo.baseline !== draft.memo.value;
  return !!draft?.actions && !sameRows(draft.actions.baseline, draft.actions.rows);
}

export function clearDraft(
  drafts: ManageDrafts,
  linkId: number,
  screen?: ManageEntry,
): ManageDrafts {
  const link = drafts.links[linkId];
  if (!link) return drafts;
  const links = { ...drafts.links };
  if (screen) {
    const key = draftKeys[screen];
    if (!link[key]) return drafts;
    const updated = { ...link };
    delete updated[key];
    if (updated.info || updated.memo || updated.actions)
      return { ...drafts, links: { ...links, [linkId]: updated } };
  }
  delete links[linkId];
  return { ...drafts, links };
}

export function reconcileDrafts(drafts: ManageDrafts, link: ManageLink): ManageDrafts {
  const draft = drafts.links[link.id];
  if (!draft) return drafts;
  let updated = drafts;
  if (draft.info && !sameInfo(draft.info.baseline, link))
    updated = clearDraft(updated, link.id, 'info');
  if (draft.memo && draft.memo.baseline !== (link.memo ?? ''))
    updated = clearDraft(updated, link.id, 'memo');
  if (draft.actions && !sameRows(draft.actions.baseline, link.actions.map(actionDraftRow))) {
    updated = clearDraft(updated, link.id, 'actions');
  }
  return updated;
}

export function rebaseActionDraft(
  draft: ActionDraft,
  step: ActionStep,
  result: Pick<ManageSaveActionsResult, 'created'>,
): ActionDraft {
  if (step.kind === 'delete') {
    return {
      baseline: draft.baseline.filter(({ actionId }) => actionId !== step.actionId),
      rows: draft.rows.filter(({ actionId }) => actionId !== step.actionId),
    };
  }

  const id =
    step.kind === 'update'
      ? step.actionId
      : result.created.find(({ draftId }) => draftId === step.draftId)?.id;
  if (id === undefined) return draft;
  const saved = actionDraftRow({ id, title: step.title, reminderAt: step.reminderAt });
  if (step.kind === 'update') {
    return {
      baseline: draft.baseline.map((row) => (row.actionId === id ? saved : row)),
      rows: draft.rows.map((row) => (row.actionId === id ? saved : row)),
    };
  }
  return {
    baseline: [...draft.baseline, saved],
    rows: draft.rows.map((row) => (row.key === step.draftId ? saved : row)),
  };
}
