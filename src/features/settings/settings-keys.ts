export const settingsKeys = {
  enabled: 'settings.mate.enabled',
  character: 'settings.mate.character',
  size: 'settings.mate.size',
  visible: 'settings.mate.visible',
  display: 'settings.mate.display',
  hiddenSites: 'settings.mate.hiddenSites',
  generateAction: 'settings.save.generateTodo',
  theme: 'settings.appearance.theme',
  accent: 'settings.appearance.accent',
  folderStyle: 'settings.preview.folderStyle',
} as const;

export function readMateEnabled(values: Record<string, unknown>) {
  return values[settingsKeys.enabled] !== false;
}

export function siteHost(url: string): string | undefined {
  try {
    const { protocol, hostname } = new URL(url);
    if (protocol !== 'http:' && protocol !== 'https:') return;
    const host = hostname.toLowerCase().replace(/^www\./, '');
    return host && host.length <= 253 ? host : undefined;
  } catch {
    return undefined;
  }
}

export function readDisplaySettings(values: Record<string, unknown>) {
  const display = values[settingsKeys.display] === 'summoned' ? 'summoned' : 'always';
  const hiddenSites = values[settingsKeys.hiddenSites];
  return {
    display,
    hiddenSites: Array.isArray(hiddenSites)
      ? hiddenSites.filter((host): host is string => {
          if (typeof host !== 'string' || !host || host.length > 253) return false;
          try {
            return new URL(`https://${host}`).hostname === host;
          } catch {
            return false;
          }
        })
      : [],
  };
}

export function readSaveDefaults(values: Record<string, unknown>) {
  return { generateAction: values[settingsKeys.generateAction] === true };
}

export function readThemeSetting(values: Record<string, unknown>) {
  const theme = values[settingsKeys.theme];
  return theme === 'light' || theme === 'dark' ? theme : 'system';
}

export function readAccentSetting(values: Record<string, unknown>) {
  const accent = values[settingsKeys.accent];
  return accent === 'pink' || accent === 'blue' ? accent : 'gray';
}
