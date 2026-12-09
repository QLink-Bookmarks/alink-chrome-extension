import { mateAccent } from '@/features/bubble/mate-accent';
import { defaultMateCharacter, readMateSettings } from '@/features/mate/assets';
import { settingsKeys } from '@/features/settings/settings-keys';
import { SettingsPage } from '@/features/settings/settings-page';
import { useSyncSetting } from '@/features/settings/use-sync-setting';
import { QueryProvider } from '@/providers/query-provider';
import { ThemeProvider } from '@/providers/theme-provider';

function readCharacter(values: Record<string, unknown>) {
  return readMateSettings(values[settingsKeys.character], undefined, undefined).character;
}

export function App() {
  const [character = defaultMateCharacter] = useSyncSetting(settingsKeys.character, readCharacter);
  return (
    <ThemeProvider accent={mateAccent(character)}>
      <QueryProvider>
        <SettingsPage />
      </QueryProvider>
    </ThemeProvider>
  );
}
