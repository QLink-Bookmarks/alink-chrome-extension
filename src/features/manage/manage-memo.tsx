export function ManageMemo({ memo }: { memo: string | null }) {
  return (
    <div className="manage-body">
      <p className="manage-memo" data-empty={!memo || undefined} dir="auto">
        {memo || '메모가 없어요'}
      </p>
    </div>
  );
}
