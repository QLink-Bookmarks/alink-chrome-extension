import { Switch } from '@/components/ui/switch';
import { AiDefaultRow, type AiDefaultRowProps } from './ai-default-row';
import { readSaveDefaults, settingsKeys } from './settings-keys';
import { SettingsSection } from './settings-section';
import { useSyncSetting } from './use-sync-setting';

function readGenerateTodo(values: Record<string, unknown>) {
  return readSaveDefaults(values).generateTodo;
}

export function SaveSection(aiDefault: AiDefaultRowProps) {
  const [generateTodo, setGenerateTodo] = useSyncSetting(
    settingsKeys.generateTodo,
    readGenerateTodo,
  );

  return (
    <SettingsSection title="저장" loadingRows={generateTodo === undefined ? 1 : 0}>
      <div className="settings-row">
        <div className="settings-row-copy">
          <label className="settings-label" htmlFor="settings-generate-todo">
            액션 자동 추가
          </label>
          <p id="settings-generate-todo-description">
            AI 정리 옵션의 ‘액션 자동 추가’를 켠 채로 시작해요
          </p>
        </div>
        <Switch
          id="settings-generate-todo"
          aria-describedby="settings-generate-todo-description"
          checked={generateTodo === true}
          onCheckedChange={setGenerateTodo}
        />
      </div>
      <AiDefaultRow {...aiDefault} />
    </SettingsSection>
  );
}
