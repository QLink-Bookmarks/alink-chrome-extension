import { useEffect, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { openAuthPage } from '@/features/auth/client/auth-client';
import type { AuthStatus } from '@/features/auth/messages';

interface AuthPanelProps {
  status: AuthStatus;
  checkFailed?: boolean;
  titleId?: string;
  descriptionId?: string;
  portrait?: ReactNode;
  surface: 'bubble' | 'popup';
}

function Checking({ centered }: { centered: boolean }) {
  const [waiting, setWaiting] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setWaiting(true), 300);
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <>
      {!waiting && <Skeleton className="my-[3px] h-[14px] w-[62%]" />}
      <div className="auth-checking" data-centered={centered} role="status">
        {waiting && (
          <>
            <span className="auth-spinner" aria-hidden="true" />
            로그인 상태를 확인하고 있어요
          </>
        )}
      </div>
    </>
  );
}

export function AuthPanel({
  status,
  checkFailed,
  titleId,
  descriptionId,
  portrait,
  surface,
}: AuthPanelProps) {
  const signedIn = status === 'signed-in';
  const checking = status === 'checking' && !checkFailed;
  const failed = status === 'checking' && checkFailed;

  return (
    <section className="auth-panel">
      <div className="auth-panel-head">
        {portrait}
        <div className="auth-panel-text" role={failed ? 'alert' : undefined}>
          {signedIn ? (
            <h2 className="auth-signed-in">
              <span aria-hidden="true" />
              로그인되어 있어요
            </h2>
          ) : checking ? (
            <Checking centered={surface === 'bubble'} />
          ) : (
            <h2 id={titleId}>
              {failed ? '로그인 상태를 확인하지 못했어요' : '메이트가 기다리고 있어요'}
            </h2>
          )}
          {failed && (
            <p id={descriptionId}>
              {surface === 'bubble'
                ? '잠시 뒤 메이트를 다시 눌러 확인해주세요'
                : '잠시 뒤 다시 열어 확인해주세요'}
            </p>
          )}
        </div>
      </div>
      {checking && <div className="auth-button-slot" aria-hidden="true" />}
      {!signedIn && !checking && (
        <Button
          variant={failed ? 'secondary' : 'default'}
          onClick={() =>
            void openAuthPage(failed ? 'auth/open-web' : 'auth/open-login').catch(() => undefined)
          }
        >
          {failed ? 'ALink 열기' : 'ALink 로그인'}
        </Button>
      )}
    </section>
  );
}
