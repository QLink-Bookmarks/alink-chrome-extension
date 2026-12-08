import type { ReactNode } from 'react';

export function CannotSavePanel({
  titleId,
  portrait,
}: {
  titleId?: string;
  portrait?: ReactNode;
}) {
  return (
    <section className="cannot-save-panel">
      {portrait}
      <h2 id={titleId}>이 페이지는 저장할 수 없어요</h2>
    </section>
  );
}
