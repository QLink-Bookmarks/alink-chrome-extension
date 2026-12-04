import { requestTimeoutMs } from '@/lib/api/api-config';
import { ApiHttpError, ApiNetworkError, isAuthRejection } from '@/lib/api/api-error';
import { apiFetch } from '@/lib/api/api-fetch';
import { readAccessToken, type AccessToken } from './access-token';

export type RefreshResult =
  | { status: 'success'; token: AccessToken }
  | { status: 'rejected' }
  | {
      status: 'unavailable';
      reason: 'network' | 'timeout' | 'server' | 'configuration' | 'response';
    };

export async function refreshWebSession(): Promise<RefreshResult> {
  try {
    const data = await apiFetch<{ accessToken?: unknown }>(
      '/api/auth/token/refresh/web',
      { method: 'POST' },
      undefined,
      true,
    );
    const token = readAccessToken(data?.accessToken, Date.now());
    return token ? { status: 'success', token } : { status: 'unavailable', reason: 'response' };
  } catch (error) {
    if (isAuthRejection(error)) return { status: 'rejected' };
    if (error instanceof ApiHttpError) {
      if (error.status === 403 || error.status === 404) {
        console.warn('AuthConfigurationError');
        return { status: 'unavailable', reason: 'configuration' };
      }
      return { status: 'unavailable', reason: error.status >= 500 ? 'server' : 'response' };
    }
    return { status: 'unavailable', reason: 'network' };
  }
}

export function waitForWebSession<T>(pending: Promise<T>, onTimeout?: () => T): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const timeout = new Promise<T>((resolve, reject) => {
    timer = setTimeout(() => {
      if (onTimeout) resolve(onTimeout());
      else reject(new ApiNetworkError());
    }, requestTimeoutMs);
  });
  return Promise.race([pending, timeout]).finally(() => clearTimeout(timer));
}
