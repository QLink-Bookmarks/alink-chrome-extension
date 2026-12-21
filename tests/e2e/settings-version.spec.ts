import type { Page } from '@playwright/test';
import packageJson from '../../package.json' with { type: 'json' };
import { test as packagedTest } from './extension';
import { expect, mockOrigin, test } from './support/bubble-fixture';

declare const chrome: typeof import('wxt/browser').browser;

const { version } = packageJson;
const optionsUrl = (id: string) => `chrome-extension://${id}/options.html`;
const versionLabel = (page: Page) => page.getByText('익스텐션 버전', { exact: true });
const versionValue = (page: Page) => page.getByText(version, { exact: true });

async function expectLastVersionCard(page: Page) {
  const sections = page.locator('main > section');
  await expect(sections.nth(-2)).toHaveAccessibleName('계정');
  const card = sections.last().locator('.settings-card');
  await expect(card.locator('.settings-row')).toHaveCount(1);
  await expect(card).toHaveText(`익스텐션 버전${version}`);
  await expect(versionValue(page)).toBeVisible();
}

test('keeps the version last in General across navigation, reload and both layout widths', async ({
  page,
  extensionId,
  context,
}) => {
  await page.goto(optionsUrl(extensionId));
  await expect(page.getByRole('heading', { level: 1, name: '메이트' })).toBeVisible();
  await expect(versionLabel(page)).toHaveCount(0);

  await page.getByRole('link', { name: '일반' }).click();
  await expect(page.getByRole('status')).toHaveText('로그인되어 있지 않아요');
  await expectLastVersionCard(page);
  await page.reload();
  await expectLastVersionCard(page);

  const direct = await context.newPage();
  await direct.goto(`${optionsUrl(extensionId)}#general`);
  await expectLastVersionCard(direct);

  for (const width of [769, 768]) {
    await direct.setViewportSize({ width, height: 800 });
    const [label, value] = await direct
      .locator('main > section:last-child .settings-row > span')
      .evaluateAll((elements) =>
        elements.map((element) => {
          const range = document.createRange();
          range.selectNodeContents(element);
          const { top, right, left, height } = range.getBoundingClientRect();
          return { center: top + height / 2, right, left, lines: range.getClientRects().length };
        }),
      );
    expect(label!.lines).toBe(1);
    expect(value!.lines).toBe(1);
    expect(Math.abs(label!.center - value!.center)).toBeLessThanOrEqual(1);
    expect(label!.left).toBeGreaterThan(0);
    expect(label!.right).toBeLessThan(value!.left);
    expect(value!.right).toBeLessThan(width);
  }
});

test.describe('while the account is being checked', () => {
  test.use({ initialRefresh: { behavior: 'disconnect' } });

  test('shows selectable, copyable version text while account status is pending', async ({
    page,
    extensionId,
    context,
  }) => {
    await page.goto(`${optionsUrl(extensionId)}#general`);
    await expect(page.getByRole('status')).toHaveText('로그인 상태를 확인하고 있어요');
    const row = page.locator('.settings-row').filter({ has: versionLabel(page) });
    await expect(row).toHaveText(`익스텐션 버전${version}`);
    await expect(row.locator('button, a, input, [role="switch"], [tabindex]')).toHaveCount(0);
    await expect(row.locator('..')).toHaveAttribute('aria-busy', 'false');

    const value = versionValue(page);
    await value.scrollIntoViewIfNeeded();
    const box = (await value.boundingBox())!;
    const y = box.y + box.height / 2;
    await page.mouse.move(box.x + box.width - 0.5, y);
    await page.mouse.down();
    await page.mouse.move(box.x + 0.5, y, { steps: 5 });
    await page.mouse.up();
    expect(await page.evaluate(() => window.getSelection()?.toString())).toBe(version);

    await page.keyboard.press('ControlOrMeta+c');
    const clipboardCheck = await context.newPage();
    await clipboardCheck.setContent('<input aria-label="Paste target">');
    const pasteTarget = clipboardCheck.getByRole('textbox', { name: 'Paste target' });
    await pasteTarget.press('ControlOrMeta+v');
    await expect(pasteTarget).toHaveValue(version);
  });
});

test('keeps the version below both account rows when signed in and scrolled to the bottom', async ({
  page,
  extensionId,
}) => {
  await page.goto(`${mockOrigin}/fixture/login`);
  await page.goto(`chrome-extension://${extensionId}/dev-auth.html`);
  await page.getByRole('button', { name: '다시 확인' }).click();
  await expect(page.getByRole('status')).toHaveText('로그인됨');

  await page.setViewportSize({ width: 1280, height: 640 });
  await page.goto(`${optionsUrl(extensionId)}#general`);
  const account = page.getByRole('region', { name: '계정' });
  await expect(account.getByRole('status')).toHaveText('로그인되어 있어요');
  await expect(account.getByRole('button')).toHaveText(['ArcaLinki 열기', '로그아웃']);
  await expectLastVersionCard(page);
  await expect(versionValue(page)).not.toBeInViewport();
  await page.mouse.wheel(0, 2000);
  await expect(versionValue(page)).toBeInViewport();
});

test('matches the other row label and unassigned shortcut styles across themes and accents', async ({
  page,
  extensionId,
}) => {
  await page.addInitScript(() => {
    const getAll = chrome.commands.getAll.bind(chrome.commands);
    chrome.commands.getAll = async () =>
      (await getAll()).map((command) =>
        command.name === 'search-links' ? { ...command, shortcut: '' } : command,
      );
  });
  await page.goto(`${optionsUrl(extensionId)}#general`);
  const label = page.getByText('강조색', { exact: true });
  const unassigned = page.getByText('없음', { exact: true }).first();
  await expect(unassigned).toBeVisible();
  const root = page.locator('html');

  for (const [theme, themeName] of [
    ['light', '라이트'],
    ['dark', '다크'],
  ] as const) {
    await page.getByText(themeName, { exact: true }).click();
    await expect(root).toHaveAttribute('data-theme', theme);
    for (const [accent, accentName] of [
      ['gray', '회색'],
      ['pink', '핑크'],
      ['blue', '블루'],
    ] as const) {
      await page.getByRole('radio', { name: accentName, exact: true }).press('Space');
      await expect(root).toHaveAttribute('data-accent', accent);
      await expect(versionLabel(page)).toHaveCSS(
        'color',
        await label.evaluate((el) => getComputedStyle(el).color),
      );
      await expect(versionValue(page)).toHaveCSS(
        'color',
        await unassigned.evaluate((el) => getComputedStyle(el).color),
      );
      await expect(versionValue(page)).toHaveCSS(
        'font-size',
        await unassigned.evaluate((el) => getComputedStyle(el).fontSize),
      );
    }
  }
});

for (const build of ['development', 'production'] as const) {
  packagedTest.describe(build, () => {
    packagedTest.use({ build });

    packagedTest(
      'shows the package version in the installed extension',
      async ({ page, extensionId }) => {
        await page.goto(`${optionsUrl(extensionId)}#general`);
        await expectLastVersionCard(page);
        expect(await page.evaluate(() => chrome.runtime.getManifest().version)).toBe(version);
      },
    );
  });
}
