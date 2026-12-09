import { expect, test } from './extension';

const previewUrl = (id: string) => `chrome-extension://${id}/dev-preview.html`;

test('previews every character, state, scale, icon and badge composition', async ({
  page,
  extensionId,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(previewUrl(extensionId));
  const character = page.getByLabel('캐릭터');
  await expect(character.locator('option')).toHaveCount(14);
  await expect(character.getByRole('option', { name: '주니', exact: true })).toHaveAttribute(
    'value',
    'juni',
  );
  await expect(character.getByRole('option', { name: '미니', exact: true })).toHaveAttribute(
    'value',
    'mini',
  );
  const ids = await character
    .locator('option')
    .evaluateAll((options) => options.map((option) => (option as HTMLOptionElement).value));
  const states = page.getByRole('group', { name: '메이트 상태' });
  const sprite = states.locator('[data-frame]').first();
  for (const id of ids) {
    await character.selectOption(id);
    await expect(states.locator('figure')).toHaveCount(13);
    await expect(sprite).toHaveCSS(
      'background-image',
      new RegExp(`/characters/${id}/32/atlas\\.png`),
    );
  }
  await expect(states.locator('figcaption')).toHaveCount(13);
  await expect(states.getByText('dragging', { exact: true })).toBeVisible();
  for (const size of [32, 64]) {
    await page.getByLabel('크기').selectOption(String(size));
    for (const scale of [1, 2]) {
      await page.getByLabel('배율').selectOption(String(scale));
      await expect(sprite).toHaveCSS('width', `${size * scale}px`);
      await expect(sprite).toHaveCSS('height', `${size * scale}px`);
      await expect(sprite).toHaveCSS('image-rendering', 'pixelated');
    }
  }
  await expect(page.getByRole('list', { name: '공용 아이콘' }).getByRole('img')).toHaveCount(16);
  const combinations = [
    ['미저장', ['bookmark-plus']],
    ['저장됨', ['check']],
    ['폴더 지정', ['folder-check']],
    ['폴더와 액션', ['folder-check', 'action-checklist']],
    ['관리 창 열림', ['selection-gray', 'folder-check', 'action-checklist']],
    ['오류', ['folder-check', 'action-checklist', 'error']],
    ['저장 중', ['saving-chain', 'action-checklist', 'dots-gray']],
  ] as const;
  for (const [name, icons] of combinations) {
    const figure = page.locator('figure').filter({ has: page.getByText(name, { exact: true }) });
    await expect(figure.locator('[data-slot="body"]')).toHaveCSS('top', '56px');
    await expect(figure.locator('[data-slot="body"]')).toHaveCSS('left', '8px');
    await expect(figure.locator('[data-slot="primary"]')).toHaveCSS('left', '144px');
    expect(
      await figure
        .locator('img')
        .evaluateAll((elements) => elements.map((element) => element.getAttribute('data-icon'))),
    ).toEqual(icons);
  }
  await page.getByLabel('강조색').selectOption('pink');
  await expect(page.locator('[data-icon="selection-pink"]')).toHaveCSS('top', '48px');
  await expect(page.locator('[data-icon="dots-pink"]')).toHaveCSS('top', '56px');
});

test('stops frame updates in a background tab and resumes looping on return', async ({
  page,
  context,
  extensionId,
}) => {
  await page.goto(previewUrl(extensionId));
  await page.bringToFront();
  const sprite = page.locator('[data-state="saving"] [data-frame]');
  await expect(sprite).toBeVisible();
  await expect(sprite).not.toHaveAttribute(
    'data-frame',
    (await sprite.getAttribute('data-frame'))!,
  );
  const otherTab = await context.newPage();
  await otherTab.bringToFront();
  if (!(await page.evaluate(() => document.hidden))) {
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, value: true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
  }
  const hiddenFrame = await sprite.getAttribute('data-frame');
  await otherTab.evaluate(() => new Promise((resolve) => setTimeout(resolve, 600)));
  await expect(sprite).toHaveAttribute('data-frame', hiddenFrame!);
  await page.bringToFront();
  await page.evaluate(() => {
    if (Object.hasOwn(document, 'hidden')) {
      Reflect.deleteProperty(document, 'hidden');
      document.dispatchEvent(new Event('visibilitychange'));
    }
  });
  await expect.poll(() => page.evaluate(() => document.hidden)).toBe(false);
  await expect(sprite).not.toHaveAttribute(
    'data-frame',
    (await sprite.getAttribute('data-frame'))!,
  );
  await otherTab.close();
});

test('keeps every preview sprite motionless with reduced motion', async ({ page, extensionId }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(previewUrl(extensionId));
  const sprites = page.locator('[data-state] [data-frame]');
  await expect(sprites).toHaveCount(13);
  const changes = await sprites.first().evaluate(
    (sprite) =>
      new Promise<number>((resolve) => {
        let changes = 0;
        const observer = new MutationObserver((records) => {
          changes += records.length;
        });
        observer.observe(sprite.closest('[role="group"]')!, {
          subtree: true,
          attributes: true,
          attributeFilter: ['data-frame'],
        });
        setTimeout(() => {
          observer.disconnect();
          resolve(changes);
        }, 900);
      }),
  );
  expect(changes).toBe(0);
});

test('reports a blocked atlas in the affected character and keeps other sections usable', async ({
  page,
  context,
  extensionId,
}) => {
  await context.route('**/characters/linky-pink/32/atlas.png', (route) => route.abort());
  await page.goto(previewUrl(extensionId));
  await expect(page.getByRole('alert')).toHaveText('링키 분홍 스프라이트를 불러오지 못했습니다.');
  await expect(page.getByRole('region', { name: '버튼' })).toBeVisible();
  await page.getByRole('textbox', { name: 'md 빈 값' }).fill('입력 유지');
  await page.getByLabel('캐릭터').selectOption('linky-blue');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByRole('group', { name: '메이트 상태' }).locator('figure')).toHaveCount(13);
  await expect(page.getByRole('textbox', { name: 'md 빈 값' })).toHaveValue('입력 유지');
});
