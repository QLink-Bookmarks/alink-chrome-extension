import { Settings, Smile } from 'lucide-react';
import { useSyncExternalStore } from 'react';
import { requestAuthSnapshot } from '@/features/auth/client/auth-client';
import { useAuthState } from '@/features/auth/client/use-auth-state';
import { AccountSection } from './account-section';
import { useAiDefaultQuery, useUpdateAiDefaultMutation } from './ai-default-row';
import { MateSection } from './mate-section';
import { SaveSection } from './save-section';
import { ShortcutsSection } from './shortcuts-section';
import { ThemeSection } from './theme-section';

const sections = [
  { id: 'mate', title: '메이트', icon: Smile },
  { id: 'general', title: '일반', icon: Settings },
] as const;

function sectionHash() {
  const { hash } = window.location;
  return hash === '#account' ? '#general' : hash;
}

function subscribeToHash(listener: () => void) {
  function handleHashChange() {
    const hash = sectionHash();
    if (hash !== window.location.hash) window.history.replaceState(window.history.state, '', hash);
    listener();
  }

  window.addEventListener('hashchange', handleHashChange);
  handleHashChange();
  return () => window.removeEventListener('hashchange', handleHashChange);
}

function currentSection() {
  const hash = sectionHash();
  return sections.find(({ id }) => hash === `#${id}`) ?? sections[0];
}

export function SettingsPage() {
  const section = useSyncExternalStore(subscribeToHash, currentSection);
  const { status } = useAuthState(requestAuthSnapshot);
  const aiDefault = useAiDefaultQuery(status);
  const updateAiDefault = useUpdateAiDefaultMutation();

  return (
    <div className="settings-page">
      <aside className="settings-sidebar">
        <div className="settings-brand">
          <span className="settings-brand-mark" aria-hidden="true">
            A
          </span>
          <div className="settings-brand-name">
            <strong>ALink</strong>
            <small>메이트 설정</small>
          </div>
        </div>
        <nav aria-label="메이트 설정">
          {sections.map(({ id, title, icon: Icon }) => (
            <a key={id} href={`#${id}`} aria-current={section.id === id ? 'page' : undefined}>
              <span className="settings-sidebar-icon" data-section={id}>
                <Icon size={12} strokeWidth={2.4} aria-hidden="true" />
              </span>
              {title}
            </a>
          ))}
        </nav>
      </aside>
      <main className="settings-pane">
        <header>
          <h1>{section.title}</h1>
          {section.id === 'mate' && <p>일상 브라우저 메이트</p>}
        </header>
        {section.id === 'mate' && <MateSection />}
        {section.id === 'general' && (
          <>
            <ThemeSection />
            <SaveSection
              result={aiDefault}
              pending={updateAiDefault.isPending ? updateAiDefault.variables : undefined}
              onChange={updateAiDefault.mutate}
            />
            <ShortcutsSection />
            <AccountSection status={status} />
          </>
        )}
      </main>
    </div>
  );
}
