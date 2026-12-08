import { describe, expect, it } from 'vitest';
import { readPreviewSettings, type PreviewSettings } from './preview-settings';

describe('readPreviewSettings', () => {
  it('defaults to a visible title and folder with actions and memo off', () => {
    expect(readPreviewSettings({})).toEqual({
      visible: true,
      title: true,
      folderStyle: 'always',
      actions: false,
      memo: false,
      actionsStyle: 'summary',
      memoStyle: 'preview',
    });
  });

  it.each([
    [true, true, true],
    [true, false, true],
    [true, true, false],
    [true, false, false],
    [false, true, true],
  ])('reads visible=%s, title=%s and folder=%s independently', (visible, title, folder) => {
    expect(
      readPreviewSettings({
        'settings.preview.visible': visible,
        'settings.preview.title': title,
        'settings.preview.folder': folder,
      }),
    ).toMatchObject({
      visible,
      title,
      folderStyle: folder ? 'always' : 'off',
      actions: false,
      memo: false,
    });
  });

  it.each(['always', 'hover', 'off'] satisfies PreviewSettings['folderStyle'][])(
    'prefers the explicit folder style %s over the legacy toggle',
    (folderStyle) => {
      expect(
        readPreviewSettings({
          'settings.preview.folder': folderStyle === 'off',
          'settings.preview.folderStyle': folderStyle,
        }).folderStyle,
      ).toBe(folderStyle);
    },
  );

  it.each([
    ['summary', 'preview'],
    ['titles', 'full'],
    ['full', 'preview'],
  ])('accepts %s actions and %s memo', (actionsStyle, memoStyle) => {
    expect(
      readPreviewSettings({
        'settings.preview.actions': true,
        'settings.preview.memo': true,
        'settings.preview.actionsStyle': actionsStyle,
        'settings.preview.memoStyle': memoStyle,
      }),
    ).toMatchObject({ actions: true, memo: true, actionsStyle, memoStyle });
  });

  it('defaults each invalid or absent value independently', () => {
    expect(
      readPreviewSettings({
        'settings.preview.visible': false,
        'settings.preview.title': 'false',
        'settings.preview.actions': 1,
        'settings.preview.memo': true,
        'settings.preview.actionsStyle': 1,
        'settings.preview.memoStyle': 'compact',
      }),
    ).toEqual({
      visible: false,
      title: true,
      folderStyle: 'always',
      actions: false,
      memo: true,
      actionsStyle: 'summary',
      memoStyle: 'preview',
    });
  });
});
