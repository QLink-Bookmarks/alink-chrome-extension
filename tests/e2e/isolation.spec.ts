import type { Locator } from '@playwright/test';
import { expect, test } from './extension';

async function componentStyle(locator: Locator) {
  return locator.evaluate((element) => {
    const styles = getComputedStyle(element);
    return [
      styles.height,
      styles.color,
      styles.backgroundColor,
      styles.fontFamily,
      styles.fontSize,
      styles.fontStyle,
      styles.fontWeight,
      styles.letterSpacing,
      styles.textTransform,
      styles.borderTopColor,
    ];
  });
}

async function focusRing(locator: Locator) {
  await expect
    .poll(() => locator.evaluate((element) => element.matches(':focus-visible')))
    .toBe(true);
  await expect
    .poll(() => locator.evaluate((element) => getComputedStyle(element).boxShadow))
    .toContain('0px 0px 0px 3px');
  await locator.evaluate((element) =>
    Promise.all(element.getAnimations().map((animation) => animation.finished)),
  );
  return locator.evaluate((element) => getComputedStyle(element).boxShadow);
}

test('preserves computed component styles and focus rings in the open Shadow DOM', async ({
  page,
  context,
  extensionId,
}) => {
  const root = `chrome-extension://${extensionId}`;
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto(`${root}/dev-preview.html`);
  const previewButton = page.getByRole('button', { name: 'default default 기본' });
  const previewInput = page.getByRole('textbox', { name: 'md 빈 값' });
  const previewFolder = page.getByRole('button', { name: '닫힘' });
  const expectedStyles = await Promise.all(
    [previewButton, previewInput, previewFolder].map(componentStyle),
  );
  await page.getByRole('button', { name: 'default sm 기본' }).focus();
  await page.keyboard.press('Tab');
  const expectedRing = await focusRing(previewButton);

  const isolation = await context.newPage();
  await isolation.setViewportSize({ width: 1280, height: 800 });
  await isolation.emulateMedia({ colorScheme: 'light' });
  await isolation.goto(`${root}/dev-isolation.html`);
  const host = isolation.locator('arcalinki-mate');
  const button = host.getByRole('button', { name: '버튼', exact: true });
  const input = host.getByRole('textbox', { name: 'md 빈 값' });
  const folder = host.getByRole('button', { name: '닫힘' });
  await expect(host).toHaveCSS('position', 'fixed');
  await expect(button).toBeVisible();
  expect(await Promise.all([button, input, folder].map(componentStyle))).toEqual(expectedStyles);

  const outside = isolation.getByRole('button', { name: '페이지 버튼' });
  await expect(isolation.locator('html')).toHaveCSS('font-size', '40px');
  await expect(outside).toHaveCSS('color', 'rgb(255, 0, 0)');
  await expect(outside).toHaveCSS('font-family', 'serif');
  await expect(outside).toHaveCSS('position', 'static');
  await expect(outside).toHaveCSS('letter-spacing', '4px');
  await outside.focus();
  await isolation.keyboard.press('Tab');
  await expect(button).toBeFocused();
  expect(await focusRing(button)).toBe(expectedRing);
  await isolation.screenshot({ path: 'output/captures/impl/dev-isolation-1280x800-light.png' });

  for (const sample of [page.getByTestId('korean-wrap'), host.getByTestId('korean-wrap')]) {
    await expect(sample).toHaveCSS('word-break', 'keep-all');
    await expect(sample).toHaveCSS('overflow-wrap', 'anywhere');
    expect(await sample.evaluate((element) => element.getBoundingClientRect().height > 20)).toBe(
      true,
    );
  }
});

test('keeps Shadow key events out of document bubbling and handles clicks across the boundary', async ({
  page,
  extensionId,
}) => {
  await page.goto(`chrome-extension://${extensionId}/dev-isolation.html`);
  const shadow = page.locator('arcalinki-mate');
  const input = shadow.getByRole('textbox', { name: 'md 빈 값' });
  await input.click();
  await page.keyboard.type('keys');
  await expect(input).toHaveValue('keys');
  await expect(page.locator('#capture-count')).toHaveText('4');
  await expect(page.locator('#bubble-count')).toHaveText('0');

  const trigger = shadow.getByRole('button', { name: '닫힘' });
  const list = shadow.getByRole('listbox', { name: '닫힘' });
  await trigger.click();
  await list.click({ position: { x: 2, y: 2 } });
  await expect(list).toBeVisible();
  await page.getByRole('heading', { name: '격리 확인' }).click();
  await expect(list).toBeHidden();
  await expect(trigger).toHaveText('폴더 선택');
});
