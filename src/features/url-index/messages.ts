export const urlIndexLookup = 'url-index/lookup';
export const urlIndexChanged = 'url-index/changed';

export interface LinkDetailChange {
  revision: string;
  local?: true;
}

export interface SavedFolder {
  folderId: number | null;
  name: string | null;
  emoji: string | null;
  isShared: boolean;
  linkId: number;
  title: string;
}

export type UrlIndexResult =
  | { status: 'unknown' }
  | { status: 'not-saved' }
  | {
      status: 'saved';
      primary: SavedFolder;
      others: SavedFolder[];
      openActions: number;
      detailChange?: LinkDetailChange;
    };
