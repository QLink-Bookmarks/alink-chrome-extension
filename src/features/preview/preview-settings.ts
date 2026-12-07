export const previewKeys = {
  visible: 'settings.preview.visible',
  title: 'settings.preview.title',
  folder: 'settings.preview.folder',
  actions: 'settings.preview.actions',
  memo: 'settings.preview.memo',
  actionsStyle: 'settings.preview.actionsStyle',
  memoStyle: 'settings.preview.memoStyle',
} as const;

export interface PreviewSettings {
  visible: boolean;
  title: boolean;
  folder: boolean;
  actions: boolean;
  memo: boolean;
  actionsStyle: 'summary' | 'titles' | 'full';
  memoStyle: 'preview' | 'full';
}

export const defaultPreviewSettings: Readonly<PreviewSettings> = {
  visible: true,
  title: true,
  folder: true,
  actions: false,
  memo: false,
  actionsStyle: 'summary',
  memoStyle: 'preview',
};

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
    folder: typeof folder === 'boolean' ? folder : defaultPreviewSettings.folder,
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
