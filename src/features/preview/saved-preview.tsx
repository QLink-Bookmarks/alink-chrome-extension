import { Users } from 'lucide-react';
import type { MouseEvent, ReactNode, Ref } from 'react';
import type { ManageEntry } from '@/features/manage/manage-route';
import type { SavedFolder } from '@/features/url-index/messages';
import { previewTitle } from './preview-content';
import type { PreviewSettings } from './preview-settings';

interface SavedPreviewProps {
  ref?: Ref<HTMLDivElement>;
  folder: SavedFolder;
  othersCount: number;
  settings: Pick<PreviewSettings, 'title' | 'folder'>;
  shown: boolean;
  tabIndex?: number;
  sections?: ReactNode;
  onOpen: (input: 'pointer' | 'keyboard', entry: ManageEntry) => void;
}

export function SavedPreview({
  ref,
  folder,
  othersCount,
  settings,
  shown,
  tabIndex,
  sections,
  onOpen,
}: SavedPreviewProps) {
  const shape = sections ? 'card' : settings.title || settings.folder ? 'line' : 'dot';
  const folderName = folder.name ?? '미분류';
  const more = othersCount > 0 ? `외 ${othersCount}개` : '';
  const description = [
    '저장됨',
    folder.title,
    `${folder.isShared ? '공유 폴더 ' : ''}${folderName}`,
    more,
  ]
    .filter(Boolean)
    .join(', ');

  function handleOpen(event: MouseEvent<HTMLButtonElement>) {
    if (event.isTrusted) onOpen(event.detail === 0 ? 'keyboard' : 'pointer', 'info');
  }

  return (
    <div
      ref={ref}
      className="saved-preview"
      data-surface="mate"
      data-shape={shape}
      data-shown={shown}
      inert={!shown}
    >
      <button
        type="button"
        className="saved-preview-head"
        aria-label={description}
        aria-haspopup="dialog"
        tabIndex={tabIndex}
        onClick={handleOpen}
      >
        <span className="saved-preview-dot" aria-hidden="true" />
        {settings.title && (
          <span className="saved-preview-title" dir="auto">
            {shape === 'card' ? folder.title : previewTitle(folder.title)}
          </span>
        )}
        {settings.folder && (
          <>
            <span className="saved-preview-emoji" aria-hidden="true">
              {folder.emoji ?? (folder.folderId === null ? '🗂️' : '📁')}
            </span>
            {folder.isShared && <Users className="saved-preview-shared" aria-hidden="true" />}
            <span className="saved-preview-name" dir="auto">
              {folderName}
            </span>
            {more && <span className="saved-preview-more">{more}</span>}
          </>
        )}
      </button>
      {sections}
    </div>
  );
}
