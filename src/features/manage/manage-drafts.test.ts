import { describe, expect, it } from 'vitest';
import {
  clearDraft,
  hasDraft,
  rebaseTodoDraft,
  reconcileDrafts,
  todoDraftRow,
  type ManageDrafts,
} from './manage-drafts';
import type { ManageLink, ManageTodo } from './messages';

const todo: ManageTodo = {
  id: 5,
  title: 'Original action',
  reminderAt: null,
  completedAt: null,
  repeatDays: null,
  repeatTime: null,
  repeatUntil: null,
};
const link: ManageLink = {
  id: 1,
  title: 'Original title',
  url: 'https://example.com',
  createdAt: '2026-12-07T00:00:00Z',
  memo: null,
  folderId: null,
  folderName: null,
  folderEmoji: null,
  isOwner: true,
  todos: [todo],
};
const row = todoDraftRow(todo);
const drafts: ManageDrafts = {
  revision: 2,
  authRevision: 3,
  links: {
    1: {
      info: {
        baseline: { title: link.title, folderId: null },
        value: { title: 'New title', folderId: 2 },
      },
      memo: { baseline: '', value: 'New memo' },
      todos: { baseline: [row], rows: [{ ...row, title: 'New action' }] },
    },
  },
};

describe('management drafts', () => {
  it('keeps drafts when the baseline matches, including null memo and completion updates', () => {
    const updated = { ...link, todos: [{ ...todo, completedAt: '2026-12-07T00:00:00Z' }] };
    expect(reconcileDrafts(drafts, updated)).toBe(drafts);
    expect(hasDraft(drafts, link.id, 'info')).toBe(true);
    expect(hasDraft(drafts, link.id, 'memo')).toBe(true);
    expect(hasDraft(drafts, link.id, 'actions')).toBe(true);
    expect(hasDraft(clearDraft(drafts, link.id, 'memo'), link.id, 'memo')).toBe(false);
    expect(clearDraft(drafts, link.id).links).toEqual({});
  });

  it.each([{ title: 'Title from app' }, { folderId: 3 }])(
    'discards the whole info draft when one value differs: %j',
    (changed) => {
      const updated = reconcileDrafts(drafts, { ...link, ...changed });
      expect(updated.links[1]?.info).toBeUndefined();
      expect(updated.links[1]?.memo).toBe(drafts.links[1]?.memo);
      expect(updated.links[1]?.todos).toBe(drafts.links[1]?.todos);
    },
  );

  it.each(
    [
      [],
      [{ ...todo, id: 6 }],
      [{ ...todo, title: 'Action from app' }],
      [{ ...todo, reminderAt: '2026-12-08T00:00:00Z' }],
    ].map((todos) => ({ todos })),
  )('drops the action draft when the saved rows differ: %j', ({ todos }) => {
    const updated = reconcileDrafts(drafts, { ...link, todos, memo: 'Memo from app' });
    expect(updated.links[1]?.todos).toBeUndefined();
    expect(updated.links[1]?.memo).toBeUndefined();
    expect(updated.links[1]?.info).toBe(drafts.links[1]?.info);
  });

  it('rebases successful deletes, updates and creates before reconciling a partial save', () => {
    const deleted = { ...row, key: '4', todoId: 4 };
    const failed = { ...row, key: '6', todoId: 6 };
    const newRow = { key: 'new', title: 'Created', date: '', time: '' };
    const draft = {
      baseline: [deleted, row, failed],
      rows: [{ ...row, title: ' Updated ' }, { ...failed, title: 'Pending' }, newRow],
    };
    const result = { created: [{ draftId: 'new', id: 7 }] };
    const afterDelete = rebaseTodoDraft(draft, { kind: 'delete', todoId: 4 }, result);
    const afterUpdate = rebaseTodoDraft(
      afterDelete,
      { kind: 'update', todoId: 5, title: 'Updated', reminderAt: null },
      result,
    );
    const afterCreate = rebaseTodoDraft(
      afterUpdate,
      { kind: 'create', draftId: 'new', title: 'Created', reminderAt: null },
      result,
    );
    const pending = { ...drafts, links: { 1: { todos: afterCreate } } };
    expect(afterCreate.rows).toEqual([
      { ...row, title: 'Updated' },
      { ...failed, title: 'Pending' },
      { ...newRow, key: '7', todoId: 7 },
    ]);
    expect(
      reconcileDrafts(pending, {
        ...link,
        todos: [
          { ...todo, title: 'Updated' },
          { ...todo, id: 6 },
          { ...todo, id: 7, title: 'Created' },
        ],
      }),
    ).toBe(pending);
  });
});
