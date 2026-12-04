import { assertAuthSession, getRequestToken } from '@/features/auth/background/auth-session';
import { requestTimeoutMs } from './api-config';
import { AuthRequiredError, isAuthRejection } from './api-error';
import { apiFetch, type RequestOptions } from './api-fetch';

export async function apiRequest<T>(
  path: string,
  { auth = true, signal, ...options }: RequestOptions & { auth?: boolean } = {},
): Promise<T> {
  if (!path.startsWith('/api/')) throw new TypeError('Expected an API path');
  async function send(token?: string) {
    const timeout = AbortSignal.timeout(requestTimeoutMs);
    return apiFetch<T>(
      path,
      { ...options, signal: signal ? AbortSignal.any([signal, timeout]) : timeout },
      token,
    );
  }
  if (!auth) return send();
  const first = await getRequestToken();
  async function sendForSession(token: string) {
    assertAuthSession(first.session);
    try {
      return await send(token);
    } finally {
      assertAuthSession(first.session);
    }
  }
  try {
    return await sendForSession(first.value);
  } catch (error) {
    if (!isAuthRejection(error)) throw error;
  }
  const retry = await getRequestToken(first.value, first.session);
  try {
    return await sendForSession(retry.value);
  } catch (error) {
    if (isAuthRejection(error)) throw new AuthRequiredError();
    throw error;
  }
}
