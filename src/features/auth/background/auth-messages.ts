import { getAuthView, onAuthViewChange, peekAuthView } from './auth-session';
import { broadcast } from './broadcast';
import { registerMessageHandler } from './router';

export function registerAuthMessages(): void {
  registerMessageHandler('auth/get-state', ({ fresh }) => {
    if (fresh === undefined || fresh === true) return getAuthView(fresh);
  });
  registerMessageHandler('auth/peek-state', () => peekAuthView());
  onAuthViewChange((view) => void broadcast({ type: 'auth/changed', ...view }));
}
