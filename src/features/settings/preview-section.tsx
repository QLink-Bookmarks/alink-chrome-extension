import { SegmentedControl } from '@/components/ui/segmented-control';
import { Switch } from '@/components/ui/switch';
import {
  previewKeys,
  readExplicitFolderStyle,
  readPreviewSettings,
  type PreviewSettings,
} from '@/features/preview/preview-settings';
import { SettingsSection } from './settings-section';
import { useSyncSetting } from './use-sync-setting';

const folders = [
  { value: 'always', label: '항상' },
  { value: 'hover', label: '마우스를 올렸을 때만' },
  { value: 'off', label: '끄기' },
] as const;
const actionsStyles = [
  { value: 'summary', label: '요약 상태 표시' },
  { value: 'titles', label: '제목 표시' },
  { value: 'full', label: '전체 표시' },
] as const;
const memoStyles = [
  { value: 'preview', label: '미리보기' },
  { value: 'full', label: '전체 보기' },
] as const;

function readVisible(values: Record<string, unknown>) {
  return readPreviewSettings(values).visible;
}
function readTitle(values: Record<string, unknown>) {
  return readPreviewSettings(values).title;
}
function readActions(values: Record<string, unknown>) {
  return readPreviewSettings(values).actions;
}
function readMemo(values: Record<string, unknown>) {
  return readPreviewSettings(values).memo;
}
function readActionsStyle(values: Record<string, unknown>) {
  return readPreviewSettings(values).actionsStyle;
}
function readMemoStyle(values: Record<string, unknown>) {
  return readPreviewSettings(values).memoStyle;
}

export function PreviewSection({ preview }: { preview: PreviewSettings | undefined }) {
  const [visible, setVisible] = useSyncSetting(previewKeys.visible, readVisible);
  const [title, setTitle] = useSyncSetting(previewKeys.title, readTitle);
  const [folder, setFolder] = useSyncSetting(previewKeys.folderStyle, readExplicitFolderStyle);
  const [actions, setActions] = useSyncSetting(previewKeys.actions, readActions);
  const [actionsStyle, setActionsStyle] = useSyncSetting(
    previewKeys.actionsStyle,
    readActionsStyle,
  );
  const [memo, setMemo] = useSyncSetting(previewKeys.memo, readMemo);
  const [memoStyle, setMemoStyle] = useSyncSetting(previewKeys.memoStyle, readMemoStyle);
  const loading =
    !preview ||
    [visible, title, folder, actions, actionsStyle, memo, memoStyle].includes(undefined);

  return (
    <SettingsSection title="저장됨 표시" loadingRows={loading ? 1 : 0}>
      <div className="settings-row">
        <div className="settings-row-copy">
          <label className="settings-label" htmlFor="settings-preview-visible">
            저장 상태 미리보기
          </label>
          <p id="settings-preview-description">저장된 페이지에서 메이트 옆에 보여요</p>
        </div>
        <Switch
          id="settings-preview-visible"
          aria-describedby="settings-preview-description"
          checked={visible === true}
          onCheckedChange={setVisible}
        />
      </div>
      {visible && (
        <div className="settings-preview-options">
          <div className="settings-row">
            <label className="settings-label" htmlFor="settings-preview-title">
              링크 제목
            </label>
            <Switch
              id="settings-preview-title"
              checked={title === true}
              onCheckedChange={setTitle}
            />
          </div>
          <div className="settings-row">
            <span className="settings-label">폴더</span>
            <SegmentedControl
              aria-label="폴더"
              value={folder ?? preview?.folderStyle ?? 'always'}
              options={folders}
              onValueChange={setFolder}
            />
          </div>
          <div className="settings-row">
            <label className="settings-label" htmlFor="settings-preview-actions">
              액션
            </label>
            <div className="settings-preview-row-controls">
              {actions && (
                <SegmentedControl
                  aria-label="액션 표시"
                  value={actionsStyle ?? 'summary'}
                  options={actionsStyles}
                  onValueChange={setActionsStyle}
                />
              )}
              <Switch
                id="settings-preview-actions"
                checked={actions === true}
                onCheckedChange={setActions}
              />
            </div>
          </div>
          <div className="settings-row">
            <label className="settings-label" htmlFor="settings-preview-memo">
              메모
            </label>
            <div className="settings-preview-row-controls">
              {memo && (
                <SegmentedControl
                  aria-label="메모 표시"
                  value={memoStyle ?? 'preview'}
                  options={memoStyles}
                  onValueChange={setMemoStyle}
                />
              )}
              <Switch
                id="settings-preview-memo"
                checked={memo === true}
                onCheckedChange={setMemo}
              />
            </div>
          </div>
        </div>
      )}
    </SettingsSection>
  );
}
