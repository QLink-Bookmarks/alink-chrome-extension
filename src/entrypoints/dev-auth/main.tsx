import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import { browser } from 'wxt/browser';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { subscribeToAuthView } from '@/features/auth/client/auth-client';
import { useAuthState } from '@/features/auth/client/use-auth-state';
import {
  urlIndexChanged,
  urlIndexLookup,
  type UrlIndexResult,
} from '@/features/url-index/messages';
import { QueryProvider } from '@/providers/query-provider';
import { ThemeProvider } from '@/providers/theme-provider';
import '@/styles/page.css';

interface Diagnostics {
  checkDueAt: number;
  lastRefresh?: string;
  events: string[];
}

type ProbeResult = { ok: true } | { ok: false; error: string };

const labels = { checking: '확인 중', 'signed-in': '로그인됨', 'signed-out': '로그인 안 됨' };
const probeQueryKey = ['dev-auth-probe'];
const refreshLabels: Record<string, string> = {
  success: '성공',
  rejected: '인증 실패',
  network: '네트워크 오류',
  timeout: '시간 초과',
  server: '서버 오류',
  configuration: '설정 오류',
  response: '응답 오류',
};

function UrlIndexCheck() {
  const [url, setUrl] = useState('');
  const [lookup, setLookup] = useState<{ url: string }>();
  const [result, setResult] = useState<UrlIndexResult>();

  useEffect(() => {
    if (!lookup) return;
    let latest = 0;
    async function update(url: string) {
      const request = ++latest;
      const next: UrlIndexResult | undefined = await browser.runtime
        .sendMessage({ type: urlIndexLookup, url })
        .catch(() => undefined);
      if (request === latest) setResult(next ?? { status: 'unknown' });
    }
    function handleChange(message: { type?: string }) {
      if (message?.type === urlIndexChanged && lookup) void update(lookup.url);
    }
    browser.runtime.onMessage.addListener(handleChange);
    void update(lookup.url);
    return () => {
      latest += 1;
      browser.runtime.onMessage.removeListener(handleChange);
    };
  }, [lookup]);

  return (
    <section className="grid gap-2">
      <h2 className="font-semibold">저장 URL 조회</h2>
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          setResult(undefined);
          setLookup({ url });
        }}
      >
        <Input
          aria-label="조회할 URL"
          value={url}
          onChange={(event) => setUrl(event.target.value)}
        />
        <Button type="submit">조회</Button>
      </form>
      {result && <pre className="overflow-auto">{JSON.stringify(result, null, 2)}</pre>}
    </section>
  );
}

function AuthCheck() {
  const { status, checkFailed, recheck } = useAuthState();
  const queryClient = useQueryClient();
  const [diagnostics, setDiagnostics] = useState<Diagnostics>();
  const [message, setMessage] = useState('');
  const subscribeToProbe = useCallback(
    (notify: () => void) => queryClient.getQueryCache().subscribe(notify),
    [queryClient],
  );
  const probe = useSyncExternalStore(subscribeToProbe, () =>
    queryClient.getQueryData<ProbeResult>(probeQueryKey),
  );

  const updateDiagnostics = useCallback(async () => {
    const details: Diagnostics = await browser.runtime.sendMessage({
      type: 'dev/auth-diagnostics',
    });
    setDiagnostics(details);
  }, []);

  useEffect(() => {
    const update = () => void updateDiagnostics().catch(() => undefined);
    const unsubscribe = subscribeToAuthView(update);
    update();
    return unsubscribe;
  }, [updateDiagnostics]);

  async function handleAction(action: () => Promise<unknown>) {
    setMessage('');
    try {
      await action();
      await updateDiagnostics();
    } catch {
      setMessage('요청 실패');
    }
  }

  async function handleProbe() {
    const result = await queryClient.fetchQuery({
      queryKey: probeQueryKey,
      queryFn: () =>
        browser.runtime.sendMessage({ type: 'dev/auth-probe' }) as Promise<ProbeResult>,
    });
    if (!result.ok) setMessage(result.error);
  }

  return (
    <main className="mx-auto grid max-w-[640px] gap-4 p-4">
      <h1 className="text-lg font-semibold">인증 확인</h1>
      <p role="status">
        {labels[status]}
        {checkFailed ? ' · 확인 실패' : ''}
      </p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3">
        <dt>확인 기한</dt>
        <dd>{diagnostics?.checkDueAt ? new Date(diagnostics.checkDueAt).toISOString() : '—'}</dd>
        <dt>마지막 갱신</dt>
        <dd>{refreshLabels[diagnostics?.lastRefresh ?? ''] ?? '—'}</dd>
      </dl>
      <div className="flex flex-wrap gap-2">
        <Button
          onClick={() =>
            void handleAction(() => browser.runtime.sendMessage({ type: 'dev/auth-refresh' }))
          }
        >
          지금 갱신
        </Button>
        <Button onClick={() => void handleAction(recheck)}>다시 확인</Button>
        <Button
          onClick={() =>
            void handleAction(() => browser.runtime.sendMessage({ type: 'dev/auth-sign-out' }))
          }
        >
          로그아웃
        </Button>
        <Button onClick={() => void handleAction(handleProbe)}>시험 API 요청</Button>
      </div>
      {probe?.ok && <p>시험 API 성공</p>}
      {message && <p role="alert">{message}</p>}
      <h2 className="font-semibold">사건 기록</h2>
      <ol>
        {diagnostics?.events.map((event, index) => (
          <li key={index}>{event}</li>
        ))}
      </ol>
      <UrlIndexCheck />
    </main>
  );
}

createRoot(document.getElementById('root')!).render(
  <ThemeProvider>
    <QueryProvider>
      <AuthCheck />
    </QueryProvider>
  </ThemeProvider>,
);
