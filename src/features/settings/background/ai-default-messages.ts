import { assertAuthSession, peekAuthView } from '@/features/auth/background/auth-session';
import { registerMessageHandler } from '@/features/auth/background/router';
import { getAiDefault, updateAiDefault } from '@/features/save/background/save-api';
import type { AiDefaultResult } from '../ai-default-row';

export function registerAiDefaultMessages(): void {
  registerMessageHandler('settings/ai-default/get', async (): Promise<AiDefaultResult> => {
    try {
      const { status, session } = await peekAuthView();
      if (status !== 'signed-in') return { status: 'signed-out' };
      const settings = await getAiDefault();
      assertAuthSession(session);
      return { status: 'ok', ...settings };
    } catch {
      return { status: 'error' };
    }
  });
  registerMessageHandler('settings/ai-default/set', async ({ providerId, modelId }) => {
    if (
      typeof providerId !== 'number' ||
      !Number.isSafeInteger(providerId) ||
      typeof modelId !== 'number' ||
      !Number.isSafeInteger(modelId)
    ) {
      return { ok: false };
    }
    try {
      const { status, session } = await peekAuthView();
      if (status !== 'signed-in') return { ok: false };
      await updateAiDefault(providerId, modelId);
      assertAuthSession(session);
      return { ok: true };
    } catch {
      return { ok: false };
    }
  });
}
