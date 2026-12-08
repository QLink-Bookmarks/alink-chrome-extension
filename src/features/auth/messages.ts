export type AuthStatus = 'checking' | 'signed-in' | 'signed-out';

export interface AuthView {
  status: AuthStatus;
  session: number;
  checkFailed?: true;
}

export interface AuthGetState {
  type: 'auth/get-state';
  fresh?: true;
}

export interface AuthPeekState {
  type: 'auth/peek-state';
}

export type AuthChanged = AuthView & { type: 'auth/changed' };

export interface AuthOpenPage {
  type: 'auth/open-login' | 'auth/open-web';
}

export interface AuthSignOut {
  type: 'auth/sign-out';
}

export type AuthSignOutResult = { ok: true } | { ok: false; reason: 'network' };
