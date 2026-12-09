import { settingsKeys } from '@/features/settings/settings-keys';

export const previewKeys = {
  visible: 'settings.preview.visible',
  title: 'settings.preview.title',
  folder: 'settings.preview.folder',
  folderStyle: settingsKeys.folderStyle,
  actions: 'settings.preview.actions',
  memo: 'settings.preview.memo',
  actionsStyle: 'settings.preview.actionsStyle',
  memoStyle: 'settings.preview.memoStyle',
} as const;

export interface PreviewSettings {
  visible: boolean;
  title: boolean;
  folderStyle: 'always' | 'hover' | 'off';
  actions: boolean;
  memo: boolean;
  actionsStyle: 'summary' | 'titles' | 'full';
  memoStyle: 'preview' | 'full';
}

export const defaultPreviewSettings: Readonly<PreviewSettings> = {
  visible: true,
  title: true,
  folderStyle: 'always',
  actions: false,
  memo: false,
  actionsStyle: 'summary',
  memoStyle: 'preview',
};

export function readExplicitFolderStyle(values: Record<string, unknown>) {
  const style = values[previewKeys.folderStyle];
  if (style === undefined) return null;
  return style === 'hover' || style === 'off' ? style : defaultPreviewSettings.folderStyle;
}

export function readPreviewSettings(values: Record<string, unknown>): PreviewSettings {
  const {
    [previewKeys.visible]: visible,
    [previewKeys.title]: title,
    [previewKeys.folder]: folder,
    [previewKeys.actions]: actions,
    [previewKeys.memo]: memo,
    [previewKeys.actionsStyle]: actionsStyle,
    [previewKeys.memoStyle]: memoStyle,
  } = values;

  return {
    visible: typeof visible === 'boolean' ? visible : defaultPreviewSettings.visible,
    title: typeof title === 'boolean' ? title : defaultPreviewSettings.title,
    folderStyle: readExplicitFolderStyle(values) ?? (folder === false ? 'off' : 'always'),
    actions: typeof actions === 'boolean' ? actions : defaultPreviewSettings.actions,
    memo: typeof memo === 'boolean' ? memo : defaultPreviewSettings.memo,
    actionsStyle:
      actionsStyle === 'summary' || actionsStyle === 'titles' || actionsStyle === 'full'
        ? actionsStyle
        : defaultPreviewSettings.actionsStyle,
    memoStyle:
      memoStyle === 'preview' || memoStyle === 'full'
        ? memoStyle
        : defaultPreviewSettings.memoStyle,
  };
}
