import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { AuthView } from '../messages';
import { requestAuthView, subscribeToAuthView } from './auth-client';

export function useAuthState(readAuthView = requestAuthView) {
  const queryClient = useQueryClient();
  const [view, setView] = useState<AuthView>({ status: 'checking', session: 0 });
  const lastSession = useRef<number>(undefined);
  const revision = useRef(0);
  const acceptView = useCallback(
    (next: AuthView) => {
      if (
        next.status !== 'signed-in' ||
        (lastSession.current !== undefined && lastSession.current !== next.session)
      ) {
        queryClient.clear();
      }
      lastSession.current = next.session;
      setView(next);
    },
    [queryClient],
  );

  useEffect(() => {
    const initialRevision = ++revision.current;
    const unsubscribe = subscribeToAuthView((next) => {
      revision.current += 1;
      acceptView(next);
    });
    void readAuthView()
      .then((next) => {
        if (next && revision.current === initialRevision) acceptView(next);
      })
      .catch(() => undefined);
    return () => {
      revision.current += 1;
      unsubscribe();
    };
  }, [acceptView, readAuthView]);

  const recheck = useCallback(async () => {
    const currentRevision = ++revision.current;
    const next = await requestAuthView(true);
    if (next && revision.current === currentRevision) acceptView(next);
  }, [acceptView]);

  return { status: view.status, checkFailed: view.checkFailed, recheck };
}
