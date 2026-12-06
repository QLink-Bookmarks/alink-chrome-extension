import { apiBaseUrl } from './api-config';
import { ApiHttpError, ApiNetworkError } from './api-error';
import { requesterHeader } from './requester-header';

type QueryValue = string | number | boolean;

export interface RequestOptions {
  method?: string;
  query?: Record<string, QueryValue | null | undefined>;
  body?: unknown;
  signal?: AbortSignal;
}

export async function apiFetch<T>(
  path: string,
  { method = 'GET', query, body, signal }: RequestOptions,
  token?: string,
  useWebSession = false,
): Promise<T> {
  const url = new URL(path, apiBaseUrl);
  if (
    !path.startsWith('/api/') ||
    !url.pathname.startsWith('/api/') ||
    url.origin !== new URL(apiBaseUrl).origin
  ) {
    throw new TypeError('Expected an API path');
  }
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value != null) url.searchParams.set(name, String(value));
  }
  const headers = new Headers({ Accept: 'application/json', ...requesterHeader });
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (body !== undefined) headers.set('Content-Type', 'application/json');
  if (useWebSession) headers.set('csrf_token', crypto.randomUUID());
  const jsonBody = body === undefined ? undefined : JSON.stringify(body);
  let response: Response;
  try {
    response = await fetch(url, {
      method,
      headers,
      body: jsonBody,
      signal,
      credentials: useWebSession ? 'include' : 'omit',
      cache: useWebSession ? 'no-store' : undefined,
      redirect: 'error',
    });
  } catch {
    throw new ApiNetworkError();
  }
  if (response.status === 204) return undefined as T;
  const payload = await response.json().catch(() => undefined);
  if (signal?.aborted) throw new ApiNetworkError();
  if (!response.ok || payload?.success !== true) {
    const code = payload?.error?.code;
    throw new ApiHttpError(response.status, typeof code === 'string' ? code : undefined);
  }
  return payload.data as T;
}
