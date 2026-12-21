import { expect, it } from 'vitest';
import {
  readAccentSetting,
  readDisplaySettings,
  readMateEnabled,
  readSaveDefaults,
  readThemeSetting,
  settingsKeys,
  siteHost,
} from './settings-keys';

it('enables the mate unless the stored setting is false', () => {
  expect(readMateEnabled({})).toBe(true);
  expect(readMateEnabled({ [settingsKeys.enabled]: 'false' })).toBe(true);
  expect(readMateEnabled({ [settingsKeys.enabled]: true })).toBe(true);
  expect(readMateEnabled({ [settingsKeys.enabled]: false })).toBe(false);
});

it('uses gray when no accent has been saved, even when a mate color is saved', () => {
  expect(readAccentSetting({})).toBe('gray');
  expect(readAccentSetting({ [settingsKeys.character]: 'linky-pink' })).toBe('gray');
});

it.each([
  ['gray', 'gray'],
  ['pink', 'pink'],
  ['blue', 'blue'],
  ['sepia', 'gray'],
])('reads the saved accent %s as %s', (stored, accent) => {
  expect(readAccentSetting({ [settingsKeys.accent]: stored })).toBe(accent);
});

it.each([
  ['https://www.YouTube.com:8080/watch?v=1', 'youtube.com'],
  ['https://youtube.com/', 'youtube.com'],
  ['https://m.youtube.com/', 'm.youtube.com'],
  ['https://www.www.youtube.com/', 'www.youtube.com'],
  ['https://[::1]:8080/', '[::1]'],
  ['file:///path', undefined],
  ['chrome://version/', undefined],
  ['invalid', undefined],
  [`https://${'a'.repeat(254)}/`, undefined],
])('reads the site host from %s', (url, host) => {
  expect(siteHost(url)).toBe(host);
});

it('defaults invalid settings and keeps only valid hosts in a list', () => {
  const values = {
    [settingsKeys.display]: 'other',
    [settingsKeys.hiddenSites]: 'example.test',
    [settingsKeys.theme]: 'sepia',
    [settingsKeys.generateAction]: 'true',
  };
  expect(readDisplaySettings(values)).toEqual({ display: 'always', hiddenSites: [] });
  expect(readThemeSetting(values)).toBe('system');
  expect(readSaveDefaults(values)).toEqual({ generateAction: false });
  expect(
    readDisplaySettings({
      [settingsKeys.display]: 'summoned',
      [settingsKeys.hiddenSites]: [
        'example.test',
        'www.example.test',
        'https://example.test',
        null,
        'a.test/path',
      ],
    }),
  ).toEqual({ display: 'summoned', hiddenSites: ['example.test', 'www.example.test'] });
});
