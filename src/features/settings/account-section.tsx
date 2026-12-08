import { ExternalLink } from 'lucide-react';
import { useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { openAuthPage, requestSignOut } from '@/features/auth/client/auth-client';
import type { AuthStatus } from '@/features/auth/messages';
import { SettingsSection } from './settings-section';

const statusLabels = {
  'signed-in': '로그인되어 있어요',
  checking: '로그인 상태를 확인하고 있어요',
  'signed-out': '로그인되어 있지 않아요',
};

export function AccountSection({ status }: { status: AuthStatus }) {
  const signedIn = status === 'signed-in';
  const [signingOut, setSigningOut] = useState(false);
  const signOutPending = useRef(false);

  function handleOpenPage() {
    void openAuthPage(signedIn ? 'auth/open-web' : 'auth/open-login').catch(() => undefined);
  }

  async function handleSignOut() {
    if (signOutPending.current) return;
    signOutPending.current = true;
    setSigningOut(true);
    try {
      await requestSignOut();
    } catch {
      return;
    } finally {
      signOutPending.current = false;
      setSigningOut(false);
    }
  }

  return (
    <SettingsSection>
      <div className="settings-row">
        <p className="settings-account-status settings-label" role="status">
          <span aria-hidden="true" data-status={status} />
          {statusLabels[status]}
        </p>
        {status !== 'checking' && (
          <Button
            variant={signedIn ? 'outline' : 'default'}
            className="settings-button"
            onClick={handleOpenPage}
          >
            {signedIn && <ExternalLink aria-hidden="true" />}
            {signedIn ? 'ALink 열기' : 'ALink 로그인'}
          </Button>
        )}
      </div>
      {signedIn && (
        <div className="settings-row">
          <span className="settings-label">로그아웃</span>
          <Button
            variant="outline"
            className="settings-button"
            disabled={signingOut}
            onClick={() => void handleSignOut()}
          >
            로그아웃
          </Button>
        </div>
      )}
    </SettingsSection>
  );
}
