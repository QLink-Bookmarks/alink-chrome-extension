import { ApiHttpError, isAuthRejection } from '@/lib/api/api-error';
import { apiFetch } from '@/lib/api/api-fetch';
import { finishSignOut, getSignOutToken } from './auth-session';
import { waitForWebSession } from './refresh';

type SignOutResult = { ok: true } | { ok: false; reason: 'network' };
const unavailable = { ok: false, reason: 'network' } as const;
let waiting: Promise<SignOutResult> | undefined;

async function signOutWebSession(): Promise<SignOutResult> {
  try {
    const token = await getSignOutToken();
    if (!token) return { ok: true };
    try {
      await apiFetch('/api/auth/signout', { method: 'DELETE' }, token.value, true);
    } catch (error) {
      const missingUser =
        error instanceof ApiHttpError && error.status === 404 && error.code === 'USER_404_0001';
      if (!missingUser && !isAuthRejection(error)) return unavailable;
    }
    return (await finishSignOut(token.session)) ? { ok: true } : unavailable;
  } catch {
    return unavailable;
  }
}

export function signOut(): Promise<SignOutResult> {
  if (waiting) return waiting;
  const pending = signOutWebSession().finally(() => {
    waiting = undefined;
  });
  waiting = waitForWebSession(pending, () => unavailable);
  return waiting;
}
