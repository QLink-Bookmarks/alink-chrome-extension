import { getAuthView, onAuthViewChange } from './auth-session';
import { broadcast } from './broadcast';
import { registerMessageHandler } from './router';

export function registerAuthMessages(): void {
  registerMessageHandler('auth/get-state', ({ fresh }) => {
    if (fresh === undefined || fresh === true) return getAuthView(fresh);
  });
  onAuthViewChange((view) => void broadcast({ type: 'auth/changed', ...view }));
}
