import { browser } from 'wxt/browser';
import { apiRequest } from '@/lib/api/api-client';
import { ApiHttpError } from '@/lib/api/api-error';
import { getAuthDiagnostics, onAuthChange, refreshAuthNow } from './auth-session';
import { registerMessageHandler } from './router';
import { signOut } from './sign-out';
import { registerUserDataCleaner } from './user-data-cleaners';

export function registerDevAuthMessages(): void {
  const probeKey = 'devAuthProbe';
  const accounts = new Map<string, number>();
  const events: string[] = [];
  const pageUrl = `chrome-extension://${browser.runtime.id}/dev-auth.html`;

  registerUserDataCleaner(probeKey, async () => {
    await browser.storage.local.remove(probeKey);
    events.push('지우기 완료');
  });
  onAuthChange((next, prev) => {
    if (next.status === 'signed-out') {
      events.push('로그인 안 됨');
    } else if (next.status === 'signed-in') {
      if (!accounts.has(next.userId)) accounts.set(next.userId, accounts.size);
      const account = `계정 ${String.fromCharCode(65 + accounts.get(next.userId)!)}`;
      events.push(prev.status === 'signed-in' ? `계정 변경(${account})` : `로그인됨(${account})`);
    }
  });

  function register(type: string, handle: () => Promise<unknown>) {
    registerMessageHandler(type, (_message, sender) => {
      if (sender.url === pageUrl) return handle();
    });
  }

  register('dev/auth-diagnostics', async () => ({ ...(await getAuthDiagnostics()), events }));
  register('dev/auth-refresh', refreshAuthNow);
  register('dev/auth-sign-out', async () => {
    const result = await signOut();
    if (!result.ok) events.push('로그아웃 실패');
    return result;
  });
  register('dev/auth-probe', async () => {
    try {
      await apiRequest('/api/users/me');
      await browser.storage.local.set({ [probeKey]: true });
      return { ok: true };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof ApiHttpError ? 'ApiHttpError' : (error as Error).name,
      };
    }
  });
}
