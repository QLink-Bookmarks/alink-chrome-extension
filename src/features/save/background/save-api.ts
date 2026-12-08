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
  ai?: { defaultProvider?: { id?: number | null }; defaultModel?: { id?: number | null } };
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
  const defaultModelId = settings?.ai?.defaultModel?.id;
  const available = getCompatibleProviders(providers).flatMap(
    ({ providerId, providerType, label, models }) => {
      const defaultModel =
        providerId === defaultProviderId
          ? models.find(({ id }) => id === defaultModelId)
          : undefined;
      const model = defaultModel ?? models[0];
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
  const [response, settings] = await getAiProviderSettings();
  const { defaultProvider, defaultModel } = settings?.ai ?? {};
  if (
    !defaultProvider ||
    !defaultModel ||
    (defaultProvider.id != null && !Number.isSafeInteger(defaultProvider.id)) ||
    (defaultModel.id != null && !Number.isSafeInteger(defaultModel.id))
  ) {
    throw new Error('Invalid AI settings response');
  }
  if (response.some(({ models }) => models.some(({ model }) => typeof model !== 'string'))) {
    throw new Error('Invalid AI model response');
  }
  const providers = getCompatibleProviders(response).map(({ models, ...provider }) => ({
    ...provider,
    models: models.map(({ id, model }) => ({ id, model })),
  }));
  const providerId = defaultProvider.id ?? null;
  return { providers, providerId, modelId: providerId === null ? null : (defaultModel.id ?? null) };
}

export async function updateAiDefault(providerId: number, modelId: number): Promise<void> {
  await apiRequest('/api/users/me/settings', {
    method: 'PATCH',
    body: { defaultProviderId: providerId, defaultModelId: modelId },
  });
}

export async function createSavedLink(request: SaveLinkRequest): Promise<{ id: number }> {
  const actionTitle = request.actionTitle.trim();
  const todos = actionTitle ? [{ title: actionTitle }] : [];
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
        generateTodo: request.generateTodo ?? false,
        todos: todos.length ? todos : null,
      },
    });
  }
  return apiRequest('/api/links', {
    method: 'POST',
    body: { ...body, todos, tags: [], sourceType: 'INPUT' },
  });
}
