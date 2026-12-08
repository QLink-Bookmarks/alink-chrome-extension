import { ApiNetworkError, AuthRequiredError } from '@/lib/api/api-error';
import type { AuthView } from '../messages';
import type { AccessToken } from './access-token';
import { readAuthRecord, writeAuthRecord, type AuthState } from './auth-storage';
import { refreshWebSession, waitForWebSession, type RefreshResult } from './refresh';
import { clearUserData } from './user-data-cleaners';

const checkingRetryMs = 30_000;
const signedOutRetryMs = 60_000;
const freshRetryMs = 5_000;
const earlyRefreshMs = 60_000;

type AuthListener = (next: AuthState, prev: AuthState) => void;
type ViewListener = (view: AuthView) => void;
type RefreshOutcome = RefreshResult['status'] | 'superseded';

const authListeners = new Set<AuthListener>();
const viewListeners = new Set<ViewListener>();
let state: AuthState = { status: 'checking' };
let token: AccessToken | undefined;
let session = 0;
let checkDueAt = 0;
let lastAttemptAt = 0;
let lastFreshAt = -Infinity;
let checkFailed = false;
let initialized: Promise<void> | undefined;
let inFlight: Promise<RefreshOutcome> | undefined;
let waiting: Promise<RefreshOutcome> | undefined;
let transition = Promise.resolve();
let lastRefresh: string | undefined;

function initialize(): Promise<void> {
  return (initialized ??= readAuthRecord()
    .then((record) => {
      if (!record) return;
      state =
        record.status === 'signed-in'
          ? { status: record.status, userId: record.userId }
          : { status: record.status };
      session = record.session;
      checkDueAt = record.checkDueAt;
      lastAttemptAt = record.lastAttemptAt;
    })
    .catch(() => console.warn('AuthStorageError')));
}

function persist(): Promise<void> | undefined {
  if (state.status !== 'checking') {
    return writeAuthRecord({ ...state, session, checkDueAt, lastAttemptAt }).catch(() => {
      console.warn('AuthStorageError');
    });
  }
}

function view(): AuthView {
  return { status: state.status, session, ...(checkFailed ? { checkFailed: true } : {}) };
}

function notifyView(): void {
  const snapshot = view();
  for (const listener of viewListeners) listener(snapshot);
}

function changeState(
  next: AuthState,
  nextToken?: AccessToken,
  expectedSession = session,
): Promise<boolean> {
  const changing = transition.then(async () => {
    if (expectedSession !== session) return false;
    const prev = state;
    const changedAccount =
      prev.status === 'signed-in' && next.status === 'signed-in' && prev.userId !== next.userId;
    const changed = changedAccount || next.status !== prev.status;
    if (changed && (next.status === 'signed-out' || changedAccount)) {
      session += 1;
      token = undefined;
      await clearUserData();
    }
    token = nextToken;
    state = next;
    checkFailed = false;
    checkDueAt = nextToken?.expiresAt ?? lastAttemptAt + signedOutRetryMs;
    await persist();
    if (changed) {
      for (const listener of authListeners) {
        try {
          listener(next, prev);
        } catch {
          console.warn('AuthSubscriberError');
        }
      }
      notifyView();
    }
    return true;
  });
  transition = changing.then(
    () => undefined,
    () => undefined,
  );
  return changing;
}

function recordUnavailable(result: Extract<RefreshResult, { status: 'unavailable' }>): void {
  lastRefresh = result.reason;
  if (state.status === 'checking') {
    checkDueAt = Date.now() + checkingRetryMs;
    if (!checkFailed) {
      checkFailed = true;
      notifyView();
    }
  }
}

