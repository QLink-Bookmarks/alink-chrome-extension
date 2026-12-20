import { apiRequest } from '@/lib/api/api-client';
import type { SaveFolder, SaveLinkRequest, SaveProvider } from '../messages';

interface FolderPage {
  contents: (SaveFolder & { ownerId: number })[];
  hasNext: boolean;
  nextCursor?: string | null;
}

interface ProviderModels {
  providerId: number;
  providerType: string;
  models: { id: number; model: string; priority: number; userProviderId?: number | null }[];
}

interface UserSettings {
  ai?: { defaultProvider?: { id?: number | null } };
}

const providerLabels = new Map([
  ['CLAUDE', 'Claude'],
  ['OPENAI', 'OpenAI'],
  ['GEMINI', 'Gemini'],
]);

function getProviderKind(providerType: string): SaveProvider['kind'] {
  const normalized = providerType.trim().toLowerCase();
  if (normalized.includes('gemini')) return 'gemini';
  if (normalized.includes('claude')) return 'claude';
  return 'openai';
}

export async function getSaveFolders(userId: string): Promise<SaveFolder[]> {
  const folders: SaveFolder[] = [];
  let cursor: string | undefined;
  for (;;) {
    const page: FolderPage = await apiRequest('/api/folders', { query: { size: 200, cursor } });
    for (const { id, name, emoji, ownerId } of page.contents) {
      if (String(ownerId) === userId) folders.push({ id, name, emoji });
    }
    if (!page.hasNext) return folders;
    if (!page.nextCursor || page.nextCursor === cursor) throw new Error('Missing next cursor');
    cursor = page.nextCursor;
  }
}

export async function createSaveFolder(name: string): Promise<SaveFolder> {
  const response = await apiRequest<{ id: number }>('/api/folders', {
    method: 'POST',
    body: { name },
  });
  if (!Number.isSafeInteger(response?.id) || response.id <= 0) {
    throw new Error('Invalid folder response');
  }
  return { id: response.id, name, emoji: null };
}

function getAiProviderSettings({ ignoreSettingsError = false } = {}) {
  const providers = apiRequest<ProviderModels[]>('/api/ai/providers/models', {
    query: { isMine: true },
  });
  const settings = apiRequest<UserSettings>('/api/users/me/settings');
  return Promise.all([providers, ignoreSettingsError ? settings.catch(() => undefined) : settings]);
}

function getCompatibleProviders(providers: ProviderModels[]) {
  return providers.flatMap(({ providerId, providerType, models }) => {
    const compatible = models
      .filter(({ userProviderId }) => userProviderId != null)
      .sort((left, right) => left.priority - right.priority);
    if (!compatible.length) return [];
    return [
      {
        providerId,
        providerType,
        label: providerLabels.get(providerType) ?? providerType,
        models: compatible,
      },
    ];
  });
}

export async function getSaveProviders(): Promise<SaveProvider[]> {
  const [providers, settings] = await getAiProviderSettings({ ignoreSettingsError: true });
  const defaultProviderId = settings?.ai?.defaultProvider?.id;
  const available = getCompatibleProviders(providers).flatMap(
    ({ providerId, providerType, label, models }) => {
      const model = models[0];
      if (model?.userProviderId == null) return [];
      return [
        {
          providerId,
          provider: {
            key: providerType,
            label,
            kind: getProviderKind(providerType),
            userProviderId: model.userProviderId,
            modelId: model.id,
          },
        },
      ];
    },
  );
  const defaultIndex =
    defaultProviderId == null
      ? 0
      : Math.max(
          0,
          available.findIndex(({ providerId }) => providerId === defaultProviderId),
        );
  return available.map(({ provider }, index) => ({
    ...provider,
    isDefault: index === defaultIndex,
  }));
}

export async function getAiDefault() {
  const [[response, settings], publicProviders] = await Promise.all([
    getAiProviderSettings(),
    apiRequest<ProviderModels[]>('/api/ai/providers/models', {
      auth: false,
      query: { isMine: false },
    }).catch(() => []),
  ]);
  const defaultProvider = settings?.ai?.defaultProvider;
  if (
    !defaultProvider ||
    (defaultProvider.id != null && !Number.isSafeInteger(defaultProvider.id))
  ) {
    throw new Error('Invalid AI settings response');
  }
  if (response.some(({ models }) => models.some(({ model }) => typeof model !== 'string'))) {
    throw new Error('Invalid AI model response');
  }
  const providers = getCompatibleProviders(response).flatMap(({ models: [model], ...provider }) =>
    model ? [{ ...provider, modelId: model.id }] : [],
  );
  const catalog = (publicProviders ?? []).flatMap(({ providerId, providerType, models }) => {
    const label = providerLabels.get(providerType);
    if (!label || !models.length) return [];
    const modelNames = models
      .toSorted((left, right) => left.priority - right.priority)
      .map(({ model }) => model);
    return [{ providerId, label, modelNames }];
  });
  return { providers, catalog, providerId: defaultProvider.id ?? null };
}

export async function updateAiDefault(providerId: number, modelId: number): Promise<void> {
  await apiRequest('/api/users/me/settings', {
    method: 'PATCH',
    body: { defaultProviderId: providerId, defaultModelId: modelId },
  });
}

export async function createSavedLink(request: SaveLinkRequest): Promise<{ id: number }> {
  const actionTitle = request.actionTitle.trim();
  const actions = actionTitle ? [{ title: actionTitle }] : [];
  const body = {
    url: request.url,
    title: request.title.trim(),
    folderId: request.folderId,
    memo: request.memo.trim() || null,
    thumbnailUrl: null,
    faviconUrl: null,
    isVideo: false,
  };
  if (request.kind === 'ai') {
    const { userProviderId, modelId } = request.provider;
    return apiRequest('/api/links/ai', {
      method: 'PUT',
      body: {
        ...body,
        userProviderId,
        modelId,
        generateTodo: request.generateAction ?? false,
        todos: actions.length ? actions : null,
      },
    });
  }
  return apiRequest('/api/links', {
    method: 'POST',
    body: { ...body, todos: actions, tags: [], sourceType: 'INPUT' },
  });
}
