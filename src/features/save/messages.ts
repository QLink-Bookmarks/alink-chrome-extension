export const saveOptions = 'save/options';
export const saveLink = 'save/link';
export const saveCreateFolder = 'save/create-folder';
export const savePageInfo = 'save/page-info';
export const saveEntry = 'save/entry';
export const saveOpenLink = 'save/open-link';
export const saveArchived = 'save/archived';

export interface SaveArchivedMessage {
  type: typeof saveArchived;
  url: string;
}

export interface SaveOpenLinkMessage {
  type: typeof saveOpenLink;
  linkId: number;
}

export type SaveEntryMessage =
  | { type: typeof saveEntry; entry: 'page' }
  | { type: typeof saveEntry; entry: 'cursor-link' }
  | { type: typeof saveEntry; entry: 'menu-link'; url: string };

export interface SaveEntryResult {
  handled: boolean;
}

export interface SaveFolder {
  id: number;
  name: string;
  emoji: string | null;
}

export interface SaveCreateFolderRequest {
  type: typeof saveCreateFolder;
  name: string;
}

export type SaveCreateFolderResult =
  | { status: 'created'; folder: SaveFolder; folders?: SaveFolder[] }
  | { status: 'duplicate' | 'failed' | 'signed-out' };

interface SaveProviderIds {
  userProviderId: number;
  modelId: number;
}

export interface SaveProvider extends SaveProviderIds {
  key: string;
  label: string;
  kind: 'gemini' | 'claude' | 'openai';
  isDefault: boolean;
}

export interface SaveOptionsRequest {
  type: typeof saveOptions;
}

export type SaveOptionsResult =
  { status: 'ready'; folders: SaveFolder[]; providers: SaveProvider[] } | { status: 'failed' };

export type SaveLinkRequest = {
  type: typeof saveLink;
  url: string;
  title: string;
  folderId: number | null;
  memo: string;
  actionTitle: string;
  generateAction?: boolean;
} & ({ kind: 'save'; provider?: SaveProviderIds } | { kind: 'ai'; provider: SaveProviderIds });

export type SaveLinkResult =
  | { status: 'saved'; folderId: number | null; linkId: number }
  | { status: 'failed' }
  | { status: 'signed-out' };

export interface SavePageInfoRequest {
  type: typeof savePageInfo;
}

export interface SavePageInfoResult {
  url: string;
  title: string;
  hostname: string;
}
