import { browser } from 'wxt/browser';

export type AuthState =
  { status: 'checking' } | { status: 'signed-in'; userId: string } | { status: 'signed-out' };

export type AuthRecord = Exclude<AuthState, { status: 'checking' }> & {
  session: number;
  checkDueAt: number;
  lastAttemptAt: number;
};

const authSessionKey = 'authSession';

export async function readAuthRecord(): Promise<AuthRecord | undefined> {
  const stored = await browser.storage.session.get(authSessionKey);
  const record = stored[authSessionKey] as AuthRecord | undefined;
  if (
    (record?.status === 'signed-out' ||
      (record?.status === 'signed-in' && typeof record.userId === 'string')) &&
    Number.isSafeInteger(record.session) &&
    Number.isFinite(record.checkDueAt) &&
    Number.isFinite(record.lastAttemptAt)
  ) {
    return record;
  }
}

export function writeAuthRecord(record: AuthRecord): Promise<void> {
  return browser.storage.session.set({ [authSessionKey]: record });
}
