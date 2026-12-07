import { Button } from '@/components/ui/button';

export function ManageDelete({ onCancel }: { onCancel: () => void }) {
  return (
    <>
      <div className="manage-body manage-delete-description">
        <p>삭제하면 이 링크 상세를 다시 되돌릴 수 없습니다.</p>
      </div>
      <div className="manage-footer">
        <Button variant="outline" size="sm" data-manage-focus onClick={onCancel}>
          취소
        </Button>
        <Button variant="destructive" size="sm" disabled>
          삭제
        </Button>
      </div>
    </>
  );
}
