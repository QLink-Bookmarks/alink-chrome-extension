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
  models: { id: number; priority: number; userProviderId: number | null }[];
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

export async function getSaveProviders(): Promise<SaveProvider[]> {
  const [providers, settings] = await Promise.all([
    apiRequest<ProviderModels[]>('/api/ai/providers/models', { query: { isMine: true } }),
    apiRequest<UserSettings>('/api/users/me/settings').catch(() => undefined),
  ]);
  const defaultProviderId = settings?.ai?.defaultProvider?.id;
  const defaultModelId = settings?.ai?.defaultModel?.id;
  const available = providers.flatMap(({ providerId, providerType, models }) => {
    const compatibleModels = models.filter(({ userProviderId }) => userProviderId != null);
    const defaultModel =
      providerId === defaultProviderId
        ? compatibleModels.find(({ id }) => id === defaultModelId)
        : undefined;
    const model =
      defaultModel ?? compatibleModels.sort((left, right) => left.priority - right.priority)[0];
    if (model?.userProviderId == null) return [];
    return [
      {
        providerId,
        provider: {
          key: providerType,
          label: providerLabels.get(providerType) ?? providerType,
          kind: getProviderKind(providerType),
          userProviderId: model.userProviderId,
          modelId: model.id,
        },
      },
    ];
  });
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
