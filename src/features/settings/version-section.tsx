import { browser } from 'wxt/browser';
import { SettingsSection } from './settings-section';

export function VersionSection() {
  const { version } = browser.runtime.getManifest();

  return (
    <SettingsSection>
      <div className="settings-row">
        <span className="settings-label">익스텐션 버전</span>
        <span className="settings-version">{version}</span>
      </div>
    </SettingsSection>
  );
}
