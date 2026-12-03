const cleaners = new Map<string, () => Promise<void>>();

export function registerUserDataCleaner(name: string, clean: () => Promise<void>): void {
  cleaners.set(name, clean);
}

export async function clearUserData(): Promise<void> {
  for (const clean of cleaners.values()) {
    try {
      await clean();
    } catch {
      console.warn('AuthDataCleanupError');
    }
  }
}
