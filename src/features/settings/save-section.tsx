import { Switch } from '@/components/ui/switch';
import { AiDefaultRow, type AiDefaultRowProps } from './ai-default-row';
import { readSaveDefaults, settingsKeys } from './settings-keys';
import { SettingsSection } from './settings-section';
import { useSyncSetting } from './use-sync-setting';

function readGenerateAction(values: Record<string, unknown>) {
  return readSaveDefaults(values).generateAction;
}

export function SaveSection(aiDefault: AiDefaultRowProps) {
  const [generateAction, setGenerateAction] = useSyncSetting(
    settingsKeys.generateAction,
    readGenerateAction,
  );

  return (
    <SettingsSection title="저장" loadingRows={generateAction === undefined ? 1 : 0}>
      <div className="settings-row">
        <div className="settings-row-copy">
          <label className="settings-label" htmlFor="settings-generate-action">
            액션 자동 추가
          </label>
          <p id="settings-generate-action-description">
            AI 정리 옵션의 ‘액션 자동 추가’를 켠 채로 시작해요
          </p>
        </div>
        <Switch
          id="settings-generate-action"
          aria-describedby="settings-generate-action-description"
          checked={generateAction === true}
          onCheckedChange={setGenerateAction}
        />
      </div>
      <AiDefaultRow {...aiDefault} />
    </SettingsSection>
  );
}
