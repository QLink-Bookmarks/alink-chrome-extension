import { Users } from 'lucide-react';
import type { Ref } from 'react';
import type { SavedFolder } from '@/features/url-index/messages';

export type SavedLinerFolder = Pick<SavedFolder, 'folderId' | 'name' | 'emoji' | 'isShared'>;

interface SavedLinerProps {
  folder: SavedLinerFolder;
  othersCount?: number;
  ref?: Ref<HTMLDivElement>;
  tabIndex?: number;
}

type MateLinerProps = SavedLinerProps & {
  surface: 'mate';
  descriptionId: string;
  shown: boolean;
};

type PopupLinerProps = SavedLinerProps & { surface: 'popup' };

export function describeSavedLiner({ name, isShared }: SavedLinerFolder, othersCount = 0) {
  const folder = `${isShared ? '공유 폴더 ' : ''}${name ?? '미분류'}`;
  return `저장됨, ${folder}${othersCount ? `, 외 ${othersCount}개` : ''}`;
}

export function SavedLiner(props: MateLinerProps | PopupLinerProps) {
  const { folder, othersCount = 0, surface, ref, tabIndex } = props;
  const content = (
    <>
      <strong>저장됨</strong>
      <span className="saved-liner-separator">·</span>
      <span className="saved-liner-emoji">
        {folder.emoji ?? (folder.folderId === null ? '🗂️' : '📁')}
      </span>
      {folder.isShared && <Users className="saved-liner-shared" size={12} />}
      <span className="saved-liner-name">{folder.name ?? '미분류'}</span>
      {othersCount > 0 && <span className="saved-liner-more">외 {othersCount}개</span>}
    </>
  );
  const description = describeSavedLiner(folder, othersCount);

  if (surface === 'popup') {
    return (
      <div ref={ref} className="saved-liner" data-surface="popup" tabIndex={tabIndex}>
        <span className="saved-liner-description">{description}</span>
        <span className="saved-liner-content" aria-hidden="true">
          {content}
        </span>
      </div>
    );
  }

  return (
    <>
      <span id={props.descriptionId} className="saved-liner-description">
        {description}
      </span>
      <div
        ref={ref}
        className="saved-liner saved-liner-content"
        data-surface="mate"
        data-shown={props.shown}
        aria-hidden="true"
      >
        {content}
      </div>
    </>
  );
}
