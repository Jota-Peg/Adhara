import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { auditTab } from './audit-list';
import { enterProject, openOnly, summaryRow, writeTree } from './helpers';

function whole() {
  const root = join(mkdtempSync(join(tmpdir(), 'aae-summary-a-')), 'inteiro');
  writeTree(root, {
    'AGENTS.md': '# Entrada\n[Nota](nota.md)\n[Falta](falta.md)\n',
    'nota.md': '# Nota\n',
  });
  return root;
}

async function open(page: Page) {
  const root = whole();
  const close = await openOnly(page, [root]);
  await page.goto('/');
  await enterProject(page, 'inteiro');
  const button = page.locator('.app-header').getByRole('button', { name: 'Resumo', exact: true });
  const box = page.getByRole('dialog', { name: 'Resumo · inteiro' });
  return { root, close, button, box };
}

test('Summary: the button of the top bar opens the box under it, with the tabs and the focus; the tools of the bottom bar do not have it', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const { close, button, box } = await open(page);
  await expect(button).toHaveAttribute('data-tour', 'status');
  await expect(button).toHaveAttribute('aria-expanded', 'false');
  await expect(
    page.locator('.dock-tools').getByRole('button', { name: 'Resumo', exact: true }),
  ).toHaveCount(0);
  await expect(page.locator('.dock-tools [data-tour="status"]')).toHaveCount(0);
  await button.click();
  await expect(box).toBeVisible();
  await expect(button).toHaveAttribute('aria-expanded', 'true');
  await expect(box.getByRole('tab', { name: 'Leitura', exact: true })).toBeFocused();
  await expect(box.getByRole('tab')).toHaveText(['Leitura', 'Referências']);
  const [frame, anchor] = [(await box.boundingBox())!, (await button.boundingBox())!];
  expect(frame.y).toBeGreaterThanOrEqual(anchor.y + anchor.height);
  expect(Math.abs(frame.x + frame.width - (anchor.x + anchor.width))).toBeLessThanOrEqual(1);
  const footer = (await page.locator('.app-footer').boundingBox())!;
  expect(frame.y + frame.height).toBeLessThanOrEqual(footer.y);
  await expect(summaryRow(page, 'read').locator('.summary-number')).toHaveText('2');
  await box.getByRole('tab', { name: 'Referências', exact: true }).click();
  await expect(summaryRow(page, 'written').locator('.summary-number')).toHaveText('2');
  await expect(summaryRow(page, 'unresolved').locator('.summary-number')).toHaveText('1');
  await page.keyboard.press('Escape');
  await expect(box).toHaveCount(0);
  await expect(button).toBeFocused();
  await expect(button).toHaveAttribute('aria-expanded', 'false');
  await button.click();
  await expect(box).toBeVisible();
  const structure = (await page.locator('.structure-view').first().boundingBox())!;
  await page.mouse.click(structure.x + 20, structure.y + structure.height - 10);
  await expect(box).toHaveCount(0);
  await button.click();
  await expect(box).toBeVisible();
  await button.click();
  await expect(box).toHaveCount(0);
  await button.click();
  await box.getByRole('tab', { name: 'Referências', exact: true }).click();
  await summaryRow(page, 'unresolved').getByRole('button').click();
  await expect(box).toHaveCount(0);
  await expect(auditTab(page, 'Todas')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByLabel('Tipo de observação')).toHaveValue('unresolved-targets');
  await close();
  expect(errors).toEqual([]);
});

test('Summary: a press inside the box, on a heading, a number, the title, the edge or the scroll bar, or a drag that selects a number, keeps it open; the number copies', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const { close, button, box } = await open(page);
  await button.click();
  await expect(box).toBeVisible();
  const heading = box.locator('.summary-heading').first();
  const number = summaryRow(page, 'read').locator('.summary-number');
  const press = async (x: number, y: number, what: string) => {
    await page.mouse.click(x, y);
    await expect(box, what).toBeVisible();
    await expect(button, what).toHaveAttribute('aria-expanded', 'true');
  };
  const centre = async (locator: typeof heading) => {
    const frame = (await locator.boundingBox())!;
    return [frame.x + frame.width / 2, frame.y + frame.height / 2] as const;
  };
  await press(...(await centre(heading.locator('span').first())), 'the heading');
  await press(...(await centre(number)), 'a number');
  await press(...(await centre(box.locator('.summary-popover-title'))), 'the title');
  const frame = (await box.boundingBox())!;
  await press(frame.x + frame.width - 1, frame.y + frame.height / 2, 'the edge');
  await press(frame.x + frame.width - 5, frame.y + frame.height / 2, 'the scroll bar');
  const target = (await number.boundingBox())!;
  await page.mouse.move(target.x + target.width + 2, target.y + target.height / 2);
  await page.mouse.down();
  await page.mouse.move(target.x - 2, target.y + target.height / 2, { steps: 4 });
  await page.mouse.up();
  await expect(box).toBeVisible();
  expect(await page.evaluate(() => getSelection()?.toString().trim())).toBe('2');
  await page.keyboard.press('Control+C');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('2');
  await expect(box).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(box).toHaveCount(0);
  await expect(button).toBeFocused();
  await close();
});

