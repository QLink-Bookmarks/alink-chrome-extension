import { useId, type ReactNode } from 'react';
import { Skeleton } from '@/components/ui/skeleton';

interface SettingsSectionProps {
  title?: string;
  loadingRows?: number;
  children: ReactNode;
}

export function SettingsSection({ title, loadingRows = 0, children }: SettingsSectionProps) {
  const titleId = useId();
  return (
    <section className="settings-section" aria-labelledby={title ? titleId : undefined}>
      {title && <h2 id={titleId}>{title}</h2>}
      <div className="settings-card" aria-busy={loadingRows > 0}>
        {loadingRows > 0
          ? Array.from({ length: loadingRows }, (_, row) => (
              <div className="settings-row" key={row}>
                <Skeleton className="settings-skeleton" />
              </div>
            ))
          : children}
      </div>
    </section>
  );
}
