import { beforeEach, expect, it, vi } from 'vitest';
import { addHiddenSite, removeHiddenSite } from './hidden-sites';
import { settingsKeys } from './settings-keys';

const sync = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn() }));
vi.mock('wxt/browser', () => ({ browser: { storage: { sync } } }));

const key = settingsKeys.hiddenSites;

beforeEach(() => {
  vi.resetAllMocks();
  sync.set.mockResolvedValue(undefined);
});

it('moves the site to the front and keeps it only once', async () => {
  sync.get.mockResolvedValue({ [key]: ['recent.test', 'same.test', 'same.test', 'old.test'] });
  await expect(addHiddenSite('same.test')).resolves.toBe(true);
  expect(sync.set).toHaveBeenCalledExactlyOnceWith({
    [key]: ['same.test', 'recent.test', 'old.test'],
  });
});

it('drops the oldest sites beyond the 200-site cap', async () => {
  const sites = Array.from({ length: 200 }, (_, index) => `${index}.test`);
  sync.get.mockResolvedValue({ [key]: sites });
  await expect(addHiddenSite('new.test')).resolves.toBe(true);
  expect(sync.set).toHaveBeenCalledExactlyOnceWith({ [key]: ['new.test', ...sites.slice(0, 199)] });
});

it('keeps the newest entries within the byte budget even for 200 long hosts', async () => {
  const sites = Array.from(
    { length: 200 },
    (_, index) => `${index}.${'a'.repeat(63)}.${'b'.repeat(63)}.${'c'.repeat(63)}.test`,
  );
  sync.get.mockResolvedValue({ [key]: sites });
  sync.set.mockImplementation((value) => {
    if (new TextEncoder().encode(key + JSON.stringify(value[key])).length > 8_192)
      return Promise.reject(new Error('QUOTA_BYTES_PER_ITEM'));
    return Promise.resolve();
  });

  await expect(addHiddenSite('new.test')).resolves.toBe(true);
  const saved: string[] = sync.set.mock.lastCall?.[0][key];
  expect(saved).toEqual(['new.test', ...sites.slice(0, saved.length - 1)]);
  expect(saved.length).toBeLessThan(200);
  expect(key.length + JSON.stringify(saved).length).toBeLessThanOrEqual(8_000);
  expect(key.length + JSON.stringify([...saved, sites[saved.length - 1]]).length).toBeGreaterThan(
    8_000,
  );
});

it('reports a failed write and can retry removing only the requested site', async () => {
  sync.get.mockResolvedValue({ [key]: ['keep.test', 'show.test'] });
  sync.set.mockRejectedValueOnce(new Error('Write failed'));
  await expect(removeHiddenSite('show.test')).resolves.toBe(false);
  await expect(removeHiddenSite('show.test')).resolves.toBe(true);
  expect(sync.set).toHaveBeenLastCalledWith({ [key]: ['keep.test'] });
});
