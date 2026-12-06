import { beforeEach, expect, it, vi } from 'vitest';
import { saveLink, type SaveLinkRequest } from '../messages';
import { createSavedLink, getSaveFolders, getSaveProviders } from './save-api';

const request = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api/api-client', () => ({ apiRequest: request }));

beforeEach(() => vi.resetAllMocks());

it('reads every folder page and returns only owned folders in server order', async () => {
  request
    .mockResolvedValueOnce({
      contents: [
        { id: 4, name: '공유', emoji: '📁', isShared: true, ownerId: 12 },
        { id: 3, name: '다른 사람의 공유', emoji: null, isShared: true, ownerId: 13 },
      ],
      hasNext: true,
      nextCursor: 'next',
    })
    .mockResolvedValueOnce({
      contents: [{ id: 2, name: '개인', emoji: null, isShared: false, ownerId: 12 }],
      hasNext: false,
    });

  expect(await getSaveFolders('12')).toEqual([
    { id: 4, name: '공유', emoji: '📁' },
    { id: 2, name: '개인', emoji: null },
  ]);
  expect(request.mock.calls).toEqual([
    ['/api/folders', { query: { size: 200, cursor: undefined } }],
    ['/api/folders', { query: { size: 200, cursor: 'next' } }],
  ]);
});

it('lists models in priority order and uses the first registered model for saving', async () => {
  request.mockResolvedValue([
    {
      providerType: 'GEMINI',
      models: [
        { id: 10, model: 'gemini-flash-lite', priority: 3, userProviderId: 30 },
        { id: 11, model: 'gemini-pro', priority: 1, userProviderId: null },
        { id: 12, model: 'gemini-flash', priority: 2, userProviderId: 30 },
      ],
    },
    {
      providerType: 'CLAUDE',
      models: [{ id: 3, model: 'claude-sonnet', priority: 1, userProviderId: 40 }],
    },
    {
      providerType: 'OPENAI',
      models: [{ id: 4, model: 'gpt-mini', priority: 1, userProviderId: 50 }],
    },
    { providerType: 'OTHER', models: [{ id: 5, model: 'other', priority: 1, userProviderId: 60 }] },
    {
      providerType: 'UNREGISTERED',
      models: [{ id: 7, model: 'unregistered', priority: 1, userProviderId: null }],
    },
  ]);

  expect(await getSaveProviders()).toEqual([
    {
      key: 'GEMINI',
      label: 'Gemini',
      kind: 'gemini',
      models: ['gemini-pro', 'gemini-flash', 'gemini-flash-lite'],
      userProviderId: 30,
      modelId: 12,
    },
    {
      key: 'CLAUDE',
      label: 'Claude',
      kind: 'claude',
      models: ['claude-sonnet'],
      userProviderId: 40,
      modelId: 3,
    },
    {
      key: 'OPENAI',
      label: 'OpenAI',
      kind: 'openai',
      models: ['gpt-mini'],
      userProviderId: 50,
      modelId: 4,
    },
    {
      key: 'OTHER',
      label: 'OTHER',
      kind: 'openai',
      models: ['other'],
      userProviderId: 60,
      modelId: 5,
    },
  ]);
  expect(request).toHaveBeenCalledExactlyOnceWith('/api/ai/providers/models', {
    query: { isMine: true },
  });
});

const draft = {
  type: saveLink,
  url: 'https://example.com/page?keep=value#part',
  title: '  페이지 제목  ',
  folderId: 42,
  memo: '  메모  ',
  actionTitle: '  액션  ',
} satisfies Omit<SaveLinkRequest, 'kind'>;

const savedFields = {
  url: draft.url,
  title: '페이지 제목',
  folderId: 42,
  memo: '메모',
  todos: [{ title: '액션' }],
  thumbnailUrl: null,
  faviconUrl: null,
  isVideo: false,
};

it('sends the normal save fields and saves an action with its title alone', async () => {
  request.mockResolvedValue({ id: 9 });

  expect(await createSavedLink({ ...draft, kind: 'save' })).toEqual({ id: 9 });
  expect(request).toHaveBeenCalledExactlyOnceWith('/api/links', {
    method: 'POST',
    body: { ...savedFields, tags: [], sourceType: 'INPUT' },
  });
});

it('sends AI provider, action generation and user input together when creating a link', async () => {
  request.mockResolvedValue({ id: 10 });

  expect(
    await createSavedLink({
      ...draft,
      kind: 'ai',
      provider: { userProviderId: 20, modelId: 30 },
      generateTodo: true,
    }),
  ).toEqual({ id: 10 });
  expect(request).toHaveBeenCalledExactlyOnceWith('/api/links/ai', {
    method: 'PUT',
    body: { ...savedFields, userProviderId: 20, modelId: 30, generateTodo: true },
  });
});

it('sends null for a blank memo and the endpoint-specific empty action value', async () => {
  request.mockResolvedValue({ id: 9 });
  const empty = { ...draft, folderId: null, memo: ' ', actionTitle: ' ' };
  await createSavedLink({ ...empty, kind: 'save' });
  await createSavedLink({ ...empty, kind: 'ai', provider: { userProviderId: 2, modelId: 5 } });

  expect(request.mock.calls).toEqual([
    [
      '/api/links',
      {
        method: 'POST',
        body: {
          ...savedFields,
          folderId: null,
          memo: null,
          todos: [],
          tags: [],
          sourceType: 'INPUT',
        },
      },
    ],
    [
      '/api/links/ai',
      {
        method: 'PUT',
        body: {
          ...savedFields,
          folderId: null,
          memo: null,
          todos: null,
          userProviderId: 2,
          modelId: 5,
          generateTodo: false,
        },
      },
    ],
  ]);
});
