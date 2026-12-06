import { Users } from 'lucide-react';
import type { Ref } from 'react';
import type { SavedFolder } from '@/features/url-index/messages';
import { linkDetailUrl } from '@/lib/web-origin';

export type SavedLinerFolder = Pick<
  SavedFolder,
  'linkId' | 'folderId' | 'name' | 'emoji' | 'isShared'
>;

interface SavedLinerProps {
  folder: SavedLinerFolder;
  othersCount?: number;
  tabIndex?: number;
}

type MateLinerProps = SavedLinerProps & {
  surface: 'mate';
  ref?: Ref<HTMLAnchorElement>;
  link?: { title: string };
  shown: boolean;
  collapsing?: boolean;
  leaving?: boolean;
  onOpen: (linkId: number) => void;
  onInteraction?: (target: 'hovered' | 'focused', active: boolean) => void;
};

type PopupLinerProps = SavedLinerProps & { surface: 'popup'; ref?: Ref<HTMLDivElement> };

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
  const { folder, othersCount = 0, surface, tabIndex, ref } = props;
  const link = surface === 'mate' ? props.link : undefined;
  const content = (
    <>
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
          <strong>저장됨</strong>
          <span className="saved-liner-separator">·</span>
          {content}
        </span>
      </div>
    );
  }

  const { shown, collapsing, leaving, onOpen, onInteraction } = props;
  return (
    <a
      ref={ref}
      className="saved-liner saved-liner-content"
      data-surface="mate"
      data-link={link ? true : undefined}
      data-shown={shown}
      data-collapsing={collapsing || undefined}
      data-leaving={leaving || undefined}
      href={linkDetailUrl(folder.linkId)}
      target="_blank"
      rel="noopener noreferrer"
      inert={!shown}
      tabIndex={tabIndex}
      aria-label={
        link ? describeLinkSavedLiner(link.title, folder) : describeSavedLiner(folder, othersCount)
      }
      onClick={(event) => {
        if (
          !event.isTrusted ||
          event.button !== 0 ||
          event.metaKey ||
          event.ctrlKey ||
          event.shiftKey ||
          event.altKey
        )
          return;
        event.preventDefault();
        onOpen(folder.linkId);
      }}
      onPointerEnter={() => onInteraction?.('hovered', true)}
      onPointerLeave={() => onInteraction?.('hovered', false)}
      onFocus={() => onInteraction?.('focused', true)}
      onBlur={() => onInteraction?.('focused', false)}
    >
      <span className="saved-liner-dot" aria-hidden="true" />
      {link && <span className="saved-liner-link-title">{shortenLinkTitle(link.title)}</span>}
      {content}
    </a>
  );
}
