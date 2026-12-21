import type { BrowserContext, Page } from '@playwright/test';
import { dialog, expect, mate, mockOrigin, stage, test } from './support/bubble-fixture';

test.use({ trace: 'off' });

const url = `${mockOrigin}/fixture/page/manage-delete`;
const folder = { id: 4, name: '레시피', emoji: '🍳', isShared: true };
const confirmTitle = '링크를 삭제할까요?';
const successMessage = '링크를 삭제했어요';
const failureMessage = '삭제에 실패했어요. 잠시 후 다시 시도해주세요';
const liner = (page: Page) => page.locator('.saved-liner[data-surface="mate"], .saved-preview');
const head = (page: Page) => stage(page).locator('[data-mate-head]');
const button = (page: Page, name: string) =>
  dialog(page).getByRole('button', { name, exact: true });

function savedLink(id: number, inFolder = true) {
  return {
    id,
    url,
    createdAt: '2026-12-07T10:30:00.000Z',
    folderId: inFolder ? folder.id : null,
    folderName: inFolder ? folder.name : null,
    folderEmoji: inFolder ? folder.emoji : null,
    actionCounts: { open: 0 },
  };
}

async function visitSaved(context: BrowserContext, extensionId: string, page: Page) {
  const auth = await context.newPage();
  await auth.goto(`${mockOrigin}/fixture/login?account=A`);
  await auth.goto(`chrome-extension://${extensionId}/dev-auth.html`);
  await auth.getByRole('button', { name: '지금 갱신' }).click();
  await expect(auth.getByRole('status')).toHaveText('로그인됨');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(url);
  await page.bringToFront();
  await expect(liner(page)).toBeVisible();
}

async function openDelete(page: Page) {
  await button(page, '링크 삭제').click();
  await expect(dialog(page)).toHaveAccessibleName(confirmTitle);
  await expect(button(page, '삭제')).toBeEnabled();
}

test('names the selected link and returns to its menu through cancel, back or Escape', async ({
  context,
  extensionId,
  mockApi,
  page,
}) => {
  mockApi.indexDatasets.set('A', { links: [savedLink(1)], folders: [folder] });
  await visitSaved(context, extensionId, page);
  await mate(page).click();
  for (const returnToMenu of [
    () => button(page, '취소').click(),
    () => button(page, '뒤로').click(),
    () => page.keyboard.press('Escape'),
  ]) {
    await openDelete(page);
    await expect(dialog(page)).toContainText('삭제하면 이 링크 상세를 다시 되돌릴 수 없습니다.');
    await expect(dialog(page).getByText('🍳 레시피 · Link 1', { exact: true })).toHaveCount(1);
    await expect(button(page, 'ArcaLinki에서 열기')).toHaveCount(0);
    await expect(button(page, '취소')).toBeFocused();
    await returnToMenu();
    await expect(dialog(page)).toHaveAccessibleName('Link 1');
    await expect(button(page, '링크 삭제')).toBeFocused();
  }
  expect(mockApi.manageRequests.filter(({ method }) => method === 'DELETE')).toEqual([]);
});

test('sends one delete, announces success once and clears the saved pose and liner', async ({
  context,
  extensionId,
  mockApi,
  page,
}) => {
  mockApi.indexDatasets.set('A', { links: [savedLink(1)], folders: [folder] });
  await visitSaved(context, extensionId, page);
  await mate(page).click();
  await openDelete(page);
  const response = Promise.withResolvers<void>();
  mockApi.manageBehavior.beforeResponse = async (_url, method) => {
    if (method === 'DELETE') await response.promise;
  };
  const status = page.locator('.saved-liner-description[role="status"]');
  await expect(status).toHaveAttribute('aria-atomic', 'true');
  await status.evaluate((element, message) => {
    const status = element as HTMLElement;
    let count = 0;
    const observer = new MutationObserver(() => {
      if (status.textContent === message) status.dataset.announcements = String(++count);
    });
    observer.observe(status, { childList: true, characterData: true, subtree: true });
  }, successMessage);

  try {
    await button(page, '삭제').click();
    const busy = button(page, '삭제 중...');
    await expect(busy).toBeFocused();
    await expect(busy).toHaveAttribute('aria-busy', 'true');
    await expect(busy).toBeDisabled();
    await expect(busy.locator('svg')).toHaveCSS('animation-name', 'none');
    await expect(button(page, '취소')).toBeDisabled();
    await expect(stage(page)).toHaveAttribute('data-state', 'saving');
    await expect(head(page)).toHaveCSS('background-image', /saving-chain/);
    await busy.dispatchEvent('click');
    response.resolve();

    await expect(dialog(page)).toHaveCount(0);
    await expect(status).toHaveText(successMessage);
    await expect(liner(page)).toHaveCount(0);
    await page.mouse.move(150, 100);
    await expect(stage(page)).toHaveAttribute('data-state', 'standing');
    await expect(head(page)).toHaveCSS('background-image', /bookmark-plus/);
    await expect(status).toBeEmpty();
    await expect(status).toHaveAttribute('data-announcements', '1');
    expect(mockApi.manageRequests.filter(({ method }) => method === 'DELETE')).toEqual([
      expect.objectContaining({ path: '/api/links/1', body: undefined }),
    ]);
  } finally {
    response.resolve();
  }
});

