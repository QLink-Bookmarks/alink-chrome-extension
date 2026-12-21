import type { ManageLink, ManageAction } from '@/features/manage/messages';
import type { SavedFolder } from '@/features/url-index/messages';

export const sampleFolder: SavedFolder = {
  folderId: 1,
  name: '레시피',
  emoji: '🍳',
  isShared: false,
  linkId: 1,
  title: '주말에 만들기 좋은 15분 파스타 레시피',
};

export const sampleDate = '2026-01-01T00:00:00.000Z';

const sampleAction: ManageAction = {
  id: 1,
  title: '면은 1분 덜 삶기',
  completedAt: null,
  reminderAt: null,
  repeatUntil: null,
  repeatDays: null,
  repeatTime: null,
};

export const sampleLink: ManageLink = {
  id: sampleFolder.linkId,
  title: sampleFolder.title,
  url: 'https://recipes.example.com',
  memo: '면은 1분 덜 삶기...',
  folderId: sampleFolder.folderId,
  folderName: sampleFolder.name,
  folderEmoji: sampleFolder.emoji,
  createdAt: sampleDate,
  isOwner: false,
  actions: [sampleAction, { ...sampleAction, id: 2, completedAt: sampleDate }],
};
