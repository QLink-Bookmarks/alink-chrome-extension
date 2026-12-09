import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { SegmentedControl } from '@/components/ui/segmented-control';
import type { MateSize } from '@/lib/mates/manifest';
import { removeHiddenSite } from './hidden-sites';
import { readDisplaySettings, settingsKeys } from './settings-keys';
import { SettingsSection } from './settings-section';
import { useSyncSetting } from './use-sync-setting';

const sizes = [
  { value: '32', label: '작게' },
  { value: '64', label: '크게' },
] as const;

const displays = [
  { value: 'always', label: '항상' },
  { value: 'summoned', label: '부를 때만' },
] as const;

function readDisplay(values: Record<string, unknown>) {
  return readDisplaySettings(values).display;
}

function readHiddenSites(values: Record<string, unknown>) {
  return readDisplaySettings(values).hiddenSites;
}

interface DisplaySectionProps {
  character: string | undefined;
  size: MateSize | undefined;
  onSizeChange: (size: MateSize) => void;
}

export function DisplaySection({ character, size, onSizeChange }: DisplaySectionProps) {
  const [display, setDisplay] = useSyncSetting(settingsKeys.display, readDisplay);
  const [hiddenSites] = useSyncSetting(settingsKeys.hiddenSites, readHiddenSites);
  const loading = character === undefined || size === undefined || !display || !hiddenSites;

  return (
    <SettingsSection loadingRows={loading ? 3 : 0}>
      {character !== 'circle' && (
        <div className="settings-row">
          <span className="settings-label">메이트 크기</span>
          <SegmentedControl
            aria-label="메이트 크기"
            value={size === 64 ? '64' : '32'}
            options={sizes}
            onValueChange={(value) => onSizeChange(value === '64' ? 64 : 32)}
          />
        </div>
      )}
      <div className="settings-row">
        <div className="settings-row-copy">
          <span className="settings-label">표시 방식</span>
          {display === 'summoned' && (
            <p id="settings-summoned-description">단축키, 툴바, 우클릭으로 부르면 나타나요</p>
          )}
        </div>
        <SegmentedControl
          aria-label="표시 방식"
          aria-describedby={display === 'summoned' ? 'settings-summoned-description' : undefined}
          value={display ?? 'always'}
          options={displays}
          onValueChange={setDisplay}
        />
      </div>
      <section className="settings-hidden-sites" aria-labelledby="settings-hidden-sites-title">
        <h3 id="settings-hidden-sites-title" className="settings-label">
          숨긴 사이트
        </h3>
        {hiddenSites?.length ? (
          <ul className="settings-site-list" role="list">
            {hiddenSites.map((host) => (
              <li key={host}>
                <span>{host}</span>
                <Button
                  variant="ghost"
                  size="icon"
                  className="settings-site-remove"
                  aria-label={`${host} 다시 보이기`}
                  onClick={() => void removeHiddenSite(host)}
                >
                  <X aria-hidden="true" />
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <p>숨긴 사이트가 없어요</p>
        )}
      </section>
    </SettingsSection>
  );
}
