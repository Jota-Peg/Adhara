import { expect, test, type Page } from '@playwright/test';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { runMoreAction, runProjectsAction } from './more-menu';
import { sessionHeaders, setAs, showFileMap } from './helpers';

async function openFixture(page: Page) {
  const root = mkdtempSync(join(tmpdir(), 'aae-collapse-'));
  const files = {
    'AGENTS.md':
      '# Entrada\n[Contexto](context.md)\n[Alpha](alpha/context.md)\n[Beta](beta/context.md)\n',
    'context.md': '# Contexto principal\nTexto de teste da vista principal.\n',
    'alpha/AGENTS.md': '# Alpha\n[Contexto](context.md)\n',
    'alpha/context.md': '# Contexto Alpha\nTexto de teste Alpha.\n',
    'beta/CLAUDE.md': '# Beta\n[Contexto](context.md)\n',
    'beta/context.md': '# Contexto Beta\nTexto de teste Beta.\n',
  };
  for (const name of ['alpha', 'beta']) mkdirSync(join(root, name));
  for (const [name, body] of Object.entries(files)) writeFileSync(join(root, name), body);
  const headers = await sessionHeaders(page);
  const previous = await (await page.request.get('/api/workspace', { headers })).json();
  for (const item of previous.roots)
    await page.request.post('/api/close', { headers, data: { path: item.path } });
  await page.goto('/');
  await runProjectsAction(page, 'Adicionar pasta');
  await page.getByLabel('Caminho da pasta').fill(root);
  await page.getByRole('button', { name: 'Abrir esta pasta', exact: true }).click();
  await expect(page.locator('.structure-view')).toBeVisible();
  await page.locator('.structure-open', { hasText: 'AGENTS.md' }).click();
  await expect(page.locator('.breadcrumbs [aria-current="location"]')).toHaveText('AGENTS.md');
  await showFileMap(page);
  return { root, files };
}

async function selectFile(page: Page, path: string) {
  await page.keyboard.press('Control+k');
  await page.getByLabel('Buscar arquivos').fill(path);
  await page.locator(`.search-results button[title="${path}"]`).click();
}

async function noPageOverflow(page: Page) {
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          document.documentElement.scrollWidth <= innerWidth &&
          document.documentElement.scrollHeight <= innerHeight,
      ),
    )
    .toBe(true);
}

test('the bottom bar is one line that keeps the tools reachable in both themes and sizes, with no strip of views', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const { root } = await openFixture(page);
  for (const name of ['alpha', 'beta']) await selectFile(page, join(root, name, 'context.md'));
  await runMoreAction(page, 'Recolher painéis');
  const footer = page.locator('.app-footer');
  for (const theme of ['dark', 'light']) {
    if (theme === 'light') await runMoreAction(page, 'Ativar tema claro');
    for (const size of [
      { width: 1536, height: 960 },
      { width: 749, height: 396 },
    ]) {
      await page.setViewportSize(size);
      expect((await footer.boundingBox())!.height).toBeLessThanOrEqual(36);
      await expect(footer).toBeInViewport({ ratio: 1 });
      const dock = footer.getByRole('navigation', { name: 'Ferramentas' });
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
      await expect(footer.locator('.git-unavailable')).toHaveAttribute('aria-expanded', 'false');
      await expect(page.getByRole('button', { name: /barra de ferramentas/ })).toHaveCount(0);
      await noPageOverflow(page);
      await expect(page.locator('.map-workspace > *')).toHaveCount(1);
      await expect(page.locator('.map-workspace > .scope-pane')).toHaveAttribute(
        'data-scope',
        root,
      );
      await expect(page.locator('.breadcrumbs [aria-current="location"]')).toHaveText('context.md');
      const centre = (await page.locator('.map-workspace').boundingBox())!;
      expect(centre.y + centre.height).toBeLessThanOrEqual((await footer.boundingBox())!.y + 1);
      const closeInspector = page.getByRole('button', { name: 'Fechar inspetor', exact: true });
      if (await closeInspector.isVisible()) await closeInspector.click();
      await page.screenshot({
        path: test.info().outputPath(`bottom-bar-${theme}-${size.width}.png`),
      });
    }
  }
  await selectFile(page, join(root, 'AGENTS.md'));
  await expect(page.locator('.breadcrumbs [aria-current="location"]')).toHaveText('AGENTS.md');
  await selectFile(page, join(root, 'AGENTS.md'));
  await expect(page.locator('.file-details')).toHaveCount(0);
  await expect(page.locator('.inspector .inspector-more')).toBeVisible();
  await setAs(page, 'A');
  await expect(page.getByLabel('Arquivo de origem A')).toHaveValue(`${basename(root)}/AGENTS.md`);
  await expect(page.locator('.bottom-panel')).toBeVisible();
  await expect(footer.getByRole('button', { name: 'Caminho', exact: true })).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  expect(errors).toEqual([]);
});
