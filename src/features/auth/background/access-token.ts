export interface AccessToken {
  value: string;
  userId: string;
  expiresAt: number;
}

export function readAccessToken(value: unknown, receivedAt: number): AccessToken | undefined {
  if (typeof value !== 'string') return;
  const [, payload] = value.split('.');
  if (!payload) return;
  try {
    const base64 = payload.replaceAll('-', '+').replaceAll('_', '/');
    const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
    const { sub, iat, exp } = JSON.parse(new TextDecoder().decode(bytes));
    if (
      typeof sub === 'string' &&
      sub &&
      Number.isFinite(iat) &&
      Number.isFinite(exp) &&
      exp > iat
    ) {
      return { value, userId: sub, expiresAt: receivedAt + (exp - iat) * 1_000 };
    }
  } catch {
    return;
  }
}
