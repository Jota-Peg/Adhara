import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { closeAllProjects, readable, sessionHeaders, setAs, writeTree } from './helpers';
import { menuButton, runMoreAction, runProjectsAction } from './more-menu';

function fixture() {
  const root = join(mkdtempSync(join(tmpdir(), 'aae-first-use-')), 'pacote');
  const tree: Record<string, string> = {
    'AGENTS.md': '# Pacote\n[Contexto](context.md)\n[Pagamentos](servicos/pagamentos/CLAUDE.md)\n',
    'context.md': '# Contexto\n',
    'servicos/pagamentos/CLAUDE.md': '# Pagamentos\nLeia [o runbook](runbook.md).\n',
    'servicos/pagamentos/runbook.md': '# Runbook\n',
  };
  writeTree(root, tree);
  return root;
}

async function openOnly(page: Page, root: string) {
  const headers = await sessionHeaders(page);
  await closeAllProjects(page, headers);
  expect((await page.request.post('/api/open', { headers, data: { path: root } })).status()).toBe(
    200,
  );
  return async () => page.request.post('/api/close', { headers, data: { path: root } });
}

test('first use: without saved projects the welcome starts with "Adicionar pasta"; with them, the list', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  let saved: { path: string; name: string; available: boolean }[] = [];
  await page.route('**/api/workspace', async (route) => {
    const response = await route.fetch();
    const model = await response.json();
    model.roots = [];
    model.savedCases = saved;
    await route.fulfill({ response, json: model });
  });
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  const welcome = page.locator('.welcome-actions');
  await expect(welcome.locator('button.primary')).toHaveText('Adicionar pasta');
  await expect(page.locator('.welcome-content > p')).toHaveText('Nenhum projeto salvo.');
  await expect(welcome.getByRole('button', { name: /Abrir projeto/ })).toHaveCount(0);
  await expect(welcome.getByRole('button', { name: 'Nova arquitetura' })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('welcome-first-use-dark.png') });
  await welcome.locator('button.primary').click();
  await expect(page.getByRole('dialog', { name: 'Adicionar pasta' })).toBeVisible();
  await expect(page.getByRole('dialog').locator('.modal-head p')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await menuButton(page, 'Projetos').click();
  const projectsMenu = page.getByRole('menu', { name: 'Projetos' });
  const openItem = projectsMenu.getByRole('menuitem', { name: /Abrir projeto/ });
  await expect(openItem).toHaveAttribute('aria-disabled', 'true');
  await expect(openItem).not.toHaveAttribute('title');
  await expect(openItem).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(projectsMenu).toHaveCount(0);
  await page.keyboard.press('Control+o');
  const projects = page.getByRole('dialog', { name: 'Abrir projeto' });
  await expect(projects.locator('.empty-small')).toHaveText('Nenhum projeto salvo.');
  await expect(projects.getByRole('button', { name: 'Trocar', exact: true })).toBeDisabled();
  await page.keyboard.press('Escape');

  saved = [{ path: '/tmp/aae-projeto-salvo', name: 'projeto-salvo', available: true }];
  await runMoreAction(page, 'Ativar tema claro');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await expect(welcome.getByRole('button')).toHaveText(['Adicionar pasta', 'Nova arquitetura']);
  await expect(welcome.locator('button.primary')).toHaveCount(0);
  const savedList = page.getByRole('region', { name: 'Projetos' });
  await expect(savedList.getByRole('button', { name: 'Abrir projeto projeto-salvo' })).toHaveText(
    'projeto-salvo',
  );
  const forget = savedList
    .locator('.home-row[data-project="/tmp/aae-projeto-salvo"]')
    .locator('.forget-button');
  await expect(forget).toBeVisible();
  await expect(forget).toHaveAccessibleName('Remover o projeto projeto-salvo do aplicativo…');
  await expect(savedList).not.toContainText('Abrir lê o diretório');
  await page.screenshot({ path: test.info().outputPath('welcome-saved-light.png') });
  await runProjectsAction(page, 'Abrir projeto');
  await expect(page.getByRole('dialog', { name: 'Abrir projeto' })).toContainText('projeto-salvo');
  await page.keyboard.press('Escape');
  await runMoreAction(page, 'Ativar tema escuro');
  expect(errors).toEqual([]);
});

