import { Search } from 'lucide-react';
import { Button } from '@/components/ui/button';

export function SearchButton({ onClick, shortcut }: { onClick: () => void; shortcut?: string }) {
  return (
    <Button
      size="icon"
      variant="ghost"
      className="search-opener"
      aria-label="링크 검색"
      aria-keyshortcuts={shortcut || undefined}
      data-search-opener
      onClick={onClick}
    >
      <Search aria-hidden="true" />
    </Button>
  );
}
