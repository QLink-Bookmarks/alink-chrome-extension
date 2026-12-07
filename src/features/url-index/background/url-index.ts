import { browser } from 'wxt/browser';
import {
  getAuthState,
  onAuthChange,
  whenAuthSettled,
} from '@/features/auth/background/auth-session';
import { broadcast } from '@/features/auth/background/broadcast';
import { registerMessageHandler } from '@/features/auth/background/router';
import { registerUserDataCleaner } from '@/features/auth/background/user-data-cleaners';
import type { ManageLinksResult } from '@/features/manage/messages';
import { urlIndexChanged, urlIndexLookup, type UrlIndexResult } from '../messages';
import { buildIndex, getIndexVersion, updateLink } from './index-api';
import { indexKey, listLinks, lookupKey, type UrlIndex } from './index-data';

const indexKeyName = 'urlIndex';
const buildKeyName = 'urlIndexBuild';
const checkKeyName = 'urlIndexCheck';
const indexStorageKeys = [indexKeyName, buildKeyName, checkKeyName];
const checkIntervalMs = 5 * 60_000;
const firstBuildRetryMs = 60_000;

interface BuildRecord {
  accountId: string;
  startedAt: number | null;
  pages: number;
  lastAttemptAt: number;
  failed: boolean;
}

interface CheckRecord {
  accountId: string;
  checkedAt: number;
}

interface AccountIndex {
  id: string;
  controller: AbortController;
  loaded: Promise<void>;
  queue: Promise<void>;
  syncing?: Promise<void>;
  index?: UrlIndex;
  record?: BuildRecord;
  check?: CheckRecord;
}

let active: AccountIndex | undefined;
let generation = 0;
let storageQueue = Promise.resolve();

function queueStorage(write: () => Promise<void>): Promise<void> {
  const pending = storageQueue.then(write);
  storageQueue = pending.catch(() => undefined);
  return pending;
}

function writeIndexData(account: AccountIndex, values: Record<string, unknown>): Promise<void> {
  return queueStorage(() => {
    account.controller.signal.throwIfAborted();
    return browser.storage.local.set(values);
  });
}

async function loadAccount(account: AccountIndex): Promise<void> {
  const stored = await browser.storage.local.get(indexStorageKeys);
  account.controller.signal.throwIfAborted();
  const index = stored[indexKeyName] as UrlIndex | undefined;
  const record = stored[buildKeyName] as BuildRecord | undefined;
  const check = stored[checkKeyName] as CheckRecord | undefined;
  if (index?.version === 1 && index.accountId === account.id) {
    account.index = { ...index, serverVersion: index.serverVersion ?? null };
  }
  if (record?.accountId === account.id) account.record = record;
  if (check?.accountId === account.id) account.check = check;

  const obsoleteKeys: string[] = [];
  if (index && !account.index) obsoleteKeys.push(indexKeyName);
  if (record && !account.record) obsoleteKeys.push(buildKeyName);
  if (check && !account.check) obsoleteKeys.push(checkKeyName);
  if (obsoleteKeys.length) {
    await queueStorage(() => {
      account.controller.signal.throwIfAborted();
      return browser.storage.local.remove(obsoleteKeys);
    });
    if (!account.controller.signal.aborted) void broadcast({ type: urlIndexChanged });
  }
}

async function getAccount(readAuthState = getAuthState): Promise<AccountIndex | undefined> {
  const startedGeneration = generation;
  const auth = await readAuthState();
  if (auth.status !== 'signed-in' || startedGeneration !== generation) return;
  if (!active) {
    const account: AccountIndex = {
      id: auth.userId,
      controller: new AbortController(),
      loaded: Promise.resolve(),
      queue: Promise.resolve(),
    };
    active = account;
    account.loaded = loadAccount(account);
  }
  const account = active;
  if (account.id !== auth.userId) return;
  try {
    await account.loaded;
  } catch {
    if (active === account) active = undefined;
    return;
  }
  if (active === account) return account;
}

async function clearIndex(): Promise<void> {
  generation += 1;
  active?.controller.abort();
  active = undefined;
  try {
    await queueStorage(() => browser.storage.local.remove(indexStorageKeys));
  } finally {
    void broadcast({ type: urlIndexChanged });
  }
}

