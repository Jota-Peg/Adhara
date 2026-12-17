import { expect, test, type Page } from '@playwright/test';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { moreButton, runMoreAction } from './more-menu';
import { closeAllProjects, enterProject, sessionHeaders, showMap } from './helpers';

async function openFixture(page: Page, entry = '# Entrada\n[Nota](nota.md)\n') {
  const root = mkdtempSync(join(tmpdir(), 'aae-dock-menu-'));
  writeFileSync(join(root, 'AGENTS.md'), entry);
  writeFileSync(join(root, 'nota.md'), '# Nota\n');
  const headers = await sessionHeaders(page);
  await closeAllProjects(page, headers);
  await page.request.post('/api/open', { headers, data: { path: root } });
  await page.goto('/');
  await enterProject(page);
  await showMap(page);
  return root;
}

test('dock: the bottom bar names its tools, and "Mais" (top bar) opens a menu that closes with Esc and outside', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openFixture(page);
  const dock = page.getByRole('navigation', { name: 'Ferramentas' });
  const tools = dock.getByRole('button');
  await expect(tools).toHaveCount(5);
  for (const [index, name] of [
    'Caminho',
    'Auditoria',
    'Comparar leituras',
    'Sem Git',
    'Filtros do mapa',
  ].entries())
    await expect(tools.nth(index)).toHaveAccessibleName(name);
  await expect(dock.locator('.git-unavailable')).toHaveAttribute('aria-expanded', 'false');
  await expect(dock.getByRole('checkbox')).toHaveCount(0);
  const more = moreButton(page);
  await expect(more).toHaveAttribute('aria-haspopup', 'menu');
  await expect(more).toHaveAttribute('aria-expanded', 'false');

  await more.click();
  const menu = page.getByRole('menu', { name: 'Mais' });
  await expect(more).toHaveAttribute('aria-expanded', 'true');
  await expect(menu.getByRole('menuitem')).toHaveText([
    'Mostrar inspetor',
    /^Recolher explorador/,
    'Recolher painéis',
    'Restaurar disposição',
    'Ativar tema claro',
    'English',
    'Tour rápido',
    'Ajuda',
  ]);
  await expect(menu.getByRole('menuitem', { name: 'Recolher explorador' })).toContainText('Ctrl+B');
  await expect(menu.getByRole('menuitem').first()).toBeFocused();
  for (const item of await menu.getByRole('menuitem').all()) await expect(item).toBeInViewport();
  await page.keyboard.press('ArrowUp');
  await expect(menu.getByRole('menuitem', { name: 'Ajuda' })).toBeFocused();
  await page.keyboard.press('Home');
  await expect(menu.getByRole('menuitem', { name: 'Mostrar inspetor' })).toBeFocused();
  await page.keyboard.press('End');
  await expect(menu.getByRole('menuitem', { name: 'Ajuda' })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(menu.getByRole('menuitem', { name: 'Mostrar inspetor' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(more).toBeFocused();
  await expect(more).toHaveAttribute('aria-expanded', 'false');
  await page.keyboard.press('ArrowDown');
  await expect(menu).toBeVisible();
  const bar = (await page.locator('.app-footer').boundingBox())!;
  await page.mouse.click(bar.x + bar.width * 0.6, bar.y + bar.height / 2);
  await expect(menu).toHaveCount(0);

  await expect(page.locator('.explorer')).toBeVisible();
  await runMoreAction(page, 'Recolher explorador');
  await expect(page.locator('.explorer')).toBeHidden();
  await runMoreAction(page, 'Mostrar explorador');
  await expect(page.locator('.explorer')).toBeVisible();
  await page.keyboard.press('Control+b');
  await expect(page.locator('.explorer')).toBeHidden();
  await page.keyboard.press('Control+b');

  const note = page
    .locator('.explorer')
    .getByRole('button', { name: /nota\.md/ })
    .first();
  await note.click();
  await expect(note).toHaveAttribute('aria-current', 'true');
  await note.click();
  await expect(page.locator('.inspector')).toBeVisible();
  await runMoreAction(page, 'Recolher inspetor');
  await expect(page.locator('.inspector')).toHaveCount(0);
  await runMoreAction(page, 'Mostrar inspetor');
  await expect(page.locator('.inspector')).toBeVisible();

  const audit = dock.getByRole('button', { name: 'Auditoria', exact: true });
  const panel = page.locator('.bottom-panel');
  const close = page.getByRole('button', { name: 'Recolher painel inferior' });
  await audit.click();
  await expect(panel).toBeVisible();
  await expect(audit).toHaveAttribute('aria-expanded', 'true');
  await audit.click();
  await expect(panel).toBeHidden();
  await expect(audit).toHaveAttribute('aria-expanded', 'false');
  await audit.click();
  await close.click();
  await expect(panel).toBeHidden();
  await audit.focus();
  await page.keyboard.press('Enter');
  await expect(panel).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(panel).toBeHidden();
  await expect(audit).toBeFocused();
  await page.keyboard.press('Enter');
  await close.focus();
  await page.keyboard.press('Enter');
  await expect(panel).toBeHidden();
  await expect(audit).toBeFocused();

  await audit.click();
  await runMoreAction(page, 'Recolher painéis');
  await expect(page.locator('.explorer')).toBeHidden();
  await expect(page.locator('.inspector')).toHaveCount(0);
  await expect(page.locator('.bottom-panel')).toBeHidden();

  await runMoreAction(page, 'Restaurar disposição');
  await expect(page.locator('.explorer')).toBeVisible();

  await runMoreAction(page, 'Ativar tema claro');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await expect(more).toBeFocused();
  await runMoreAction(page, 'Ativar tema escuro');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await runMoreAction(page, 'Ajuda');
  await expect(page.getByRole('dialog', { name: 'Ajuda' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /barra de ferramentas/ })).toHaveCount(0);

  await page.setViewportSize({ width: 749, height: 396 });
  await expect(more).toBeInViewport({ ratio: 1 });
  await more.click();
  for (const item of await menu.getByRole('menuitem').all())
    await expect(item).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.keyboard.press('Escape');
  expect(errors).toEqual([]);
});

test('dock: without a saved size the tool panel opens 420 px tall', async ({ page }) => {
  await page.addInitScript(() => localStorage.removeItem('aae-layout'));
  await openFixture(page);
  await page.getByRole('button', { name: 'Auditoria', exact: true }).click();
  const panel = page.locator('.bottom-panel');
  await expect(panel).toBeVisible();
  await expect(page.getByRole('separator', { name: 'Altura do painel inferior' })).toHaveAttribute(
    'aria-valuenow',
    '420',
  );
  expect(Math.round((await panel.boundingBox())!.height)).toBe(420);
});

test('dock: a tool panel has no strip above its content; its × closes it from the right end of the first line, in both window sizes', async ({
  page,
}) => {
  await openFixture(page, '# Entrada\n[Nota](nota.md)\n[Falta](falta.md)\n');
  const dock = page.getByRole('navigation', { name: 'Ferramentas' });
  for (const size of [
    { width: 1512, height: 671 },
    { width: 749, height: 396 },
  ]) {
    await page.setViewportSize(size);
    for (const [tool, line, first] of [
      ['Auditoria', '.audit-summary', '.audit-levels'],
      ['Comparar leituras', '.changes-summary', '.changes-actions'],
      ['Caminho', '.trace-bar', '.trace-field'],
    ]) {
      await dock.getByRole('button', { name: tool, exact: true }).click();
      const panel = page.locator('.tool-panel');
      await expect(panel).toBeVisible();
      const close = panel.locator(line).getByRole('button', { name: 'Recolher painel inferior' });
      await expect(close).toHaveCount(1);
      const [x, row, top, box] = await Promise.all([
        close.boundingBox(),
        panel.locator(line).locator(first).first().boundingBox(),
        panel.locator(line).boundingBox(),
        panel.boundingBox(),
      ]);
      expect(top!.y - box!.y).toBeLessThanOrEqual(2);
      expect(Math.abs(x!.y + x!.height / 2 - (row!.y + row!.height / 2))).toBeLessThanOrEqual(1);
      expect(box!.x + box!.width - (x!.x + x!.width)).toBeLessThanOrEqual(16);
      await close.click();
      await expect(panel).toHaveCount(0);
    }
  }
});
