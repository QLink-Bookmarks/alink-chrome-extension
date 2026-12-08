import { ExternalLink } from 'lucide-react';
import { useEffect, useState } from 'react';
import { browser, type Browser } from 'wxt/browser';
import { Button } from '@/components/ui/button';
import { SettingsSection } from './settings-section';

const commandNames = ['save-page', 'save-link-under-cursor', 'search-links'];
const readableKeys: Record<string, string> = {
  '⌃': 'Control',
  '⌥': 'Alt',
  '⇧': 'Shift',
  '⌘': 'Command',
  '←': 'ArrowLeft',
  '→': 'ArrowRight',
  '↑': 'ArrowUp',
  '↓': 'ArrowDown',
  '⇞': 'PageUp',
  '⇟': 'PageDown',
  '↖': 'Home',
  '↘': 'End',
};

export function ShortcutsSection() {
  const [commands, setCommands] = useState<Browser.commands.Command[]>();

  useEffect(() => {
    let revision = 0;
    function readCommands() {
      const current = ++revision;
      void browser.commands
        .getAll()
        .then((result) => {
          if (current === revision) setCommands(result);
        })
        .catch(() => undefined);
    }

    function handleVisibilityChange() {
      if (document.visibilityState === 'visible') readCommands();
    }

    readCommands();
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      revision += 1;
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  function handleOpenShortcuts() {
    void browser.tabs.create({ url: 'chrome://extensions/shortcuts' }).catch(() => undefined);
  }

  return (
    <SettingsSection title="단축키" loadingRows={commands ? 0 : 4}>
      {commandNames.map((name) => {
        const command = commands?.find((command) => command.name === name);
        if (!command) return null;
        const keys = command.shortcut?.match(/[⌃⌥⇧⌘]|[^+⌃⌥⇧⌘]+/g);
        return (
          <div className="settings-row" key={name}>
            <span className="settings-label">{command.description}</span>
            {keys ? (
              <span
                className="settings-keycaps"
                role="img"
                aria-label={keys.map((key) => readableKeys[key] ?? key).join('+')}
              >
                {keys.map((key) => (
                  <kbd key={key}>{key}</kbd>
                ))}
              </span>
            ) : (
              <span className="settings-no-shortcut">없음</span>
            )}
          </div>
        );
      })}
      <div className="settings-row">
        <Button variant="outline" className="settings-button" onClick={handleOpenShortcuts}>
          <ExternalLink aria-hidden="true" />
          단축키 바꾸기
        </Button>
      </div>
    </SettingsSection>
  );
}
