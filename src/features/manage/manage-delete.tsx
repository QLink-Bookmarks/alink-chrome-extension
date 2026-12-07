import { CircleAlert, LoaderCircle } from 'lucide-react';
import { useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { clearDraft } from './manage-drafts';
import type { ManageLeafProps } from './manage-panel';
import { useDeleteLinkMutation } from './use-delete-link-mutation';

export function ManageDelete({
  linkId,
  readOnly,
  onActivity,
  onAnnounce,
  onBack,
  onClose,
  onDraftsChange,
  onSignedOut,
}: ManageLeafProps) {
  const { mutateAsync: deleteLink, isPending: deleting } = useDeleteLinkMutation();
  const locked = useRef(false);
  const [failed, setFailed] = useState(false);

  async function handleDelete() {
    if (readOnly || locked.current) return;
    locked.current = true;
    setFailed(false);
    onActivity('saving');
    const result = await deleteLink(linkId).catch(() => undefined);
    locked.current = false;

    if (result?.status === 'deleted') {
      onDraftsChange((current) => clearDraft(current, linkId));
      onActivity(null);
      onAnnounce('링크를 삭제했어요');
      onClose();
    } else if (result?.status === 'signed-out') {
      onSignedOut();
    } else {
      onActivity('error');
      setFailed(true);
    }
  }

  return (
    <>
      <div className="manage-body manage-delete-description">
        <p>삭제하면 이 링크 상세를 다시 되돌릴 수 없습니다.</p>
      </div>
      <div className="manage-footer" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
        {failed && (
          <div className="save-failed" role="alert">
            <CircleAlert aria-hidden />
            삭제에 실패했어요. 잠시 후 다시 시도해주세요
          </div>
        )}
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            className="flex-1"
            data-manage-focus
            disabled={deleting}
            onClick={onBack}
          >
            취소
          </Button>
          <Button
            variant="destructive"
            size="sm"
            className="flex-1"
            aria-busy={deleting || undefined}
            aria-disabled={deleting || undefined}
            disabled={readOnly}
            onClick={() => void handleDelete()}
          >
            {deleting && <LoaderCircle className="save-spinner" aria-hidden />}
            {deleting ? '삭제 중...' : '삭제'}
          </Button>
        </div>
      </div>
    </>
  );
}
