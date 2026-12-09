import { ColorDots } from '@/components/ui/color-dots';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { SettingsSection } from './settings-section';
import { readAccentSetting, readThemeSetting, settingsKeys } from './settings-keys';
import { useSyncSetting } from './use-sync-setting';

const themes = [
  { value: 'system', label: '시스템' },
  { value: 'light', label: '라이트' },
  { value: 'dark', label: '다크' },
] as const;

const accents = [
  { value: 'gray', label: '회색' },
  { value: 'pink', label: '핑크' },
  { value: 'blue', label: '블루' },
] as const;

export function ThemeSection() {
  const [theme, setTheme] = useSyncSetting(settingsKeys.theme, readThemeSetting);
  const [accent, setAccent] = useSyncSetting(settingsKeys.accent, readAccentSetting);

  return (
    <SettingsSection loadingRows={theme === undefined || accent === undefined ? 2 : 0}>
      <div className="settings-row">
        <span className="settings-label">테마</span>
        <SegmentedControl
          aria-label="테마"
          value={theme ?? 'system'}
          options={themes}
          onValueChange={setTheme}
        />
      </div>
      <div className="settings-row">
        <span className="settings-label">강조색</span>
        <ColorDots
          label="강조색"
          value={accent ?? 'gray'}
          options={accents}
          onValueChange={setAccent}
        />
      </div>
    </SettingsSection>
  );
}
