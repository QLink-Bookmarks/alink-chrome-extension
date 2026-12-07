import type { ManageLeafProps } from './manage-panel';

export function ManageMemo({ link: { memo } }: ManageLeafProps) {
  return (
    <div className="manage-body">
      <p className="manage-memo" data-empty={!memo || undefined} dir="auto">
        {memo || '메모가 없어요'}
      </p>
    </div>
  );
}