test('map: the legend opens in the view and in a narrow map; no "Ver mapa completo"; A/B visible in the inspector', async ({
  page,
}) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem('aae-layout'))
      localStorage.setItem(
        'aae-layout',
        JSON.stringify({ inspector: true, bottom: false, bottomHeight: 260 }),
      );
  });
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const root = fixture();
  const close = await openOnly(page, root);
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

  await page.keyboard.press('Control+k');
  await page.getByLabel('Buscar arquivos').fill('runbook');
  await page.locator('.search-results button').first().click();
  await page.getByRole('button', { name: 'Limpar busca' }).click();
  const pane = page.locator('.scope-pane');
  await expect(pane).toHaveCount(1);
  await expect(page.locator('.breadcrumbs [aria-current="location"]')).toHaveText('runbook.md');
  const map = page.getByRole('button', { name: 'Mapa de pacote', exact: true });
  if ((await map.getAttribute('aria-pressed')) !== 'true') await map.click();
  const summary = pane.locator('.canvas-legend summary');
  await expect(summary).toBeVisible();
  await expect(summary).toHaveAccessibleName('Legenda do mapa');
  await expect(pane.getByRole('button', { name: 'Enquadrar mapa' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Ver mapa completo' })).toHaveCount(0);
  const legend = pane.locator('.canvas-legend');
  await legend.locator('summary').click();
  await expect(legend.locator(':scope > div')).toBeVisible();
  await expect(legend.locator(':scope > div > span')).toContainText([
    'Instruções',
    'Memória',
    'Skill',
    'Manifesto',
    'Direção da referência',
  ]);
  for (const [theme, next] of [
    ['dark', 'claro'],
    ['light', 'escuro'],
  ]) {
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    if (!(await legend.locator(':scope > div').isVisible()))
      await legend.locator('summary').click();
    expect(
      await readable(legend.locator(':scope > div > span').first()),
      `legend (${theme})`,
    ).toBeGreaterThanOrEqual(4.5);
    await page.screenshot({ path: test.info().outputPath(`legend-${theme}.png`) });
    await runMoreAction(page, `Ativar tema ${next}`);
  }
  await expect(legend.locator(':scope > div')).toBeHidden();
  await legend.locator('summary').click();
  await expect(legend.locator(':scope > div')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(legend.locator(':scope > div')).toBeHidden();
  await expect(legend.locator('summary')).toBeFocused();

  await expect(page.locator('.inspector h2')).toHaveText('runbook.md');
  await expect(page.locator('.file-details')).toHaveCount(0);
  await expect(page.locator('.inspector .inspector-more')).toBeVisible();
  await setAs(page, 'B');
  await expect(page.getByLabel('Arquivo de destino B')).toHaveValue(
    'pacote/servicos/pagamentos/runbook.md',
  );

  await page.getByRole('button', { name: 'Recolher painel inferior' }).click();
  await expect(page.locator('.canvas-legend summary svg')).toBeVisible();
  await page.setViewportSize({ width: 749, height: 396 });
  await expect(page.locator('.canvas-legend summary')).toBeVisible();
  await page.locator('.canvas-legend summary').click();
  const [box, view] = await Promise.all([
    page.locator('.canvas-legend > div').boundingBox(),
    page.locator('.scope-pane').boundingBox(),
  ]);
  expect(box!.x).toBeGreaterThanOrEqual(view!.x);
  expect(box!.x + box!.width).toBeLessThanOrEqual(view!.x + view!.width + 1);
  expect(box!.y + box!.height).toBeLessThanOrEqual(view!.y + view!.height + 1);
  await page.keyboard.press('Escape');
  await page.screenshot({ path: test.info().outputPath('legend-compact-dark.png') });
  expect(errors).toEqual([]);
  await close();
});
