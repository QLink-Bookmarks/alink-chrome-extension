import { beforeEach, expect, it, vi } from 'vitest';
import { saveLink, type SaveLinkRequest } from '../messages';
import {
  createSaveFolder,
  createSavedLink,
  getAiDefault,
  getSaveFolders,
  getSaveProviders,
} from './save-api';

const request = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api/api-client', () => ({ apiRequest: request }));

beforeEach(() => vi.resetAllMocks());

it('creates a folder by sending only its name', async () => {
  request.mockResolvedValue({ id: 12 });
  expect(await createSaveFolder('작업 노트')).toEqual({ id: 12, name: '작업 노트', emoji: null });
  expect(request).toHaveBeenCalledExactlyOnceWith('/api/folders', {
    method: 'POST',
    body: { name: '작업 노트' },
  });
});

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

const providerModels = [
  {
    providerId: 1,
    providerType: 'GEMINI',
    models: [
      { id: 10, priority: 3, userProviderId: 30 },
      { id: 11, priority: 1, userProviderId: null },
      { id: 12, priority: 2, userProviderId: 30 },
    ],
  },
  {
    providerId: 2,
    providerType: 'CLAUDE',
    models: [{ id: 3, priority: 1, userProviderId: 40 }],
  },
  {
    providerId: 3,
    providerType: 'OPENAI',
    models: [{ id: 4, priority: 1, userProviderId: 50 }],
  },
  { providerId: 4, providerType: 'OTHER', models: [{ id: 5, priority: 1, userProviderId: 60 }] },
  {
    providerId: 5,
    providerType: 'UNREGISTERED',
    models: [{ id: 7, priority: 1, userProviderId: null }],
  },
];

it('marks the settings provider as default and keeps provider order and model priority', async () => {
  request.mockResolvedValueOnce(providerModels).mockResolvedValueOnce({
    ai: { defaultProvider: { id: 2 }, defaultModel: { id: 99 } },
  });

  expect(await getSaveProviders()).toEqual([
    {
      key: 'GEMINI',
      label: 'Gemini',
      kind: 'gemini',
      userProviderId: 30,
      modelId: 12,
      isDefault: false,
    },
    {
      key: 'CLAUDE',
      label: 'Claude',
      kind: 'claude',
      userProviderId: 40,
      modelId: 3,
      isDefault: true,
    },
    {
      key: 'OPENAI',
      label: 'OpenAI',
      kind: 'openai',
      userProviderId: 50,
      modelId: 4,
      isDefault: false,
    },
    {
      key: 'OTHER',
      label: 'OTHER',
      kind: 'openai',
      userProviderId: 60,
      modelId: 5,
      isDefault: false,
    },
  ]);
  expect(request.mock.calls).toEqual([
    ['/api/ai/providers/models', { query: { isMine: true } }],
    ['/api/users/me/settings'],
  ]);
});

it.each([null, undefined, 5, 99])(
  'defaults to the first available provider when the settings provider is %s',
  async (id) => {
    request
      .mockResolvedValueOnce(providerModels)
      .mockResolvedValueOnce({ ai: { defaultProvider: { id } } });

    const providers = await getSaveProviders();
    expect(providers.filter(({ isDefault }) => isDefault).map(({ key }) => key)).toEqual([
      'GEMINI',
    ]);
  },
);

it('defaults to the first available provider when settings fail', async () => {
  request.mockResolvedValueOnce(providerModels).mockRejectedValueOnce(new Error());

  const providers = await getSaveProviders();
  expect(providers.filter(({ isDefault }) => isDefault).map(({ key }) => key)).toEqual(['GEMINI']);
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
  actions: [{ title: '액션' }],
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
      generateAction: true,
    }),
  ).toEqual({ id: 10 });
  expect(request).toHaveBeenCalledExactlyOnceWith('/api/links/ai', {
    method: 'PUT',
    body: { ...savedFields, userProviderId: 20, modelId: 30, generateAction: true },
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
          actions: [],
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
          actions: null,
          userProviderId: 2,
          modelId: 5,
          generateAction: false,
        },
      },
    ],
  ]);
});

const aiDefaultProviderModels = [
  {
    providerId: 2,
    providerType: 'OPENAI',
    models: [
      { id: 12, model: 'second', priority: 2, userProviderId: 20 },
      { id: 13, model: 'unregistered', priority: 0, userProviderId: null },
      { id: 11, model: 'first', priority: 1, userProviderId: 20 },
    ],
  },
  {
    providerId: 3,
    providerType: 'GEMINI',
    models: [{ id: 21, model: 'unregistered', priority: 1 }],
  },
  {
    providerId: 4,
    providerType: 'CLAUDE',
    models: [{ id: 31, model: 'other provider', priority: 1, userProviderId: 40 }],
  },
];

it('keeps compatible selections and lists public providers with models in priority order', async () => {
  request
    .mockResolvedValueOnce(aiDefaultProviderModels)
    .mockResolvedValueOnce({ ai: { defaultProvider: { id: null } } })
    .mockResolvedValueOnce([
      {
        providerId: 2,
        providerType: 'OPENAI',
        models: [
          { id: 13, model: 'catalog second', priority: 2 },
          { id: 11, model: 'catalog first', priority: 1 },
        ],
      },
      {
        providerId: 3,
        providerType: 'GEMINI',
        models: [{ id: 21, model: 'catalog only', priority: 1 }],
      },
      { providerId: 4, providerType: 'CLAUDE', models: [] },
    ]);

  await expect(getAiDefault()).resolves.toEqual({
    providerId: null,
    providers: [
      {
        providerId: 2,
        providerType: 'OPENAI',
        label: 'OpenAI',
        modelId: 11,
      },
      {
        providerId: 4,
        providerType: 'CLAUDE',
        label: 'Claude',
        modelId: 31,
      },
    ],
    catalog: [
      { providerId: 2, label: 'OpenAI', modelNames: ['catalog first', 'catalog second'] },
      { providerId: 3, label: 'Gemini', modelNames: ['catalog only'] },
    ],
  });
});

it.each([
  [{ models: [] }, { ai: { defaultProvider: {}, defaultModel: {} } }],
  [aiDefaultProviderModels, {}],
  [aiDefaultProviderModels, { ai: { defaultProvider: { id: '2' }, defaultModel: {} } }],
  [
    [{ providerId: 2, providerType: 'OPENAI', models: [{ id: 1 }] }],
    { ai: { defaultProvider: {}, defaultModel: {} } },
  ],
])(
  'rejects unsupported provider or account settings response shapes',
  async (providers, settings) => {
    request
      .mockResolvedValueOnce(providers)
      .mockResolvedValueOnce(settings)
      .mockResolvedValueOnce([]);
    await expect(getAiDefault()).rejects.toThrow();
  },
);

it.each([12, 13, 31, null])(
  'uses the default provider’s first compatible model with account model %s',
  async (modelId) => {
    request.mockResolvedValueOnce(aiDefaultProviderModels).mockResolvedValueOnce({
      ai: { defaultProvider: { id: 2 }, defaultModel: { id: modelId } },
    });
    const providers = await getSaveProviders();
    expect(providers.find(({ isDefault }) => isDefault)).toMatchObject({
      key: 'OPENAI',
      modelId: 11,
    });
    expect(request).toHaveBeenCalledTimes(2);
  },
);