test('Summary: a link of a file closes the box and selects the file', async ({ page }) => {
  const root = join(mkdtempSync(join(tmpdir(), 'aae-summary-link-')), 'ligado');
  writeTree(root, {
    'CLAUDE.md': '# Ligado\n[x](x/f0.md)\n',
    'x/f0.md': '# F0\n[y](../y/alvo.md)\n',
    'y/alvo.md': '# Alvo\n',
  });
  const close = await openOnly(page, [root]);
  await page.goto('/');
  await enterProject(page, 'ligado');
  await page.locator('.structure-open', { hasText: /^x$/ }).first().click();
  const button = page.locator('.app-header').getByRole('button', { name: 'Resumo', exact: true });
  const box = page.getByRole('dialog', { name: 'Resumo · ligado' });
  await button.click();
  await box.getByRole('tab', { name: 'Referências', exact: true }).click();
  await summaryRow(page, 'leave').getByRole('button').click();
  await box.locator('[data-row^="edge-"]').first().getByRole('button').first().click();
  await expect(box).toHaveCount(0);
  await expect(page.locator('.breadcrumbs [aria-current="location"]')).toHaveAttribute(
    'title',
    join(root, 'x/f0.md'),
  );
  await close();
});

test('Summary: the focus going to another control closes the box, and back to the button it stays', async ({
  page,
}) => {
  const { close, button, box } = await open(page);
  await button.click();
  await box.getByRole('tab', { name: 'Referências', exact: true }).click();
  const link = summaryRow(page, 'unresolved').getByRole('button');
  await link.focus();
  await page.keyboard.press('Shift+Tab');
  await expect(box.getByRole('tab', { name: 'Referências', exact: true })).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(button).toBeFocused();
  await expect(box).toBeVisible();
  await box.getByRole('button').last().focus();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Reler projetos', exact: true })).toBeFocused();
  await expect(box).toHaveCount(0);
  await expect(button).toHaveAttribute('aria-expanded', 'false');
  await close();
});

test('Summary: a layout saved while the Summary was a tool of the bottom panel loads without an error, and no Summary opens by itself', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript(() =>
    localStorage.setItem('aae-layout', JSON.stringify({ bottom: true, tool: 'summary' })),
  );
  const { close, button } = await open(page);
  await expect(page.locator('.summary-content')).toHaveCount(0);
  await expect(button).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('.dock-tools button[aria-expanded="true"]')).toHaveCount(0);
  await close();
  expect(errors).toEqual([]);
});

test('Summary: "Show more" brings the next page of a list, in the format of the other lists, and gives the focus to its first row', async ({
  page,
}) => {
  const root = join(mkdtempSync(join(tmpdir(), 'aae-summary-more-')), 'muitos');
  writeTree(root, {
    'CLAUDE.md': '# Muitos\n[x](x/f0.md)\n',
    'y/alvo.md': '# Alvo\n',
    ...Object.fromEntries(
      Array.from({ length: 40 }, (_, index) => [
        `x/f${index}.md`,
        `# F${index}\n[y](../y/alvo.md)\n`,
      ]),
    ),
  });
  const close = await openOnly(page, [root]);
  await page.goto('/');
  await enterProject(page, 'muitos');
  await page.locator('.structure-open', { hasText: /^x$/ }).first().click();
  const button = page.locator('.app-header').getByRole('button', { name: 'Resumo', exact: true });
  const box = page.getByRole('dialog', { name: 'Resumo · muitos' });
  await button.click();
  await box.getByRole('tab', { name: 'Referências', exact: true }).click();
  await summaryRow(page, 'leave').getByRole('button').click();
  const listed = box.locator('[data-row^="edge-"]');
  await expect(listed).toHaveCount(30);
  const more = box.getByRole('button', { name: 'Mostrar mais 10 · faltam 10', exact: true });
  await more.focus();
  await page.keyboard.press('Enter');
  await expect(listed).toHaveCount(40);
  await expect(more).toHaveCount(0);
  await expect(listed.nth(30).getByRole('button').first()).toBeFocused();
  await expect(box).toBeVisible();
  await close();
});

const cutTexts = (page: Page) =>
  page.locator('.summary-popover').evaluate((box) =>
    [...box.querySelectorAll<HTMLElement>('.summary-name, .summary-detail, .summary-path')]
      .filter((element) => element.scrollWidth > element.clientWidth + 0.5)
      .map((element) => {
        const titled =
          (element.title && element) ||
          element.querySelector<HTMLElement>('[title]') ||
          element.closest<HTMLElement>('[title]');
        const text = element.textContent!.trim();
        return {
          text,
          ellipsis:
            getComputedStyle(element).textOverflow === 'ellipsis' ||
            [...element.querySelectorAll('*')].some(
              (inner) => getComputedStyle(inner).textOverflow === 'ellipsis',
            ),
          whole: !!titled && titled.title.includes(text.split(' → ').at(-1)!),
        };
      }),
  );

