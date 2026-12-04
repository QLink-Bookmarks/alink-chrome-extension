export class AuthRequiredError extends Error {
  constructor() {
    super('Authentication required');
    this.name = 'AuthRequiredError';
  }
}

export class ApiNetworkError extends Error {
  constructor() {
    super('API request unavailable');
    this.name = 'ApiNetworkError';
  }
}

export class ApiHttpError extends Error {
  constructor(
    readonly status: number,
    readonly code?: string,
  ) {
    super(`API request failed (${status})`);
    this.name = 'ApiHttpError';
  }
}

export function isAuthRejection(error: unknown): boolean {
  return (
    error instanceof ApiHttpError && error.status === 401 && !!error.code?.startsWith('AUTH_401_')
  );
}
