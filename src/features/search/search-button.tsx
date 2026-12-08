import { Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import { browser } from 'wxt/browser';
import { Button } from '@/components/ui/button';

export function SearchButton({ onClick }: { onClick: () => void }) {
  const [shortcut, setShortcut] = useState<string>();

  useEffect(() => {
    if (!browser.commands) return;
    let mounted = true;
    void browser.commands
      .getAll()
      .then((commands) => {
        if (mounted) setShortcut(commands.find(({ name }) => name === 'search-links')?.shortcut);
      })
      .catch(() => undefined);
    return () => {
      mounted = false;
    };
  }, []);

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
