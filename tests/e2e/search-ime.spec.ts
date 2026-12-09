import { dialog, expect, mate, mockOrigin, openPage, test } from './support/bubble-fixture';

test.use({ trace: 'off' });

test('shows Hangul search results during composition and ignores composing Enter', async ({
  context,
  extensionId,
  mockApi,
  page,
}) => {
  mockApi.searchPages.set('한글', [
    {
      contents: [
        {
          id: 1,
          title: '한글 문서',
          url: `${mockOrigin}/fixture/links/destination`,
          folderName: null,
          folderEmoji: null,
        },
      ],
      hasNext: false,
      nextCursor: null,
    },
  ]);
  const auth = await context.newPage();
  await auth.goto(`${mockOrigin}/fixture/login`);
  await auth.goto(`chrome-extension://${extensionId}/dev-auth.html`);
  await auth.getByRole('button', { name: '지금 갱신' }).click();
  await expect(auth.getByRole('status')).toHaveText('로그인됨');
  await auth.close();

  await openPage(page);
  await mate(page).click();
  await dialog(page).getByRole('button', { name: '링크 검색' }).click();
  const input = dialog(page).getByRole('combobox', { name: '링크 검색' });
  await expect(input).toBeFocused();

  const ime = await context.newCDPSession(page);
  await ime.send('Input.imeSetComposition', { text: '한글', selectionStart: 2, selectionEnd: 2 });
  const option = dialog(page).getByRole('option', { name: '한글 문서' });
  await expect(input).toHaveValue('한글');
  await expect(option).toBeVisible();
  expect(mockApi.searchRequests.map(({ query }) => query.query)).toEqual(['한글']);

  await option.dispatchEvent('pointermove', { bubbles: true, composed: true });
  await expect(option).toHaveAttribute('aria-selected', 'true');
  const initialPages = context.pages();
  await input.dispatchEvent('keydown', {
    key: 'Enter',
    isComposing: true,
    bubbles: true,
    composed: true,
  });
  await ime.send('Input.insertText', { text: '한글' });
  await expect(option).toBeVisible();
  expect(context.pages()).toEqual(initialPages);
  expect(mockApi.requests.some(({ path }) => path === '/api/links/1')).toBe(false);
  await ime.detach();
});
