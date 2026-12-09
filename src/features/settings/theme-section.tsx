import { SegmentedControl } from '@/components/ui/segmented-control';
import { SettingsSection } from './settings-section';
import { readThemeSetting, settingsKeys } from './settings-keys';
import { useSyncSetting } from './use-sync-setting';

const themes = [
  { value: 'system', label: '시스템' },
  { value: 'light', label: '라이트' },
  { value: 'dark', label: '다크' },
] as const;

export function ThemeSection() {
  const [theme, setTheme] = useSyncSetting(settingsKeys.theme, readThemeSetting);

  return (
    <SettingsSection loadingRows={theme === undefined ? 1 : 0}>
      <div className="settings-row">
        <span className="settings-label">테마</span>
        <SegmentedControl
          aria-label="테마"
          value={theme ?? 'system'}
          options={themes}
          onValueChange={setTheme}
        />
      </div>
    </SettingsSection>
  );
}
