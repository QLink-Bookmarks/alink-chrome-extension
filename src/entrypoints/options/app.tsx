import { readAccentSetting, settingsKeys } from '@/features/settings/settings-keys';
import { SettingsPage } from '@/features/settings/settings-page';
import { useSyncSetting } from '@/features/settings/use-sync-setting';
import { QueryProvider } from '@/providers/query-provider';
import { ThemeProvider } from '@/providers/theme-provider';

export function App() {
  const [accent] = useSyncSetting(settingsKeys.accent, readAccentSetting);
  return (
    <ThemeProvider accent={accent}>
      <QueryProvider>
        <SettingsPage />
      </QueryProvider>
    </ThemeProvider>
  );
}
