import type { ReactNode } from 'react';
import { SearchButton } from '@/features/search/search-button';

export function CannotSavePanel({
  titleId,
  portrait,
  onSearch,
  searchShortcut,
}: {
  titleId?: string;
  portrait?: ReactNode;
  onSearch?: () => void;
  searchShortcut?: string;
}) {
  return (
    <section className="cannot-save-panel">
      {portrait}
      <h2 id={titleId}>이 페이지는 저장할 수 없어요</h2>
      {onSearch && <SearchButton onClick={onSearch} shortcut={searchShortcut} />}
    </section>
  );
}