test('uses the remaining saved link on the next open', async ({
  context,
  extensionId,
  mockApi,
  page,
}) => {
  mockApi.indexDatasets.set('A', {
    links: [savedLink(1, false), savedLink(2)],
    folders: [folder],
  });
  await visitSaved(context, extensionId, page);
  await mate(page).click();
  await dialog(page)
    .getByRole('button', { name: /^레시피/ })
    .click();
  await openDelete(page);
  await button(page, '삭제').click();

  await expect(dialog(page)).toHaveCount(0);
  await expect(liner(page).getByRole('button')).toHaveAccessibleName('저장됨, Link 1, 미분류');
  await expect(stage(page)).toHaveAttribute('data-state', 'archived_no_folder');
  await expect(head(page)).toHaveCSS('background-image', /check\.png/);
  await mate(page).click();
  await expect(dialog(page)).toHaveAccessibleName('Link 1');
  await expect(button(page, '링크 삭제')).toBeEnabled();
});

for (const status of [500, 403]) {
  test(`keeps the confirm screen and allows retry after a ${status} response`, async ({
    context,
    extensionId,
    mockApi,
    page,
  }) => {
    mockApi.indexDatasets.set('A', { links: [savedLink(1)], folders: [folder] });
    await visitSaved(context, extensionId, page);
    await mate(page).click();
    await openDelete(page);
    mockApi.manageBehavior.beforeResponse = async (_url, method) => {
      if (method === 'DELETE') return status;
    };
    await button(page, '삭제').click();

    const alert = dialog(page).getByRole('alert');
    await expect(alert).toHaveText(failureMessage);
    await expect(alert).toBeInViewport();
    const alertBox = (await alert.boundingBox())!;
    const deleteBox = (await button(page, '삭제').boundingBox())!;
    expect(alertBox.y + alertBox.height).toBeLessThan(deleteBox.y);
    await expect(dialog(page)).toHaveAccessibleName(confirmTitle);
    await expect(button(page, '삭제')).toBeFocused();
    await expect(button(page, '삭제')).toBeEnabled();
    await expect(button(page, '취소')).toBeEnabled();
    await expect(head(page)).toHaveCSS('background-image', /error/);
    await expect(stage(page)).toHaveAttribute('data-state', 'active');

    mockApi.manageBehavior.beforeResponse = undefined;
    await button(page, '삭제').click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(liner(page)).toHaveCount(0);
  });
}

test('closes successfully when the link was removed after opening the confirmation', async ({
  context,
  extensionId,
  mockApi,
  page,
}) => {
  mockApi.indexDatasets.set('A', { links: [savedLink(1)], folders: [folder] });
  await visitSaved(context, extensionId, page);
  await mate(page).click();
  await openDelete(page);
  mockApi.indexDatasets.get('A')!.links = [];
  mockApi.manageRequests.length = 0;
  await button(page, '삭제').click();

  await expect(dialog(page)).toHaveCount(0);
  await expect(page.locator('.saved-liner-description[role="status"]')).toHaveText(successMessage);
  await expect(liner(page)).toHaveCount(0);
  expect(mockApi.manageRequests[0]).toMatchObject({ method: 'DELETE', path: '/api/links/1' });
});
