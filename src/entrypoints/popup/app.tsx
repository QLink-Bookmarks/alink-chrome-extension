import { useEffect, useState } from 'react';
import { browser } from 'wxt/browser';
import { useAuthState } from '@/features/auth/client/use-auth-state';
import { AuthPanel } from '@/features/bubble/auth-panel';
import { mateAccent } from '@/features/bubble/mate-accent';
import { matePing, type MatePingResponse } from '@/features/bubble/mate-ping';
import { loadMateAssets, readMateSettings, type MateAssets } from '@/features/mate/assets';
import { QueryProvider } from '@/providers/query-provider';
import { ThemeProvider } from '@/providers/theme-provider';

const characterKey = 'settings.mate.character';
const notices = {
  unavailable: '이 페이지에는 메이트를 띄울 수 없어요',
  hidden: '메이트가 숨겨져 있어요',
};
type Notice = keyof typeof notices;

async function checkMate(): Promise<Notice | undefined> {
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  if (tab?.id === undefined) return;
  let timer: number | undefined;
  try {
    const timeout = new Promise<undefined>((resolve) => {
      timer = window.setTimeout(resolve, 1000);
    });
    const answer = await Promise.race<MatePingResponse | undefined>([
      browser.tabs.sendMessage(tab.id, { type: matePing }),
      timeout,
    ]);
    if (tab.status !== 'loading' && answer?.mounted === false && answer.reason === 'hidden') {
      return 'hidden';
    }
  } catch {
    if (tab.status === 'complete') return 'unavailable';
  } finally {
    window.clearTimeout(timer);
  }
}

function Portrait({ assets }: { assets: MateAssets | undefined }) {
  const frame = assets?.manifest.frames.find(
    ({ index }) => index === assets.manifest.animations.standing?.frames[0],
  );
  return (
    <div
      aria-hidden="true"
      className="popup-portrait"
      style={
        assets && frame
          ? {
              backgroundImage: `url("${assets.atlas}")`,
              backgroundPosition: `${-frame.x}px ${-frame.y}px`,
            }
          : undefined
      }
    />
  );
}

function Popup() {
  const { status, checkFailed, recheck } = useAuthState();
  const [notice, setNotice] = useState<Notice>();
  const [character, setCharacter] = useState(
    () => readMateSettings(undefined, undefined, undefined).character,
  );
  const [assets, setAssets] = useState<MateAssets>();

  useEffect(() => {
    let active = true;
    let receivedChange = false;
    const handleChange: Parameters<typeof browser.storage.sync.onChanged.addListener>[0] = (
      changes,
    ) => {
      if (!changes[characterKey]) return;
      receivedChange = true;
      setCharacter(
        readMateSettings(changes[characterKey].newValue, undefined, undefined).character,
      );
    };
    browser.storage.sync.onChanged.addListener(handleChange);
    void browser.storage.sync
      .get(characterKey)
      .then((value) => {
        if (active && !receivedChange) {
          setCharacter(readMateSettings(value[characterKey], undefined, undefined).character);
        }
      })
      .catch(() => undefined);
    void checkMate()
      .then((next) => {
        if (active) setNotice(next);
      })
      .catch(() => undefined);
    void recheck().catch(() => undefined);
    return () => {
      active = false;
      browser.storage.sync.onChanged.removeListener(handleChange);
    };
  }, [recheck]);

  useEffect(() => {
    let active = true;
    void loadMateAssets(character, 32)
      .then((next) => {
        if (active) setAssets(next);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [character]);

  return (
    <ThemeProvider accent={mateAccent(character)}>
      <main className="toolbar-popup">
        {notice && <div className="popup-notice">{notices[notice]}</div>}
        <AuthPanel
          status={status}
          checkFailed={checkFailed}
          portrait={<Portrait assets={assets?.manifest.id === character ? assets : undefined} />}
          surface="popup"
        />
      </main>
    </ThemeProvider>
  );
}

export function App() {
  return (
    <QueryProvider>
      <Popup />
    </QueryProvider>
  );
}
