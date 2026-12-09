import { Switch } from '@/components/ui/switch';
import { readMateSettings } from '@/features/mate/assets';
import { usePreviewSettings } from '@/features/preview/use-preview-settings';
import { DisplaySection } from './display-section';
import { MatePicker } from './mate-picker';
import { MateStage } from './mate-stage';
import { PreviewSection } from './preview-section';
import { readMateEnabled, settingsKeys } from './settings-keys';
import { SettingsSection } from './settings-section';
import { useSyncSetting } from './use-sync-setting';
import './mate-section.css';

function readCharacter(values: Record<string, unknown>) {
  return readMateSettings(values[settingsKeys.character], undefined, undefined).character;
}

function readSize(values: Record<string, unknown>) {
  return readMateSettings(undefined, values[settingsKeys.size], undefined).size;
}

export function MateSection() {
  const [enabled, setEnabled] = useSyncSetting(settingsKeys.enabled, readMateEnabled);
  const [character, setCharacter] = useSyncSetting(settingsKeys.character, readCharacter);
  const [size, setSize] = useSyncSetting(settingsKeys.size, readSize);
  const preview = usePreviewSettings();

  return (
    <>
      <SettingsSection loadingRows={enabled === undefined ? 1 : 0}>
        <div className="settings-row">
          <label className="settings-label" htmlFor="settings-mate-enabled">
            메이트
          </label>
          <Switch
            id="settings-mate-enabled"
            checked={enabled === true}
            onCheckedChange={setEnabled}
          />
        </div>
      </SettingsSection>
      {enabled && (
        <>
          <div className="settings-mate-top">
            <MateStage
              character={character}
              size={size}
              preview={preview}
              onCharacterChange={setCharacter}
            />
            <MatePicker character={character} onCharacterChange={setCharacter} />
          </div>
          <DisplaySection character={character} size={size} onSizeChange={setSize} />
        </>
      )}
      <PreviewSection preview={preview} />
    </>
  );
}
