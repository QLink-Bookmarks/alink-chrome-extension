import { defineBackground } from 'wxt/utils/define-background';
import { browser } from 'wxt/browser';
import { registerAuthMessages } from '@/features/auth/background/auth-messages';
import { requestInitialAuthCheck, startAuth } from '@/features/auth/background/auth-session';
import { registerAuthTabs } from '@/features/auth/background/auth-tabs';
import { registerDevAuthMessages } from '@/features/auth/background/dev-auth-messages';
import { startMessageRouter } from '@/features/auth/background/router';
import { registerManageMessages } from '@/features/manage/background/manage-messages';
import { registerMatePositionRelay } from '@/features/mate/background/position-relay';
import { registerSaveEntries } from '@/features/save/background/save-entries';
import { registerSaveMessages } from '@/features/save/background/save-messages';
import { registerDevUrlIndexMessages } from '@/features/url-index/background/dev-url-index-messages';
import { registerUrlIndex } from '@/features/url-index/background/url-index';

export default defineBackground(() => {
  registerAuthMessages();
  registerAuthTabs();
  registerUrlIndex();
  registerManageMessages();
  registerSaveMessages();
  registerSaveEntries();
  registerMatePositionRelay();
  startMessageRouter();
  browser.runtime.onStartup.addListener(() => void requestInitialAuthCheck());
  browser.runtime.onInstalled.addListener(() => void requestInitialAuthCheck());
  if (import.meta.env.MODE !== 'production') registerDevAuthMessages();
  if (import.meta.env.MODE === 'e2e') registerDevUrlIndexMessages();
  void startAuth();
});
