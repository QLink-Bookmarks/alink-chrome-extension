import { Link, Users } from 'lucide-react';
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
  link?: { title: string };
  shown: boolean;
};

type PopupLinerProps = SavedLinerProps & { surface: 'popup' };

export function describeSavedLiner({ name, isShared }: SavedLinerFolder, othersCount = 0) {
  const folder = `${isShared ? '공유 폴더 ' : ''}${name ?? '미분류'}`;
  return `저장됨, ${folder}${othersCount ? `, 외 ${othersCount}개` : ''}`;
}

export const describeLinkSavedLiner = (title: string, folder: SavedLinerFolder) =>
  `링크 ${title} 저장됨, ${folder.name ?? '미분류'}`;

export function shortenLinkTitle(title: string) {
  const trimmed = title.trim();
  const graphemes = Array.from(
    new Intl.Segmenter('ko', { granularity: 'grapheme' }).segment(trimmed),
    ({ segment }) => segment,
  );
  return graphemes.length > 10 ? `${graphemes.slice(0, 10).join('')}...` : trimmed;
}

export function SavedLiner(props: MateLinerProps | PopupLinerProps) {
  const { folder, othersCount = 0, surface, ref, tabIndex } = props;
  const link = surface === 'mate' ? props.link : undefined;
  const content = (
    <>
      {link && (
        <>
          <Link className="saved-liner-link-icon" size={12} aria-hidden="true" />
          <span className="saved-liner-link-title">링크({shortenLinkTitle(link.title)})</span>
        </>
      )}
      <strong>저장됨</strong>
      <span className="saved-liner-separator">·</span>
      <span className="saved-liner-emoji">
        {folder.emoji ?? (folder.folderId === null ? '🗂️' : '📁')}
      </span>
      {!link && folder.isShared && <Users className="saved-liner-shared" size={12} />}
      <span className="saved-liner-name">{folder.name ?? '미분류'}</span>
      {!link && othersCount > 0 && <span className="saved-liner-more">외 {othersCount}개</span>}
    </>
  );

  if (surface === 'popup') {
    return (
      <div ref={ref} className="saved-liner" data-surface="popup" tabIndex={tabIndex}>
        <span className="saved-liner-description">{describeSavedLiner(folder, othersCount)}</span>
        <span className="saved-liner-content" aria-hidden="true">
          {content}
        </span>
      </div>
    );
  }

  return (
    <div
      ref={ref}
      className="saved-liner saved-liner-content"
      data-surface="mate"
      data-link={link ? true : undefined}
      data-shown={props.shown}
      aria-hidden="true"
    >
      {content}
    </div>
  );
}
