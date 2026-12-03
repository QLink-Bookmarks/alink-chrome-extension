import type { Page } from '@playwright/test';
import { expect, test } from './extension';

const previewUrl = (id: string) => `chrome-extension://${id}/dev-preview.html`;
const themeColors = [
  ['light', 'gray', '220 9% 46%', '220 13% 84%', '217 33% 17%'],
  ['dark', 'gray', '218 16% 79%', '220 14% 18%', '220 14% 91%'],
  ['light', 'pink', '338 100% 71%', '340 100% 88%', '326 39% 17%'],
  ['dark', 'pink', '351 100% 78%', '309 25% 18%', '343 100% 95%'],
  ['light', 'blue', '218 100% 65%', '220 100% 88%', '218 49% 20%'],
  ['dark', 'blue', '220 100% 78%', '222 32% 19%', '225 100% 95%'],
] as const;

function captureErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  page.on('requestfailed', (request) => errors.push(request.url()));
  page.on('response', (response) => {
    if (!response.ok()) errors.push(response.url());
  });
  return errors;
}

async function color(page: Page, hsl: string) {
  return page.evaluate((hsl) => {
    const probe = document.createElement('span');
    probe.style.color = `hsl(${hsl})`;
    document.body.append(probe);
    const value = getComputedStyle(probe).color;
    probe.remove();
    return value;
  }, hsl);
}

