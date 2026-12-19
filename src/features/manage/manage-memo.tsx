import { useIsMutating, useQueryClient, type MutationFilters } from '@tanstack/react-query';
import { Check, CircleAlert, LoaderCircle } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { requestUpdateManageLink } from './client/manage-client';
import { clearDraft, hasDraft } from './manage-drafts';
import type { ManageLeafProps } from './manage-panel';
import type {
  ManageDetailResult,
  ManageLink,
  ManageUpdateLinkInput,
  ManageUpdateLinkResult,
} from './messages';
import { useUpdateManageLinkMutation } from './use-update-manage-link-mutation';

type EditScreen = 'info' | 'memo';
type SavedLink = Extract<ManageUpdateLinkResult, { status: 'saved' }>;
type Feedback = 'saved' | 'failed' | null;

const savedMessage = '저장했어요';

export function useManageEdit(
  {
    linkId,
    drafts,
    onDraftsChange,
    onActivity,
    onAnnounce,
    onMissing,
    onSignedOut,
  }: ManageLeafProps,
  screen: EditScreen,
) {
  const queryClient = useQueryClient();
  const mutation = useUpdateManageLinkMutation();
  const filter: MutationFilters = {
    predicate: ({ options, state }) =>
      options.mutationFn === requestUpdateManageLink &&
      (state.variables as ManageUpdateLinkInput | undefined)?.linkId === linkId,
  };
  const saving = useIsMutating(filter) > 0;
  const changed = hasDraft(drafts, linkId, screen);
  const [feedback, setFeedback] = useState<Feedback>(null);

  function handleRevert() {
    onDraftsChange((current) => clearDraft(current, linkId, screen));
    setFeedback(null);
  }

  async function handleSave(
    input: ManageUpdateLinkInput,
    savedFields: (saved: SavedLink) => Partial<ManageLink>,
  ) {
    if (queryClient.isMutating(filter)) return;
    setFeedback(null);
    onActivity('saving');
    const queryKey = ['manage', 'link', linkId, drafts.authRevision];
    const result = await mutation.mutateAsync(input).catch(() => undefined);
    if (result?.status === 'saved') {
      onDraftsChange((current) => clearDraft(current, linkId, screen));
      const fields = savedFields(result);
      queryClient.setQueriesData<ManageDetailResult>({ queryKey }, (current) =>
        current?.status === 'ready'
          ? { status: 'ready', link: { ...current.link, ...fields } }
          : current,
      );
      setFeedback('saved');
      onActivity('archive_success');
      onAnnounce(savedMessage);
    } else if (result?.status === 'not-found') {
      onMissing();
      queryClient.setQueriesData<ManageDetailResult>({ queryKey }, () => ({ status: 'not-found' }));
      onActivity(null);
    } else if (result?.status === 'signed-out') {
      onActivity(null);
      onSignedOut();
    } else {
      setFeedback('failed');
      onActivity('error');
    }
  }

  return { saving, changed, feedback, setFeedback, handleSave, handleRevert };
}

export function ManageEditFooter({
  saving,
  changed,
  disabled,
  revertDisabled,
  feedback,
  onRevert,
  onSave,
}: {
  saving: boolean;
  changed: boolean;
  disabled?: boolean;
  revertDisabled?: boolean;
  feedback: Feedback;
  onRevert: () => void;
  onSave: () => void;
}) {
  return (
    <div className="manage-footer manage-edit-footer">
      {feedback === 'failed' && (
        <p className="save-failed" role="alert">
          <CircleAlert aria-hidden="true" />
          저장에 실패했어요. 잠시 후 다시 시도해주세요
        </p>
      )}
      <div className="manage-save-row">
        {feedback === 'saved' && (
          <span className="manage-save-note">
            <Check size={14} aria-hidden="true" />
            {savedMessage}
          </span>
        )}
        {changed && feedback !== 'saved' && (
          <div className="manage-save-note">
            <span>저장 전</span>
            <Button
              size="xs"
              variant="ghost"
              onClick={onRevert}
              disabled={saving || revertDisabled}
            >
              되돌리기
            </Button>
          </div>
        )}
        <Button
          size="sm"
          aria-busy={saving || undefined}
          aria-disabled={saving || undefined}
          disabled={!saving && (!changed || disabled)}
          onClick={onSave}
        >
          {saving && <LoaderCircle className="save-spinner" aria-hidden="true" />}
          {saving ? '저장하는 중' : '저장'}
        </Button>
      </div>
    </div>
  );
}

export function ManageMemo(props: ManageLeafProps) {
  const {
    linkId,
    link: { memo },
    readOnly,
    drafts,
    onDraftsChange,
  } = props;
  const edit = useManageEdit(props, 'memo');
  const baseline = memo ?? '';
  const value = drafts.links[linkId]?.memo?.value ?? baseline;

  if (readOnly) {
    return (
      <div className="manage-body">
        <p className="manage-memo" data-empty={!memo || undefined} dir="auto">
          {memo || '메모가 없어요'}
        </p>
      </div>
    );
  }

  return (
    <>
      <div className="manage-body">
        <textarea
          className="manage-edit-input manage-memo-input"
          data-manage-focus
          aria-label="메모"
          aria-disabled={edit.saving || undefined}
          readOnly={edit.saving}
          rows={4}
          dir="auto"
          placeholder="메모를 입력해주세요"
          value={value}
          onChange={(event) => {
            const value = event.currentTarget.value;
            edit.setFeedback(null);
            onDraftsChange((current) => ({
              ...current,
              links: {
                ...current.links,
                [linkId]: { ...current.links[linkId], memo: { baseline, value } },
              },
            }));
          }}
        />
      </div>
      <ManageEditFooter
        {...edit}
        onRevert={edit.handleRevert}
        onSave={() => {
          if (edit.changed)
            void edit.handleSave({ linkId, memo: value.trim() }, ({ memo }) => ({ memo }));
        }}
      />
    </>
  );
}
