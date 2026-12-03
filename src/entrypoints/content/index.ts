import { defineContentScript } from 'wxt/utils/define-content-script';
import { createAlinkShadowRoot } from '@/lib/shadow-root';

export default defineContentScript({
  matches: ['<all_urls>'],
  allFrames: false,
  runAt: 'document_idle',
  cssInjectionMode: 'manual',
  async main(ctx) {
    const ui = await createAlinkShadowRoot(ctx);
    ui.mount();
  },
});