test('opens the preview in the system theme and applies all six channel palettes', async ({
  page,
  extensionId,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  const errors = captureErrors(page);
  const url = previewUrl(extensionId);
  await page.goto(url);
  const html = page.locator('html');
  await expect(html).toHaveAttribute('data-theme', 'dark');
  await expect(html).toHaveAttribute('data-accent', 'gray');
  await expect(page.getByRole('region').locator('h2')).toHaveText([
    '버튼',
    '입력',
    '폴더 선택',
    '메이트',
  ]);
  await expect(page.getByRole('group', { name: '메이트 상태' }).locator('figure')).toHaveCount(13);
  const primary = page.getByRole('button', { name: 'default default 기본' });
  await expect(primary).toHaveCSS('background-color', await color(page, '218 16% 79%'));
  await page.screenshot({
    path: 'output/captures/impl/dev-preview-1280x800-dark.png',
    fullPage: true,
  });

  await page.emulateMedia({ colorScheme: 'light' });
  await page.reload();
  await expect(html).toHaveAttribute('data-theme', 'light');
  await expect(primary).toHaveCSS('background-color', await color(page, '220 9% 46%'));
  await expect(page.getByRole('group', { name: '메이트 상태' }).locator('figure')).toHaveCount(13);
  await page.screenshot({
    path: 'output/captures/impl/dev-preview-1280x800-light.png',
    fullPage: true,
  });
  const mode = page.getByLabel('모드');
  const accent = page.getByLabel('강조색');
  const controls = [await mode.boundingBox(), await accent.boundingBox()];
  const outline = page.getByRole('button', { name: 'outline default 기본' });
  const input = page.getByRole('textbox', { name: 'md 빈 값' });
  const folder = page.getByRole('button', { name: '닫힘' });
  const lightOutline = await outline.evaluate(
    (element) => getComputedStyle(element).backgroundColor,
  );
  const lightInput = await input.evaluate((element) => getComputedStyle(element).backgroundColor);
  for (const [theme, accentName, primaryColor, inputColor, foreground] of themeColors) {
    await mode.selectOption(theme);
    await accent.selectOption(accentName);
    await expect(html).toHaveAttribute('data-theme', theme);
    await expect(html).toHaveAttribute('data-accent', accentName);
    await expect(primary).toHaveCSS('background-color', await color(page, primaryColor));
    await expect(input).toHaveCSS('border-top-color', await color(page, inputColor));
    await expect(folder).toHaveCSS('border-top-color', await color(page, inputColor));
    await expect(input).toHaveCSS('color', await color(page, foreground));
    if (theme === 'dark' && accentName === 'gray') {
      await expect(outline).not.toHaveCSS('background-color', lightOutline);
      await expect(input).not.toHaveCSS('background-color', lightInput);
    }
    expect([await mode.boundingBox(), await accent.boundingBox()]).toEqual(controls);
  }
  expect(errors).toEqual([]);
});

test('uses the semantic text tokens for success, warning and destructive text', async ({
  page,
  extensionId,
}) => {
  await page.goto(previewUrl(extensionId));
  const html = page.locator('html');
  const mode = page.getByLabel('모드');
  const accent = page.getByLabel('강조색');
  for (const [theme, accentName] of themeColors) {
    await mode.selectOption(theme);
    await accent.selectOption(accentName);
    for (const [label, name] of [
      ['성공', 'success'],
      ['경고', 'warning'],
      ['위험', 'destructive'],
    ] as const) {
      const value = await html.evaluate(
        (element, name) => getComputedStyle(element).getPropertyValue(`--${name}-text`),
        name,
      );
      await expect
        .soft(page.getByText(label, { exact: true }))
        .toHaveCSS('color', await color(page, value), { timeout: 300 });
    }
  }
});

test('shows the button and input matrices and supports focus, hover and Korean IME', async ({
  page,
  context,
  extensionId,
}) => {
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await page.goto(previewUrl(extensionId));
  const buttons = page.getByRole('region', { name: '버튼' });
  for (const variant of [
    'default',
    'primary',
    'outline',
    'secondary',
    'ghost',
    'destructive',
    'link',
  ]) {
    for (const [size, height] of [
      ['xs', 32],
      ['sm', 32],
      ['default', 36],
      ['lg', 40],
      ['icon', 36],
    ]) {
      await expect(buttons.getByRole('button', { name: `${variant} ${size} 기본` })).toHaveCSS(
        'height',
        `${height}px`,
      );
      await expect(
        buttons.getByRole('button', { name: `${variant} ${size} 비활성` }),
      ).toBeDisabled();
    }
  }
  const first = buttons.getByRole('button', { name: 'default xs 기본' });
  const disabled = buttons.getByRole('button', { name: 'default xs 비활성' });
  const idleBackground = await first.evaluate((button) => getComputedStyle(button).backgroundColor);
  await first.hover();
  await expect(first).not.toHaveCSS('background-color', idleBackground);
  await page.getByLabel('강조색').focus();
  await page.keyboard.press('Tab');
  await expect(first).toBeFocused();
  await expect.poll(() => first.evaluate((button) => button.matches(':focus-visible'))).toBe(true);
  await expect
    .poll(() => first.evaluate((button) => getComputedStyle(button).boxShadow))
    .toContain('0px 0px 0px 3px');
  await disabled.click({ force: true });
  await expect(page.getByLabel('클릭 횟수')).toHaveText('0');
  await first.click();
  await expect(page.getByLabel('클릭 횟수')).toHaveText('1');

  const html = page.locator('html');
  const destructive = await html.evaluate((element) =>
    getComputedStyle(element).getPropertyValue('--destructive'),
  );
  for (const size of ['sm', 'md', 'lg']) {
    await expect(page.getByRole('textbox', { name: `${size} 빈 값` })).toHaveValue('');
    await expect(page.getByRole('textbox', { name: `${size} 값 있음` })).toHaveValue('저장할 링크');
    await expect(page.getByRole('textbox', { name: `${size} 오류` })).toHaveCSS(
      'border-top-color',
      await color(page, destructive),
    );
    await expect(page.getByRole('textbox', { name: `${size} 비활성` })).toBeDisabled();
  }
  const locked = page.getByRole('textbox', { name: 'md 비활성' });
  await locked.click({ force: true });
  await page.keyboard.type('x');
  await expect(locked).toHaveValue('편집할 수 없음');
  const input = page.getByRole('textbox', { name: 'md 빈 값' });
  await input.click();
  await expect
    .poll(() => input.evaluate((element) => getComputedStyle(element).boxShadow))
    .toContain('0px 0px 0px 3px');
  const session = await context.newCDPSession(page);
  for (const text of ['ㅎ', '하', '한']) {
    await session.send('Input.imeSetComposition', {
      text,
      selectionStart: text.length,
      selectionEnd: text.length,
    });
  }
  await session.send('Input.insertText', { text: '한' });
  for (const text of ['ㄱ', '그', '글']) {
    await session.send('Input.imeSetComposition', {
      text,
      selectionStart: text.length,
      selectionEnd: text.length,
    });
  }
  await session.send('Input.insertText', { text: '글' });
  await expect(input).toHaveValue('한글');
});

test('selects folders with pointer and keyboard and preserves the closed value', async ({
  page,
  extensionId,
}) => {
  await page.goto(previewUrl(extensionId));
  const trigger = page.getByRole('button', { name: '닫힘' });
  const list = page.getByRole('listbox', { name: '닫힘' });
  await trigger.click();
  const reading = list.getByRole('option', { name: '읽을거리' });
  await reading.click();
  await expect(trigger).toHaveText('읽을거리');
  await expect(list).toBeHidden();
  await trigger.click();
  await expect(reading).toHaveAttribute('aria-selected', 'true');
  await expect(reading.locator('svg.lucide-check')).toBeVisible();
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter');
  await expect(trigger).toHaveText('업무');
  await expect(list).toBeHidden();
  await trigger.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
  await expect(trigger).toHaveText('업무');
  await trigger.click();
  await page.getByRole('heading', { name: '폴더 선택' }).click();
  await expect(list).toBeHidden();
  await expect(trigger).toHaveText('업무');
  await trigger.dblclick();
  await expect(list).toHaveCount(0);
});

test('handles empty, single, scrollable, long and disabled folder samples', async ({
  page,
  extensionId,
}) => {
  await page.goto(previewUrl(extensionId));
  await expect(page.getByRole('listbox', { name: '열림' })).toBeVisible();
  for (const [label, count] of [
    ['폴더 0개', 0],
    ['폴더 1개', 1],
    ['폴더 50개', 50],
  ] as const) {
    await page.getByRole('button', { name: label }).click();
    const list = page.getByRole('listbox', { name: label });
    await expect(list.getByRole('option')).toHaveCount(count);
    if (count === 0) await expect(list).toHaveText('폴더가 없습니다');
    if (count === 50) {
      expect(await list.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(
        true,
      );
      await expect(list).toHaveCSS('max-height', '224px');
      await list.getByRole('option', { name: '폴더 50', exact: true }).click();
      await expect(page.getByRole('button', { name: label })).toHaveText('폴더 50');
    }
  }
  const trigger = page.getByRole('button', { name: '긴 이름' });
  const width = (await trigger.boundingBox())?.width;
  await trigger.click();
  expect((await trigger.boundingBox())?.width).toBe(width);
  const option = page.getByRole('listbox', { name: '긴 이름' }).getByRole('option');
  for (const text of [trigger.locator('span'), option.locator('span')]) {
    await expect(text).toHaveCSS('white-space', 'nowrap');
    await expect(text).toHaveCSS('text-overflow', 'ellipsis');
    expect(await text.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true);
  }
  const disabled = page.getByRole('button', { name: '비활성', exact: true });
  await expect(disabled).toBeDisabled();
  await disabled.click({ force: true });
  await expect(page.getByRole('listbox', { name: '비활성' })).toHaveCount(0);
});

test.describe('standalone development preview', () => {
  test.use({ build: 'development' });

  test('opens without a development server and loads sprite assets', async ({
    page,
    extensionId,
  }) => {
    const errors = captureErrors(page);
    await page.goto(previewUrl(extensionId));
    await expect(page.getByRole('heading', { name: 'ALink Mate 미리보기' })).toBeVisible();
    await expect(page.getByRole('group', { name: '메이트 상태' }).locator('figure')).toHaveCount(
      13,
    );
    expect(errors).toEqual([]);
  });
});
