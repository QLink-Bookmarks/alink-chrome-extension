import { defineBackground } from 'wxt/utils/define-background';
import { browser } from 'wxt/browser';
import { registerAuthMessages } from '@/features/auth/background/auth-messages';
import { requestInitialAuthCheck, startAuth } from '@/features/auth/background/auth-session';
import { registerDevAuthMessages } from '@/features/auth/background/dev-auth-messages';
import { startMessageRouter } from '@/features/auth/background/router';

export default defineBackground(() => {
  registerAuthMessages();
  startMessageRouter();
  browser.runtime.onStartup.addListener(() => void requestInitialAuthCheck());
  browser.runtime.onInstalled.addListener(() => void requestInitialAuthCheck());
  if (import.meta.env.MODE !== 'production') registerDevAuthMessages();
  void startAuth();
});
