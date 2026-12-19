import { useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { FolderSelect, type FolderCreateResult } from '@/components/ui/folder-select';
import { Skeleton } from '@/components/ui/skeleton';
import { useCreateFolderMutation } from '@/features/save/use-create-folder-mutation';
import { ManageEditFooter, useManageEdit } from './manage-memo';
import type { ManageLeafProps } from './manage-panel';
import { useManageFoldersQuery } from './use-manage-folders-query';

export function ManageInfo({
  hostname,
  folder,
  ...props
}: ManageLeafProps & {
  hostname: string;
  folder: string;
}) {
  const { link, linkId, readOnly, drafts, onDraftsChange, onSignedOut } = props;
  const edit = useManageEdit(props, 'info');
  const folders = useManageFoldersQuery(!readOnly, drafts.authRevision);
  const createFolder = useCreateFolderMutation();
  const [creatingFolder, setCreatingFolder] = useState(false);
  const titleId = useId();
  const savedOn = new Date(link.createdAt).toLocaleDateString('en-CA').replaceAll('-', '.');
  const baseline = { title: link.title, folderId: link.folderId };
  const value = drafts.links[linkId]?.info?.value ?? baseline;
  const title = value.title.trim();
  const titleChanged = title !== link.title;
  const folderChanged = value.folderId !== link.folderId;
  const options = folders.data?.folders ?? [];
  const folderOptions = [
    ...(link.folderId !== null && !options.some(({ id }) => id === link.folderId)
      ? [{ id: String(link.folderId), name: folder }]
      : []),
    { id: '', name: '🗂️ 미분류' },
    ...options.map(({ id, name, emoji }) => ({
      id: String(id),
      name: [emoji, name].filter(Boolean).join(' '),
    })),
  ];
  const selectedId = value.folderId === null ? '' : String(value.folderId);

  function handleChange(next: typeof value) {
    edit.setFeedback(null);
    onDraftsChange((current) => ({
      ...current,
      links: {
        ...current.links,
        [linkId]: { ...current.links[linkId], info: { baseline, value: next } },
      },
    }));
  }

  async function handleCreateFolder(name: string): Promise<FolderCreateResult> {
    const result = await createFolder.mutateAsync(name);
    if (result.status === 'signed-out') onSignedOut();
    if (result.status !== 'created') return result;
    await folders.applyCreatedFolder(result);
    return { status: 'created', folder: { id: String(result.folder.id), name } };
  }

  function handleSave() {
    if (creatingFolder || !title || (!titleChanged && !folderChanged)) return;
    const fields = titleChanged
      ? { title, ...(folderChanged ? { folderId: value.folderId } : {}) }
      : { folderId: value.folderId };
    void edit.handleSave({ linkId, ...fields }, (saved) => {
      const selected = options.find(({ id }) => id === saved.folderId);
      return {
        ...(saved.title === undefined ? {} : { title: saved.title }),
        ...(folderChanged && {
          folderId: saved.folderId,
          folderName: selected?.name ?? null,
          folderEmoji: selected?.emoji ?? null,
        }),
      };
    });
  }

  return (
    <>
      <div className="manage-body">
        {!readOnly && (
          <div className="save-fields">
            <label className="save-label" htmlFor={titleId}>
              제목
            </label>
            <textarea
              id={titleId}
              className="manage-edit-input manage-title-input"
              data-manage-focus
              dir="auto"
              rows={1}
              maxLength={300}
              aria-invalid={!title || undefined}
              aria-describedby={!title ? `${titleId}-hint` : undefined}
              aria-disabled={edit.saving || undefined}
              readOnly={edit.saving}
              value={value.title}
              onChange={(event) =>
                handleChange({
                  ...value,
                  title: event.currentTarget.value.replace(/[\r\n\u2028\u2029]+/g, ' '),
                })
              }
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.nativeEvent.isComposing) event.preventDefault();
              }}
            />
            {!title && (
              <p id={`${titleId}-hint`} className="save-title-hint">
                제목을 입력해주세요
              </p>
            )}
          </div>
        )}
        <dl className="manage-facts">
          {readOnly && (
            <>
              <dt>제목</dt>
              <dd dir="auto">
                <strong>{link.title}</strong>
              </dd>
            </>
          )}
          <dt>주소</dt>
          <dd>{hostname}</dd>
          <dt>저장한 날</dt>
          <dd>{savedOn}</dd>
        </dl>
        {readOnly ? (
          <dl className="manage-folder">
            <dt>폴더</dt>
            <dd dir="auto">{folder}</dd>
          </dl>
        ) : (
          <div className="save-fields">
            <span className="save-label">폴더</span>
            {folders.isPending ? (
              <Skeleton className="save-folder-skeleton" />
            ) : folders.isError && !folders.data ? (
              <div className="save-load-failed">
                <span>폴더를 불러오지 못했어요</span>
                <Button
                  variant="ghost"
                  size="xs"
                  disabled={edit.saving}
                  onClick={() => void folders.refetch()}
                >
                  다시 시도
                </Button>
              </div>
            ) : (
              <FolderSelect
                className="manage-folder-select"
                folders={folderOptions}
                value={selectedId}
                aria-label={`폴더, ${folderOptions.find(({ id }) => id === selectedId)?.name ?? folder}`}
                placeholder={folder}
                emptyText=""
                disabled={edit.saving}
                onCreate={handleCreateFolder}
                onCreatingChange={setCreatingFolder}
                onChange={({ id }) =>
                  handleChange({ ...value, folderId: id === '' ? null : Number(id) })
                }
              />
            )}
          </div>
        )}
      </div>
      {!readOnly && (
        <ManageEditFooter
          {...edit}
          disabled={creatingFolder || !title || (!titleChanged && !folderChanged)}
          revertDisabled={creatingFolder}
          onRevert={edit.handleRevert}
          onSave={handleSave}
        />
      )}
    </>
  );
}