test('Summary: what the box cuts (the extensions read, the places a folder is referenced from) ends in an ellipsis and is whole in its tooltip', async ({
  page,
}) => {
  const base = mkdtempSync(join(tmpdir(), 'aae-summary-cut-'));
  const root = join(base, 'corte');
  const other = join(base, 'vizinho-com-um-nome-bem-comprido');
  writeTree(root, {
    'CLAUDE.md': '# Corte\n[A](docs/a.md)\n',
    '.claude/settings.json': JSON.stringify({
      hooks: {
        PreToolUse: [
          {
            matcher: 'Bash',
            hooks: [{ type: 'command', command: 'bash scripts/um-script-que-nao-existe-aqui.sh' }],
          },
        ],
        SessionStart: [
          { hooks: [{ type: 'command', command: 'bash /opt/fora/de/todo/projeto/externo.sh' }] },
        ],
      },
    }),
    'docs/a.md': '# A\n',
    'notas/n.md': '# N\n[A](../docs/a.md)\n',
  });
  writeTree(other, { 'AGENTS.md': '# Vizinho\n[A](../corte/docs/a.md)\n' });
  const close = await openOnly(page, [root, other]);
  await page.goto('/');
  await enterProject(page, 'corte');
  await page
    .locator('.structure-open', { hasText: /^docs$/ })
    .first()
    .click();
  const button = page.locator('.app-header').getByRole('button', { name: 'Resumo', exact: true });
  const box = page.getByRole('dialog', { name: 'Resumo · corte' });
  await button.click();
  const seen: string[] = [];
  for (const tab of ['Leitura', 'Referências']) {
    await box.getByRole('tab', { name: tab, exact: true }).click();
    for (const cut of await cutTexts(page)) {
      expect(cut.ellipsis, `${tab}: ${cut.text}`).toBe(true);
      expect(cut.whole, `${tab}: ${cut.text}`).toBe(true);
      seen.push(cut.text);
    }
  }
  expect(seen.some((text) => text.startsWith('.md .markdown'))).toBe(true);
  expect(seen.some((text) => text.includes('vizinho-com-um-nome-bem-comprido'))).toBe(true);
  await close();
});

test.describe('at 749×396', () => {
  test.use({ viewport: { width: 749, height: 396 } });
  test('Summary: the box fits the window and the button keeps its name from 740 px', async ({
    page,
  }) => {
    const { close, button, box } = await open(page);
    await expect(button).toHaveAccessibleName('Resumo');
    await expect(button).toHaveAttribute('data-action-hint', 'Resumo');
    const icon = button.locator('svg');
    await expect(button).toHaveText('');
    for (const width of [739, 740, 749]) {
      await page.setViewportSize({ width, height: 396 });
      await expect(button).toHaveAccessibleName('Resumo');
      await expect(icon).toBeVisible();
      await button.hover();
      await expect(page.getByRole('tooltip')).toHaveText('Resumo');
      await page.mouse.move(2, 200);
      await expect(button).toBeInViewport({ ratio: 1 });
    }
    await button.click();
    await expect(box).toBeVisible();
    const frame = (await box.boundingBox())!;
    expect(frame.x).toBeGreaterThanOrEqual(0);
    expect(frame.x + frame.width).toBeLessThanOrEqual(749);
    const footer = (await page.locator('.app-footer').boundingBox())!;
    expect(frame.y + frame.height).toBeLessThanOrEqual(footer.y);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
    ).toBeLessThanOrEqual(0);
    await page.screenshot({ path: test.info().outputPath('summary-749.png') });
    await close();
  });
  test('Summary: a tab longer than the box scrolls inside it, down to its last row', async ({
    page,
  }) => {
    const root = join(mkdtempSync(join(tmpdir(), 'aae-summary-long-')), 'longo');
    const files = Object.fromEntries(
      Array.from({ length: 12 }, (_, index) => [
        `x/d${index}.md`,
        `# D${index}\n[y](../y/alvo.md)\n`,
      ]),
    );
    writeTree(root, { 'CLAUDE.md': '# Longo\n[x](x/d0.md)\n', 'y/alvo.md': '# Alvo\n', ...files });
    const close = await openOnly(page, [root]);
    await page.goto('/');
    await enterProject(page, 'longo');
    await page.locator('.structure-open', { hasText: /^x$/ }).first().click();
    const button = page.locator('.app-header').getByRole('button', { name: 'Resumo', exact: true });
    const box = page.getByRole('dialog', { name: 'Resumo · longo' });
    await button.click();
    await box.getByRole('tab', { name: 'Referências', exact: true }).click();
    await summaryRow(page, 'leave').getByRole('button').click();
    const rows = box.locator('[data-row^="edge-"]');
    await expect(rows).toHaveCount(12);
    expect(await box.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true);
    const last = rows.last();
    await last.scrollIntoViewIfNeeded();
    const [frame, row] = [(await box.boundingBox())!, (await last.boundingBox())!];
    expect(row.y).toBeGreaterThanOrEqual(frame.y);
    expect(row.y + row.height).toBeLessThanOrEqual(frame.y + frame.height + 0.5);
    const footer = (await page.locator('.app-footer').boundingBox())!;
    expect(frame.y + frame.height).toBeLessThanOrEqual(footer.y);
    await close();
  });
});
