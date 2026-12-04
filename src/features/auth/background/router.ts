import { browser } from 'wxt/browser';

type Sender = Parameters<Parameters<typeof browser.runtime.onMessage.addListener>[0]>[1];
type MessageHandler = (
  message: Record<string, unknown>,
  sender: Sender,
) => Promise<unknown> | undefined;

const handlers = new Map<string, MessageHandler>();

export function registerMessageHandler(type: string, handler: MessageHandler): void {
  handlers.set(type, handler);
}

export function startMessageRouter(): void {
  browser.runtime.onMessage.addListener((message: unknown, sender, sendResponse) => {
    if (sender.id !== browser.runtime.id || !message || typeof message !== 'object') return;
    const input = message as Record<string, unknown>;
    if (typeof input.type !== 'string') return;
    const pending = handlers.get(input.type)?.(input, sender);
    if (!pending) return;
    void pending.then(sendResponse, () => sendResponse(undefined));
    return true;
  });
}
