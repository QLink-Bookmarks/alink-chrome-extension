import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer, type ServerResponse } from 'node:http';
import { parseEnv } from 'node:util';
import type { ManageLink, ManageAction } from '../../../src/features/manage/messages';
import type { SearchLink } from '../../../src/features/search/messages';
import type {
  LinkDetail,
  ListedFolder,
  ListedLink,
} from '../../../src/features/url-index/background/index-api';

export const fixedExtensionId = 'obnlnmdeecgcafhkdcgkidhgjhmaleik';
const extensionOrigin = `chrome-extension://${fixedExtensionId}`;
const port = Number(
  process.env.E2E_MOCK_PORT ?? parseEnv(readFileSync('.env.e2e', 'utf8')).E2E_MOCK_PORT,
);
export const mockOrigin = `http://localhost:${port}`;

interface RecordedRequest {
  path: string;
  method?: string;
  requester?: string;
  authorization: boolean;
  cookie: boolean;
  csrf: boolean;
  fromExtension: boolean;
}

function respond(res: ServerResponse, status: number, body: object) {
  res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
}

function cookie(res: ServerResponse, value: string, maxAge = 1_200) {
  res.setHeader(
    'Set-Cookie',
    `refresh_token=${value}; Path=/api/auth; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Strict`,
  );
}

type MockAction = Partial<ManageAction>;
type MockLinkDetail = Omit<LinkDetail, 'actions' | 'title'> &
  Partial<Pick<ManageLink, 'title' | 'memo'>> & {
    summary?: string | null;
    tags?: string[];
    thumbnailUrl?: string | null;
    faviconUrl?: string | null;
    isVideo?: boolean;
    sourceType?: string;
    actions: MockAction[];
  };
type MockLink = Omit<ListedLink, 'title'> & { detail?: MockLinkDetail; publicOnly?: boolean };

function mockLinkDetail(link: MockLink): MockLinkDetail & { title: string } {
  return {
    id: link.id,
    url: link.url,
    createdAt: link.createdAt,
    folderId: link.folderId,
    folderName: link.folderName,
    folderEmoji: link.folderEmoji,
    memo: null,
    summary: null,
    tags: [],
    thumbnailUrl: null,
    faviconUrl: null,
    isVideo: false,
    sourceType: 'INPUT',
    isOwner: true,
    actions: [],
    ...link.detail,
    title: link.detail?.title ?? `Link ${link.id}`,
  };
}

interface MockManageBody {
  title?: string;
  linkId?: number;
  folderId?: number | null;
  memo?: string | null;
  summary?: string | null;
  tags?: string[];
  thumbnailUrl?: string | null;
  faviconUrl?: string | null;
  isVideo?: boolean;
  sourceType?: string;
  isCompleted?: boolean;
  reminderAt?: string | null;
}

interface IndexDataset {
  links: MockLink[];
  folders: (ListedFolder & { ownerId?: number | string })[];
}

interface MockSearchPage {
  cursor?: string;
  contents: (Pick<SearchLink, 'title' | 'url' | 'folderName' | 'folderEmoji'> & {
    id: number;
    contentSnippet?: SearchLink['snippet'];
  })[];
  nextCursor: string | null;
  hasNext: boolean;
}

interface MockProviderModels {
  providerId: number;
  providerType: string;
  models: { id: number; model?: string; priority: number; userProviderId: number | null }[];
}

export const mockSaveProviders: MockProviderModels[] = [
  {
    providerId: 1,
    providerType: 'CLAUDE',
    models: [
      { id: 15, model: 'claude-sonnet-4', priority: 2, userProviderId: 10 },
      { id: 5, model: 'claude-haiku-4.5', priority: 1, userProviderId: 10 },
    ],
  },
  {
    providerId: 2,
    providerType: 'OPENAI',
    models: [{ id: 6, model: 'gpt-4o-mini', priority: 1, userProviderId: 11 }],
  },
  {
    providerId: 3,
    providerType: 'GEMINI',
    models: [{ id: 7, model: 'gemini-2.0-flash', priority: 1, userProviderId: 12 }],
  },
];

interface MockSettings {
  theme: string;
  accent: string;
  allowsReminder: boolean;
  defaultModelId: number | null;
}