function refresh(): Promise<RefreshOutcome> {
  if (inFlight) return waiting!;
  const startedSession = session;
  lastAttemptAt = Date.now();
  if (state.status === 'signed-out') checkDueAt = lastAttemptAt + signedOutRetryMs;
  const pending = refreshWebSession().then(async (result): Promise<RefreshOutcome> => {
    if (session !== startedSession) return 'superseded';
    if (result.status === 'unavailable') {
      recordUnavailable(result);
      await persist();
      return result.status;
    }
    lastRefresh = result.status;
    const changed =
      result.status === 'success'
        ? await changeState(
            { status: 'signed-in', userId: result.token.userId },
            result.token,
            startedSession,
          )
        : await changeState({ status: 'signed-out' }, undefined, startedSession);
    return changed ? result.status : 'superseded';
  });
  inFlight = pending.finally(() => {
    inFlight = undefined;
    waiting = undefined;
  });
  waiting = waitForWebSession(inFlight, () => {
    if (session === startedSession) recordUnavailable({ status: 'unavailable', reason: 'timeout' });
    return 'unavailable';
  });
  return waiting;
}

function checkIfDue(): void {
  if (!lastAttemptAt || Date.now() >= checkDueAt) void refresh();
}

export async function startAuth(): Promise<void> {
  await initialize();
  checkIfDue();
}

export async function requestInitialAuthCheck(): Promise<void> {
  await initialize();
  checkIfDue();
  await waiting;
}

export async function getAuthState(): Promise<AuthState> {
  await initialize();
  await transition;
  checkIfDue();
  return state;
}

export function onAuthChange(listener: AuthListener): () => void {
  authListeners.add(listener);
  return () => authListeners.delete(listener);
}

export function onAuthViewChange(listener: ViewListener): () => void {
  viewListeners.add(listener);
  return () => viewListeners.delete(listener);
}

export async function peekAuthView(): Promise<AuthView> {
  await initialize();
  await transition;
  return view();
}

export async function getAuthView(fresh?: true): Promise<AuthView> {
  await initialize();
  await transition;
  if (fresh && state.status !== 'signed-in') {
    const now = Date.now();
    if (now >= lastFreshAt + freshRetryMs) {
      lastFreshAt = now;
      await refresh();
    } else {
      await waiting;
    }
  } else {
    checkIfDue();
  }
  return view();
}

export async function whenAuthSettled(): Promise<AuthState> {
  await initialize();
  await waiting;
  await transition;
  return state;
}

export function assertAuthSession(expectedSession: number): void {
  if (expectedSession !== session) throw new AuthRequiredError();
}

export async function getRequestToken(
  rejected?: string,
  requestSession?: number,
): Promise<{ value: string; session: number }> {
  await initialize();
  await transition;
  const initial = state;
  const expectedSession = session;
  if (requestSession !== undefined) assertAuthSession(requestSession);
  if (initial.status === 'checking') {
    checkIfDue();
    await whenAuthSettled();
  }
  if (state.status === 'checking') throw new ApiNetworkError();
  if (state.status === 'signed-out') throw new AuthRequiredError();
  if (initial.status === 'signed-in') assertAuthSession(expectedSession);
  if (
    !token ||
    (rejected === undefined
      ? token.expiresAt - Date.now() < earlyRefreshMs
      : token.value === rejected)
  ) {
    const outcome = await refresh();
    assertAuthSession(expectedSession);
    if (outcome === 'unavailable') throw new ApiNetworkError();
    if (outcome !== 'success' || !token) throw new AuthRequiredError();
  }
  return { value: token.value, session };
}

export async function getSignOutToken(): Promise<{ value: string; session: number } | undefined> {
  await initialize();
  await transition;
  if (state.status === 'signed-out') return;
  if (!token || token.expiresAt <= Date.now()) {
    const outcome = await refresh();
    if (outcome === 'rejected') return;
    if (outcome !== 'success' || !token) throw new ApiNetworkError();
  }
  return { value: token.value, session };
}

export async function finishSignOut(expectedSession: number): Promise<boolean> {
  if (expectedSession === session) lastAttemptAt = Date.now();
  const changed = await changeState({ status: 'signed-out' }, undefined, expectedSession);
  return changed || state.status === 'signed-out';
}

export async function refreshAuthNow(): Promise<void> {
  await initialize();
  await transition;
  await refresh();
}

export async function getAuthDiagnostics() {
  await initialize();
  return { checkDueAt, lastRefresh };
}
