import type { ReactNode } from 'react';
import { SearchButton } from '@/features/search/search-button';

export function CannotSavePanel({
  titleId,
  portrait,
  onSearch,
}: {
  titleId?: string;
  portrait?: ReactNode;
  onSearch?: () => void;
}) {
  return (
    <section className="cannot-save-panel">
      {portrait}
      <h2 id={titleId}>이 페이지는 저장할 수 없어요</h2>
      {onSearch && <SearchButton onClick={onSearch} />}
    </section>
  );
}