type MockSettingsPatch = Partial<{ [Key in keyof MockSettings]: MockSettings[Key] | null }> & {
  defaultProviderId?: number | null;
};

interface MockSaveBody extends Record<string, unknown> {
  url: string;
  title: string;
  folderId: number | null;
  memo: string | null;
  actions: { title: string }[] | null;
}

export async function startMockApi() {
  const requests: RecordedRequest[] = [];
  const indexRequests: (RecordedRequest & { query: Record<string, string>; account: string })[] =
    [];
  const versionRequests: (RecordedRequest & { url: string; hasBody: boolean })[] = [];
  const versionBehavior: { beforeResponse?: () => Promise<number | 'disconnect' | void> } = {};
  const indexDatasets = new Map<string, IndexDataset>();
  const indexBehavior: { beforeResponse?: (url: URL) => Promise<number | void> } = {};
  const searchRequests: (RecordedRequest & { query: Record<string, string>; hasBody: boolean })[] =
    [];
  const searchPages = new Map<string, MockSearchPage[]>();
  const searchBehavior: { beforeResponse?: (url: URL) => Promise<number | void> } = {};
  const manageRequests: (RecordedRequest & {
    query: Record<string, string>;
    body?: MockManageBody;
  })[] = [];
  const manageBehavior: {
    beforeResponse?: (url: URL, method?: string) => Promise<number | 'past-time' | void>;
  } = {};
  const providerModels = new Map<string, MockProviderModels[]>();
  const defaultProviderIds = new Map<string, number>();
  const accountSettings = new Map<string, MockSettings>();
  const settingsWrites: (RecordedRequest & { body: MockSettingsPatch })[] = [];
  const saveRequests: (RecordedRequest & {
    query: Record<string, string>;
    body?: MockSaveBody;
  })[] = [];
  const saveBehavior: { beforeResponse?: (url: URL, method?: string) => Promise<number | void> } =
    {};
  const folderCreateRequests: (RecordedRequest & { body: { name: string } })[] = [];
  const folderCreateBehavior: { beforeResponse?: () => Promise<number | 'disconnect' | void> } = {};
  const grace = new Map<string, number>();
  const accessTokens = new Map<string, string>();
  const behavior = {
    refreshDelay: 0,
    refresh: 'ok',
    signOut: 'ok',
    signOutDelay: 0,
    lifetime: 900,
    rejectProbe: 0,
  };
  let account = 'A';
  let currentCookie: string | undefined;
  let revision = 0;
  let lastActionId = 0;

  function nextActionId(dataset: IndexDataset) {
    for (const { detail } of dataset.links) {
      for (const { id } of detail?.actions ?? []) lastActionId = Math.max(lastActionId, id ?? 0);
    }
    return ++lastActionId;
  }

  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', mockOrigin);
    const path = url.pathname;
    const origin = req.headers.origin;
    if (origin && origin !== mockOrigin && origin !== extensionOrigin) {
      res.writeHead(403).end();
      return;
    }
    if (origin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Alink-Requester, csrf_token, Authorization, Content-Type',
      );
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE');
    }
    if (req.method === 'OPTIONS') {
      res.writeHead(204).end();
      return;
    }
    if (path === '/') {
      res
        .writeHead(200, { 'Content-Type': 'text/html' })
        .end('<!doctype html><title>Mock web</title><h1>Mock web</h1>');
      return;
    }
    if (path.startsWith('/fixture/page/')) {
      res
        .writeHead(200, { 'Content-Type': 'text/html' })
        .end(
          '<!doctype html><title>Link fixture</title><input aria-label="Text" style="position:fixed;top:5px"><main style="height:3000px">Link fixture</main>',
        );
      return;
    }
    if (path.startsWith('/fixture/links/')) {
      const article = new URL('/fixture/links/article', mockOrigin);
      article.hostname = '127.0.0.1';
      const body =
        path === '/fixture/links/entries'
          ? `<title>Entry fixture</title>
            <input aria-label="Text"><main>
              <p><a href="${article.href}" id="article">Winter <span>camping</span> checklist</a></p>
              <p><a href="/fixture/links/other" id="other">${'긴 글자 '.repeat(65)}</a></p>
              <p><a href="/fixture/links/image-target" id="image"><img width="20" height="20" alt="Image description" src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"></a></p>
              <p><a href="" id="empty">Empty href</a></p>
              <p><a href="#" id="hash">Hash only</a></p>
              <p><a href="javascript:void(0)" id="javascript">JavaScript</a></p>
              <p><a href="mailto:team@example.test" id="mailto">Mail</a></p>
              <p><a href="tel:1234" id="tel">Phone</a></p>
              <p><a href="?utm_source=fixture#section" id="same">Same page</a></p>
              <p><a href="#section" id="fragment">Same document</a></p>
              <iframe title="Link frame" src="/fixture/links/frame"></iframe>
              <p id="section">Outside the links</p>
            </main>
            <script>
              document.addEventListener('contextmenu', (event) => {
                document.body.dataset.contextmenu = String(event.defaultPrevented);
                event.preventDefault();
              });
              document.addEventListener('keydown', (event) => {
                document.body.dataset.keydown = event.key + ':' + event.defaultPrevented;
              });
            </script>`
          : path === '/fixture/links/frame'
            ? '<title>Link frame</title><a href="/fixture/links/frame-target">Frame link text</a>'
            : '<title>Link destination</title><main>Link destination</main>';
      res
        .writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
        .end(`<!doctype html>${body}`);
      return;
    }
    if (path === '/fixture/login' || path === '/fixture/logout') {
      grace.clear();
      if (path === '/fixture/login') {
        account = url.searchParams.get('account') ?? 'A';
        currentCookie = randomUUID();
        cookie(res, currentCookie);
      } else {
        currentCookie = undefined;
        cookie(res, '', 0);
      }
      res
        .writeHead(200, { 'Content-Type': 'text/html' })
        .end('<!doctype html><title>Mock web</title>');
      return;
    }

    const presentedCookie = req.headers.cookie?.match(/(?:^|;\s*)refresh_token=([^;]+)/)?.[1];
    const authorization = req.headers.authorization?.replace(/^Bearer /, '');
    const requester = req.headers['alink-requester'];
    const csrf = Boolean(req.headers.csrf_token);
    const recordedRequest = {
      path,
      method: req.method,
      requester: typeof requester === 'string' ? requester : undefined,
      authorization: Boolean(authorization),
      cookie: Boolean(presentedCookie),
      csrf,
      fromExtension: origin === extensionOrigin,
    };
    const indexEndpoint = req.method === 'GET' && /^\/api\/(links|folders)(?:\/\d+)?$/.test(path);
    const versionEndpoint = path === '/api/links/version';
    if (!indexEndpoint && !versionEndpoint) requests.push(recordedRequest);

    if (!requester) return respond(res, 404, {});
    const fail = (status: number, code: string) =>
      respond(res, status, { success: false, error: { code } });
    const succeed = (data: object | null, status = 200) =>
      respond(res, status, { success: true, data });
    const linkPath = path.match(/^\/api\/links\/(\d+)$/);
    const actionPath = path.match(/^\/api\/actions\/(\d+)(\/completed)?$/);
    const writeLink = linkPath && ['PATCH', 'PUT', 'DELETE'].includes(req.method ?? '');
    const writeAction =
      (path === '/api/actions' && req.method === 'POST') ||
      (actionPath && (req.method === 'PUT' || req.method === 'DELETE'));
    const readManage = req.method === 'GET' && (linkPath || path === '/api/folders');
    let manageBody: MockManageBody | undefined;
    if (writeLink || writeAction || readManage) {
      if (['PATCH', 'PUT', 'POST'].includes(req.method ?? '')) {
        try {
          manageBody = JSON.parse(Buffer.concat(await Array.fromAsync<Buffer>(req)).toString());
        } catch {
          return fail(400, 'INVALID_BODY');
        }
      }
      manageRequests.push({
        ...recordedRequest,
        query: Object.fromEntries(url.searchParams),
        body: manageBody,
      });
    }
    function rejectManage(status: number | 'past-time') {
      if (status === 'past-time') return fail(400, 'TODO_400_0009');
      if (status === 401) return fail(status, 'AUTH_401_0001');
      if (status === 403) return fail(status, writeAction ? 'TODO_403_0001' : 'LINK_403_0001');
      if (status === 404) return fail(status, writeAction ? 'TODO_404_0003' : 'LINK_404_0001');
      return fail(status, 'SERVER_ERROR');
    }

    if (path === '/api/auth/token/refresh/web' && req.method === 'POST') {
      if (!csrf) return fail(403, 'AUTH_403_0001');
      const { refresh, refreshDelay } = behavior;
      if (refreshDelay) await new Promise((resolve) => setTimeout(resolve, refreshDelay));
      if (refresh === 'disconnect') {
        req.socket.destroy();
        return;
      }
      if (refresh === 'server') return fail(500, 'SERVER_ERROR');
      if (!presentedCookie) return fail(401, 'AUTH_401_0005');
      if (refresh === 'reused') {
        currentCookie = undefined;
        grace.clear();
        return fail(401, 'AUTH_401_0007');
      }
      if (refresh === 'expired' || !currentCookie) return fail(401, 'AUTH_401_0006');
      const now = Date.now();
      if (presentedCookie === currentCookie) {
        grace.set(currentCookie, now + 60_000);
        currentCookie = randomUUID();
        revision += 1;
      } else if ((grace.get(presentedCookie) ?? 0) < now) {
        currentCookie = undefined;
        grace.clear();
        return fail(401, 'AUTH_401_0007');
      }
      cookie(res, currentCookie);
      const iat = Math.floor(now / 1_000);
      const payload = Buffer.from(
        JSON.stringify({ sub: account, iat, exp: iat + behavior.lifetime, nonce: randomUUID() }),
      ).toString('base64url');
      const accessToken = `.${payload}.`;
      accessTokens.set(accessToken, account);
      return succeed({ accessToken }, 201);
    }

    if (path === '/api/auth/signout' && req.method === 'DELETE') {
      if (!csrf) return fail(403, 'AUTH_403_0001');
      if (behavior.signOut === 'disconnect') {
        res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Length': 100 });
        res.write('{');
        await new Promise((resolve) => setTimeout(resolve, behavior.signOutDelay));
        req.socket.destroy();
        return;
      }
      if (!authorization || !accessTokens.has(authorization)) return fail(401, 'AUTH_401_0001');
      currentCookie = undefined;
      grace.clear();
      cookie(res, '', 0);
      return succeed(null);
    }

    if (path === '/api/users/me') {
      if (!authorization || !accessTokens.has(authorization)) return fail(401, 'AUTH_401_0001');
      if (behavior.rejectProbe > 0) {
        behavior.rejectProbe -= 1;
        return fail(401, 'AUTH_401_0001');
      }
      return succeed({});
    }

    const createLink = path === '/api/links' && req.method === 'POST';
    const organizeLink = path === '/api/links/ai' && req.method === 'PUT';
    const listProviders = path === '/api/ai/providers/models' && req.method === 'GET';
    const getSettings = path === '/api/users/me/settings' && req.method === 'GET';
    const updateSettings = path === '/api/users/me/settings' && req.method === 'PATCH';
    if (updateSettings) {
      const viewer = authorization && accessTokens.get(authorization);
      if (!viewer) return fail(401, 'AUTH_401_0001');
      let body: MockSettingsPatch;
      try {
        const chunks: Buffer[] = [];
        for await (const chunk of req) chunks.push(chunk);
        body = JSON.parse(Buffer.concat(chunks).toString());
      } catch {
        return fail(400, 'INVALID_BODY');
      }
      settingsWrites.push({ ...recordedRequest, body });
      const status = await saveBehavior.beforeResponse?.(url, req.method);
      if (res.destroyed) return;
      if (status) return fail(status, 'SERVER_ERROR');
      const saved = accountSettings.get(viewer);
      accountSettings.set(viewer, {
        theme: body.theme ?? saved?.theme ?? 'light',
        accent: body.accent ?? saved?.accent ?? 'pink',
        allowsReminder: body.allowsReminder ?? saved?.allowsReminder ?? true,
        defaultModelId: body.defaultModelId ?? saved?.defaultModelId ?? null,
      });
      if (body.defaultProviderId != null) defaultProviderIds.set(viewer, body.defaultProviderId);
      return succeed({});
    }
    if (path === '/api/folders' && req.method === 'POST') {
      let body: { name: string };
      try {
        body = JSON.parse(Buffer.concat(await Array.fromAsync<Buffer>(req)).toString());
      } catch {
        return fail(400, 'INVALID_BODY');
      }
      if (!body || typeof body.name !== 'string' || !body.name.trim() || body.name.length > 100) {
        return fail(400, 'INVALID_BODY');
      }
      folderCreateRequests.push({ ...recordedRequest, body });
      const status = await folderCreateBehavior.beforeResponse?.();
      if (res.destroyed) return;
      if (status === 'disconnect') return req.socket.destroy();
      const viewer = authorization && accessTokens.get(authorization);
      if (!viewer || status === 401) return fail(401, 'AUTH_401_0001');
      if (status) return fail(status, 'SERVER_ERROR');
      const dataset = indexDatasets.get(viewer) ?? { links: [], folders: [] };
      const duplicate = dataset.folders.some(
        ({ ownerId, name }) => String(ownerId ?? viewer) === viewer && name === body.name,
      );
      if (duplicate) return fail(409, 'FOLDER_409_0001');
      const id = dataset.folders.reduce((latest, folder) => Math.max(latest, folder.id), 0) + 1;
      dataset.folders.unshift({
        id,
        name: body.name,
        ownerId: viewer,
        emoji: '📁',
        isShared: false,
      });
      indexDatasets.set(viewer, dataset);
      return succeed({ id }, 201);
    }
    if (createLink || organizeLink || listProviders || getSettings) {
      let body: MockSaveBody | undefined;
      if (createLink || organizeLink) {
        try {
          const chunks: Buffer[] = [];
          for await (const chunk of req) chunks.push(chunk);
          body = JSON.parse(Buffer.concat(chunks).toString());
          if (!body || typeof body.url !== 'string') return fail(400, 'INVALID_BODY');
        } catch {
          return fail(400, 'INVALID_BODY');
        }
      }
      saveRequests.push({ ...recordedRequest, query: Object.fromEntries(url.searchParams), body });
      if (listProviders && url.searchParams.get('isMine') === 'false') {
        return succeed(
          mockSaveProviders.map(({ models, ...provider }) => ({
            ...provider,
            models: models.map(({ id, model, priority }) => ({ id, model, priority })),
          })),
        );
      }
      const viewer = authorization && accessTokens.get(authorization);
      if (!viewer) return fail(401, 'AUTH_401_0001');
      const status = await saveBehavior.beforeResponse?.(url, req.method);
      if (res.destroyed) return;
      if (status === 401) return fail(status, 'AUTH_401_0001');
      if (status) return fail(status, 'SERVER_ERROR');
      if (getSettings) {
        const settings = accountSettings.get(viewer);
        const providerId = defaultProviderIds.get(viewer) ?? null;
        const modelId = settings?.defaultModelId ?? null;
        const providers = providerModels.get(viewer) ?? [];
        return succeed({
          display: { theme: settings?.theme ?? 'light', accent: settings?.accent ?? 'pink' },
          behavior: { allowsReminderNotification: settings?.allowsReminder ?? true },
          ai: {
            defaultProvider: {
              id: providerId,
              type: providers.find(({ providerId: id }) => id === providerId)?.providerType ?? null,
            },
            defaultModel: {
              id: modelId,
              model:
                providers.flatMap(({ models }) => models).find(({ id }) => id === modelId)?.model ??
                null,
            },
          },
          providers: [],
        });
      }
      if (!body) return succeed(providerModels.get(viewer) ?? []);

      const dataset = indexDatasets.get(viewer) ?? { links: [], folders: [] };
      const { url: savedUrl, folderId, actions: actions } = body;
      const folder = dataset.folders.find(({ id }) => id === folderId);
      const id = dataset.links.reduce((latest, { id }) => Math.max(latest, id), 0) + 1;
      const link = {
        id,
        url: savedUrl,
        folderId,
        folderName: folder?.name ?? null,
        folderEmoji: folder?.emoji ?? null,
        createdAt: new Date().toISOString(),
        actionCounts: { open: actions?.length ?? 0 },
      };
      dataset.links.unshift({
        ...link,
        detail: {
          ...mockLinkDetail(link),
          title: body.title,
          memo: body.memo,
          actions:
            actions?.map(({ title }) => ({
              id: nextActionId(dataset),
              title,
              completedAt: null,
              reminderAt: null,
              repeatUntil: null,
              repeatDays: null,
              repeatTime: null,
            })) ?? [],
        },
      });
      indexDatasets.set(viewer, dataset);
      return succeed({ id }, createLink ? 201 : 200);
    }

    if (writeLink || writeAction) {
      const viewer = authorization && accessTokens.get(authorization);
      if (!viewer) return fail(401, 'AUTH_401_0001');
      const dataset = indexDatasets.get(viewer) ?? { links: [], folders: [] };
      const status = await manageBehavior.beforeResponse?.(url, req.method);
      if (res.destroyed) return;
      if (status) return rejectManage(status);

      if (writeLink) {
        const link = dataset.links.find(({ id }) => id === Number(linkPath[1]));
        if (!link) return req.method === 'DELETE' ? succeed(null) : fail(404, 'LINK_404_0001');
        const detail = mockLinkDetail(link);
        if (detail.isOwner === false || link.publicOnly) return fail(403, 'LINK_403_0001');
        if (req.method === 'DELETE') {
          dataset.links = dataset.links.filter(({ id }) => id !== link.id);
          return succeed(null);
        }
        const body = manageBody!;
        if (body.folderId !== undefined) {
          const folderId = body.folderId || null;
          const folder = dataset.folders.find(({ id }) => id === folderId);
          Object.assign(link, {
            folderId,
            folderName: folder?.name ?? null,
            folderEmoji: folder?.emoji ?? null,
          });
          Object.assign(detail, {
            folderId,
            folderName: link.folderName,
            folderEmoji: link.folderEmoji,
          });
        }
        if (req.method === 'PUT') {
          const { title, summary, tags, thumbnailUrl, faviconUrl, isVideo, sourceType } = body;
          Object.assign(detail, {
            title,
            summary,
            tags,
            thumbnailUrl,
            faviconUrl,
            isVideo,
            sourceType,
          });
        }
        if (body.memo !== undefined) detail.memo = body.memo || null;
        link.detail = detail;
        const saved = { folderId: detail.folderId, memo: detail.memo };
        return succeed(req.method === 'PUT' ? { ...saved, title: detail.title } : saved);
      }

      const actionId = Number(actionPath?.[1]);
      const link =
        req.method === 'POST'
          ? dataset.links.find(({ id }) => id === manageBody?.linkId)
          : dataset.links.find(({ detail }) => detail?.actions.some(({ id }) => id === actionId));
      if (!link) {
        if (req.method === 'DELETE') return succeed(null);
        return fail(404, req.method === 'POST' ? 'TODO_404_0002' : 'TODO_404_0003');
      }
      const detail = mockLinkDetail(link);
      if (detail.isOwner === false || link.publicOnly) {
        return fail(403, req.method === 'POST' ? 'LINK_403_0001' : 'TODO_403_0001');
      }
      let data: object | null = null;
      if (req.method === 'DELETE') {
        detail.actions = detail.actions.filter(({ id }) => id !== actionId);
      } else if (actionPath?.[2]) {
        const action = detail.actions.find(({ id }) => id === actionId)!;
        action.completedAt = manageBody?.isCompleted ? new Date().toISOString() : null;
        data = { completeAt: action.completedAt };
      } else {
        const action = {
          title: manageBody?.title,
          reminderAt: manageBody?.reminderAt ?? null,
          repeatUntil: null,
          repeatDays: null,
          repeatTime: null,
        };
        if (req.method === 'POST') {
          const id = nextActionId(dataset);
          detail.actions.push({ id, completedAt: null, ...action });
          data = { id };
        } else {
          Object.assign(
            detail.actions.find(({ id }) => id === actionId)!,
            action,
          );
          data = action;
        }
      }
      link.detail = detail;
      link.actionCounts.open = detail.actions.filter(
        ({ completedAt }) => completedAt == null,
      ).length;
      return succeed(data, req.method === 'POST' ? 201 : 200);
    }

    if (indexEndpoint || versionEndpoint) {
      if (versionEndpoint) {
        versionRequests.push({
          ...recordedRequest,
          url: url.href,
          hasBody: Boolean(
            Number(req.headers['content-length']) || req.headers['transfer-encoding'],
          ),
        });
      }
      const viewer = authorization && accessTokens.get(authorization);
      if (!viewer) return fail(401, 'AUTH_401_0001');
      const dataset = indexDatasets.get(viewer) ?? { links: [], folders: [] };
      if (versionEndpoint) {
        const version = createHash('sha256').update(JSON.stringify(dataset)).digest('hex');
        const status = await versionBehavior.beforeResponse?.();
        if (res.destroyed) return;
        if (status === 'disconnect') return req.socket.destroy();
        if (status === 401) return fail(status, 'AUTH_401_0001');
        if (status) return fail(status, 'SERVER_ERROR');
        res.setHeader('Cache-Control', 'private, no-cache');
        return succeed({ version });
      }
      const keyword = path === '/api/links' && url.searchParams.get('query');
      if (typeof keyword === 'string') {
        searchRequests.push({
          ...recordedRequest,
          query: Object.fromEntries(url.searchParams),
          hasBody: Boolean(
            Number(req.headers['content-length']) || req.headers['transfer-encoding'],
          ),
        });
        const status = await searchBehavior.beforeResponse?.(url);
        if (res.destroyed) return;
        if (status === 401) return fail(status, 'AUTH_401_0001');
        if (status) return fail(status, 'SERVER_ERROR');
        const cursor = url.searchParams.get('cursor') ?? undefined;
        const page = searchPages.get(keyword)?.find((page) => page.cursor === cursor);
        if (page) {
          const { contents, hasNext, nextCursor } = page;
          return succeed({ contents, hasNext, nextCursor });
        }
        return succeed({ contents: [], hasNext: false, nextCursor: null });
      }
      indexRequests.push({
        ...recordedRequest,
        query: Object.fromEntries(url.searchParams),
        account: viewer,
      });
      function scroll<T>(items: T[]) {
        const start = Number(url.searchParams.get('cursor') ?? 0);
        const size = Number(url.searchParams.get('size') ?? 20);
        const end = start + size;
        return {
          contents: items.slice(start, end),
          hasNext: end < items.length,
          nextCursor: String(end),
        };
      }
      function response() {
        if (path === '/api/links')
          return scroll(
            dataset.links.map((link) => {
              const { id, url, folderId, folderName, folderEmoji, createdAt, actionCounts } = link;
              return {
                id,
                url,
                title: mockLinkDetail(link).title,
                folderId,
                folderName,
                folderEmoji,
                createdAt,
                actionCounts,
              };
            }),
          );
        if (path === '/api/folders')
          return scroll(
            dataset.folders.map((folder) => ({ ...folder, ownerId: folder.ownerId ?? viewer })),
          );
        const id = Number(path.split('/').at(-1));
        if (path.startsWith('/api/folders/'))
          return dataset.folders.find((folder) => folder.id === id);
        const link = dataset.links.find((link) => link.id === id);
        if (!link) return;
        if (link.publicOnly) return { id, url: link.url };
        return mockLinkDetail(link);
      }
      const data = response();
      const status = await indexBehavior.beforeResponse?.(url);
      const manageStatus = readManage && (await manageBehavior.beforeResponse?.(url, req.method));
      if (res.destroyed) return;
      if (status) return fail(status, 'SERVER_ERROR');
      if (manageStatus) return rejectManage(manageStatus);
      if (!data)
        return fail(404, path.startsWith('/api/links/') ? 'LINK_404_0001' : 'FOLDER_404_0001');
      return succeed(data);
    }
    res.writeHead(404).end();
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, resolve);
  });
  return {
    requests,
    indexRequests,
    versionRequests,
    versionBehavior,
    indexDatasets,
    indexBehavior,
    searchRequests,
    searchPages,
    searchBehavior,
    manageRequests,
    manageBehavior,
    providerModels,
    defaultProviderIds,
    accountSettings,
    settingsWrites,
    saveRequests,
    saveBehavior,
    folderCreateRequests,
    folderCreateBehavior,
    behavior,
    get revision() {
      return revision;
    },
    close: () => {
      server.closeAllConnections();
      return new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    },
  };
}
