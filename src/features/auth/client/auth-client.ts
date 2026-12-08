import { browser } from 'wxt/browser';
import type {
  AuthChanged,
  AuthGetState,
  AuthOpenPage,
  AuthPeekState,
  AuthSignOut,
  AuthSignOutResult,
  AuthView,
} from '../messages';

export function openAuthPage(type: AuthOpenPage['type']): Promise<unknown> {
  return browser.runtime.sendMessage({ type } satisfies AuthOpenPage);
}

export function requestAuthView(fresh?: true): Promise<AuthView> {
  const message: AuthGetState = { type: 'auth/get-state', ...(fresh ? { fresh } : {}) };
  return browser.runtime.sendMessage(message);
}

export function requestAuthSnapshot(): Promise<AuthView> {
  return browser.runtime.sendMessage({ type: 'auth/peek-state' } satisfies AuthPeekState);
}

export function requestSignOut(): Promise<AuthSignOutResult> {
  return browser.runtime.sendMessage({ type: 'auth/sign-out' } satisfies AuthSignOut);
}

export function subscribeToAuthView(listener: (view: AuthView) => void): () => void {
  const handleMessage = (message: AuthChanged | undefined, sender: { id?: string }) => {
    if (sender.id === browser.runtime.id && message?.type === 'auth/changed') listener(message);
  };
  browser.runtime.onMessage.addListener(handleMessage);
  return () => browser.runtime.onMessage.removeListener(handleMessage);
}
