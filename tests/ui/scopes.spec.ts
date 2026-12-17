import { expect, test } from '@playwright/test';
import type { Locator } from '@playwright/test';
import { mkdtempSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sessionHeaders, showFileMap } from './helpers';
import { runMoreAction, runProjectsAction } from './more-menu';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem('aae-layout'))
      localStorage.setItem('aae-layout', JSON.stringify({ inspector: true, bottom: false }));
  });
});

test('a folder with its own entry opens in the same view, with paths, history and compact navigation; no action opens a view of its own', async ({
  page,
}) => {
  const base = mkdtempSync(join(tmpdir(), 'aae-scopes-'));
  const root = join(base, 'parent');
  const child = join(root, 'research');
  mkdirSync(join(child, 'notes'), { recursive: true });
  writeFileSync(join(root, 'AGENTS.md'), '# Parent\n[Child context](research/context.md)\n');
  writeFileSync(join(child, 'CLAUDE.md'), '# Child\n[Context](context.md)\n');
  writeFileSync(join(child, 'context.md'), '# Context\n[Deep file](notes/details.md)\n');
  writeFileSync(join(child, 'notes/details.md'), '# Details\n');
  const before = readFileSync(join(root, 'AGENTS.md'), 'utf8');
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const headers = await sessionHeaders(page);
  const previous = await (await page.request.get('/api/workspace', { headers })).json();
  for (const opened of previous.roots)
    await page.request.post('/api/close', { data: { path: opened.path }, headers });
  await page.goto('/');
  await runProjectsAction(page, 'Adicionar pasta');
  await page.getByLabel('Caminho da pasta').fill(root);
  await page.getByRole('button', { name: 'Abrir esta pasta' }).click();
  const parentPane = page.getByRole('region', {
    name: `Painel da pasta ${root.split('/').at(-1)}`,
    exact: true,
  });
  await expect(parentPane).toBeVisible();
  const location = page.locator('.breadcrumbs [aria-current="location"]');
  await expect(parentPane.locator('.scope-header')).toHaveCount(0);
  await expect(location).toHaveText('parent');
  await parentPane.locator('.structure-open', { hasText: 'AGENTS.md' }).click();
  await expect(location).toHaveText('AGENTS.md');
  await showFileMap(page);
  await parentPane.locator('.react-flow__node-file').filter({ hasText: 'context.md' }).click();
  await expect(location).toHaveText('context.md');
  await expect(page.locator('.scope-pane')).toHaveCount(1);
  await expect(parentPane.locator('.file-tile.focused')).toContainText('context.md');
  await expect(
    parentPane.locator('.react-flow__node-file').filter({ hasText: 'CLAUDE.md' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Voltar seleção' }).click();
  await expect(location).toHaveText('AGENTS.md');
  await expect(page.locator('.scope-pane')).toHaveCount(1);
  await page.getByRole('button', { name: 'Recolher pasta research', exact: true }).click();
  await page.getByRole('button', { name: 'Expandir pasta research', exact: true }).click();
  await expect(page.locator('.inspector h2')).toHaveText('AGENTS.md');
  await page
    .locator('.tree-item')
    .filter({ hasText: /^research$/ })
    .click();
  await expect(location).toHaveText('research');
  await expect(page.locator('.scope-pane')).toHaveCount(1);
  await expect(page.getByText(/Aberta automaticamente/)).toHaveCount(0);
  await expect(
    page
      .locator('.tree-item')
      .filter({ hasText: /^research$/ })
      .locator('small'),
  ).toHaveCount(0);
  await expect(page.locator('.inspector h2')).toHaveText('research');
  await expect(
    page.locator('.inspector').getByRole('button', { name: /ao lado|vista/i }),
  ).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath('folder-with-own-entry.png') });
  await page
    .locator('.tree-item')
    .filter({ hasText: /^context.md$/ })
    .click();
  await expect(page.locator('.inspector h2')).toHaveText('context.md');
  await expect(location).toHaveText('context.md');
  await expect(page.locator('.scope-pane')).toHaveCount(1);
  await expect(
    page
      .getByRole('navigation', { name: 'Localização' })
      .getByRole('button', { name: 'research', exact: true }),
  ).toHaveAttribute('title', child);
  await page.getByRole('button', { name: 'Voltar seleção' }).click();
  await expect(page.locator('.inspector h2')).toHaveText('research');
  await page.getByRole('button', { name: 'Voltar seleção' }).click();
  await expect(page.locator('.scope-pane')).toHaveCount(1);
  await page.getByRole('button', { name: 'Avançar seleção' }).click();
  await expect(location).toHaveText('research');
  await expect(page.locator('.scope-pane')).toHaveCount(1);
  await runMoreAction(page, 'Ativar tema claro');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await runMoreAction(page, 'Ativar tema escuro');
  await page.setViewportSize({ width: 749, height: 396 });
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          document.documentElement.scrollWidth <= innerWidth &&
          document.documentElement.scrollHeight <= innerHeight,
      ),
    )
    .toBe(true);
  const mode = page.locator('#top-view-mode');
  await expect(mode.getByRole('button', { name: 'Mapa de parent', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(parentPane.locator('.file-tile.entry').first()).toBeInViewport({ ratio: 0.6 });
  await mode.getByRole('button', { name: 'Estrutura de parent', exact: true }).click();
  await expect(parentPane.locator('.structure-row.kind-entry').first()).toBeInViewport({
    ratio: 0.6,
  });
  await mode.getByRole('button', { name: 'Mapa de parent', exact: true }).click();
  await expect(parentPane.locator('.file-tile.entry').first()).toBeInViewport({ ratio: 0.6 });
  await page.screenshot({ path: test.info().outputPath('folder-with-own-entry-compact.png') });
  await page.setViewportSize({ width: 1536, height: 960 });
  const tiles = (pane: Locator) =>
    pane
      .locator('.react-flow__node-file strong')
      .evaluateAll((names) => names.map((name) => name.getAttribute('title')).sort());
  const mapOfContext = async () => {
    await page
      .locator('.tree-item')
      .filter({ hasText: /^context.md$/ })
      .click();
    const toggle = mode.getByRole('button', { name: 'Mapa de parent', exact: true });
    if ((await toggle.getAttribute('aria-pressed')) !== 'true') await toggle.click();
    const marked = parentPane.locator('.folder-map .file-tile.item-tile.focused');
    if (await marked.count()) await marked.click();
    await expect(parentPane.locator('.folder-map')).toHaveCount(0);
    await expect(parentPane.locator('.file-tile.focused strong')).toHaveAttribute(
      'title',
      join(child, 'context.md'),
    );
    return tiles(parentPane);
  };
  const without = [
    join(root, 'AGENTS.md'),
    join(child, 'context.md'),
    join(child, 'notes/details.md'),
  ].sort();
  expect(await mapOfContext()).toEqual([...without, join(child, 'CLAUDE.md')].sort());
  const reread = async () => {
    const done = page.waitForResponse((response) => response.url().endsWith('/api/refresh'));
    await page.getByRole('button', { name: 'Reler projetos', exact: true }).click();
    await done;
    await expect(page.getByRole('button', { name: 'Reler projetos', exact: true })).toBeEnabled();
  };
  unlinkSync(join(child, 'CLAUDE.md'));
  await reread();
  await expect(page.locator('.tree-item').filter({ hasText: /^research$/ })).toBeVisible();
  await expect(page.locator('.scope-pane')).toHaveCount(1);
  expect(await mapOfContext()).toEqual(without);
  writeFileSync(join(child, 'CLAUDE.md'), '# Restored child entry\n[Context](context.md)\n');
  await reread();
  await expect(page.locator('.tree-item').filter({ hasText: /^research$/ })).toBeVisible();
  expect(await mapOfContext()).toEqual([...without, join(child, 'CLAUDE.md')].sort());
  await expect(page.locator('.scope-pane')).toHaveCount(1);
  expect(readFileSync(join(root, 'AGENTS.md'), 'utf8')).toBe(before);
  expect(errors).toEqual([]);
});