async function checkVersion(account: AccountIndex): Promise<string | null> {
  const check: CheckRecord = { accountId: account.id, checkedAt: Date.now() };
  account.check = check;
  try {
    await writeIndexData(account, { [checkKeyName]: check });
  } catch {
    return null;
  }
  return getIndexVersion(account.controller.signal);
}

async function rebuild(account: AccountIndex, checkedVersion?: string): Promise<void> {
  const { signal } = account.controller;
  if (signal.aborted) return;
  const startedAt = Date.now();
  const record: BuildRecord = {
    accountId: account.id,
    startedAt,
    pages: 0,
    lastAttemptAt: startedAt,
    failed: false,
  };
  account.record = record;
  try {
    await writeIndexData(account, { [buildKeyName]: record });
    const versionBefore = checkedVersion ?? (await checkVersion(account));
    signal.throwIfAborted();
    const index = await buildIndex(account.id, signal, async () => {
      record.pages += 1;
      await writeIndexData(account, { [buildKeyName]: record });
    });
    if (versionBefore !== null && (await getIndexVersion(signal)) === versionBefore) {
      index.serverVersion = versionBefore;
    }
    const completed = { ...record, startedAt: null };
    await writeIndexData(account, { [indexKeyName]: index, [buildKeyName]: completed });
    signal.throwIfAborted();
    account.index = index;
    account.record = completed;
    void broadcast({ type: urlIndexChanged });
  } catch {
    if (signal.aborted) return;
    account.record = { ...record, startedAt: null, lastAttemptAt: Date.now(), failed: true };
    await writeIndexData(account, { [buildKeyName]: account.record }).catch(() => undefined);
  }
}

function syncIfDue(account: AccountIndex): void {
  if (account.syncing || account.controller.signal.aborted) return;
  const { index, record, check } = account;
  const now = Date.now();
  const interrupted = record?.startedAt != null;
  const needsBuild = !index || interrupted;
  if (needsBuild) {
    if (!interrupted && record?.failed && now < record.lastAttemptAt + firstBuildRetryMs) return;
  } else if (check && check.checkedAt <= now && now - check.checkedAt < checkIntervalMs) {
    return;
  }

  account.syncing = account.queue
    .then(async () => {
      const { signal } = account.controller;
      if (signal.aborted) return;
      if (needsBuild) return rebuild(account);
      const version = await checkVersion(account);
      if (!signal.aborted && version !== null && version !== account.index?.serverVersion) {
        await rebuild(account, version);
      }
    })
    .finally(() => {
      account.syncing = undefined;
    });
  account.queue = account.syncing;
}

async function checkForRefresh(): Promise<void> {
  const account = await getAccount();
  if (account) syncIfDue(account);
}

async function lookup(url: string): Promise<UrlIndexResult> {
  const account = await getAccount();
  if (!account || account.controller.signal.aborted) return { status: 'unknown' };
  syncIfDue(account);
  return lookupKey(account.index, indexKey(url));
}

export async function listSavedLinks(url: string): Promise<ManageLinksResult> {
  const account = await getAccount(whenAuthSettled);
  if (!account?.index || account.controller.signal.aborted) return { status: 'unknown' };
  return { status: 'ready', links: listLinks(account.index, indexKey(url)) };
}

export async function refreshLink(linkId: number): Promise<void> {
  const account = await getAccount();
  if (!account) return;
  if (!account.index) syncIfDue(account);
  const { signal } = account.controller;
  const pending = account.queue.then(async () => {
    if (signal.aborted || !account.index) return;
    const index = await updateLink(account.index, linkId, signal);
    await writeIndexData(account, { [indexKeyName]: index });
    signal.throwIfAborted();
    account.index = index;
    void broadcast({ type: urlIndexChanged });
  });
  account.queue = pending.catch(() => undefined);
  await account.queue;
}

export function registerUrlIndex(): void {
  registerUserDataCleaner(indexKeyName, clearIndex);
  registerMessageHandler(urlIndexLookup, ({ url }) => {
    if (typeof url === 'string') return lookup(url);
    return Promise.resolve({ status: 'not-saved' } satisfies UrlIndexResult);
  });
  onAuthChange((next) => {
    if (next.status === 'signed-in') void checkForRefresh();
  });
  browser.runtime.onStartup.addListener(() => void checkForRefresh());
}
