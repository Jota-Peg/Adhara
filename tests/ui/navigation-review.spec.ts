import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sessionHeaders, showFileMap } from './helpers';
import { runProjectsAction } from './more-menu';

async function fixture(page: Page, dense = false) {
  const root = mkdtempSync(join(tmpdir(), 'aae-navigation-review-'));
  mkdirSync(join(root, 'alpha'));
  mkdirSync(join(root, 'beta'));
  writeFileSync(
    join(root, 'AGENTS.md'),
    '# Parent\n[Alpha](alpha/AGENTS.md)\n[Beta](beta/CLAUDE.md)\n' +
      (dense ? Array.from({ length: 30 }, (_, i) => `[File ${i}](file-${i}.md)\n`).join('') : ''),
  );
  writeFileSync(join(root, 'alpha/AGENTS.md'), '# Alpha\n');
  writeFileSync(join(root, 'beta/CLAUDE.md'), '# Beta\n');
  if (dense)
    for (let i = 0; i < 30; i++) writeFileSync(join(root, `file-${i}.md`), `# File ${i}\n`);
  const headers = await sessionHeaders(page);
  const previous = await (await page.request.get('/api/workspace', { headers })).json();
  for (const opened of previous.roots)
    await page.request.post('/api/close', { headers, data: { path: opened.path } });
  await page.goto('/');
  await runProjectsAction(page, 'Adicionar pasta');
  await page.getByLabel('Caminho da pasta').fill(root);
  await page.getByRole('button', { name: 'Abrir esta pasta' }).click();
  await expect(page.locator('.scope-pane')).toHaveCount(1);
  const parent = page.locator(`.scope-pane[data-scope="${root}"]`);
  await expect(parent.locator('.structure-view')).toBeVisible();
  await parent.locator('.structure-open', { hasText: 'AGENTS.md' }).click();
  await showFileMap(page);
  await expect(parent.locator('.file-tile.focused')).toContainText('AGENTS.md');
  return { root, parent };
}

const choose = (page: Page, path: string) =>
  page.locator('.explorer').getByTitle(path, { exact: true }).click();

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem('aae-layout'))
      localStorage.setItem('aae-layout', JSON.stringify({ inspector: true, bottom: false }));
  });
});

test('navigation review: folders with their own entry keep the selection in the view of the project', async ({
  page,
}) => {
  const { root, parent } = await fixture(page);
  for (const name of ['alpha', 'beta']) {
    await choose(page, join(root, name));
    await expect(page.locator('.scope-pane')).toHaveCount(1);
    await expect(parent).toBeVisible();
  }
  await choose(page, join(root, 'AGENTS.md'));
  await expect(page.locator('.scope-pane')).toHaveCount(1);
  await expect(page.locator('.inspector .inspector-head h2')).toHaveAttribute(
    'title',
    join(root, 'AGENTS.md'),
  );
});

test('navigation review: closing Caminho after a trace gives the view back, and reopening it the trace', async ({
  page,
}) => {
  const { root, parent } = await fixture(page);
  await page.getByRole('button', { name: 'Caminho', exact: true }).click();
  await page.getByLabel('Arquivo de origem A').fill(join(root, 'AGENTS.md'));
  await page.getByLabel('Arquivo de destino B').fill(join(root, 'alpha/AGENTS.md'));
  await page.getByRole('button', { name: 'Traçar', exact: true }).click();
  await expect(page.locator('.trace-summary')).toContainText('1 passo');
  await expect(page.getByRole('region', { name: 'Caminho', exact: true })).toBeVisible();
  await expect(parent).toHaveCount(0);
  await page.getByRole('button', { name: 'Caminho', exact: true }).click();
  await expect(parent).toBeVisible();
  await expect(parent.locator('.file-tile.focused')).toContainText('AGENTS.md');
  await page.getByRole('button', { name: 'Caminho', exact: true }).click();
  await expect(page.locator('.trace-summary')).toContainText('1 passo');
});

test('navigation review: a dense map discloses omitted relations', async ({ page }) => {
  const { root, parent } = await fixture(page, true);
  await expect
    .poll(() =>
      parent
        .locator('.file-tile.focused')
        .evaluate((element) => element.getBoundingClientRect().width),
    )
    .toBeGreaterThanOrEqual(180);
  await expect(parent.locator('.file-tile.focused')).toBeInViewport({ ratio: 0.9 });
  await choose(page, join(root, 'alpha'));
  await choose(page, join(root, 'AGENTS.md'));
  const counter = parent.locator('.map-notes > span');
  await expect(counter).toHaveText('+9 no inspetor');
  await expect(counter).toBeVisible();
  await expect(counter).toHaveAttribute(
    'title',
    '+9 fora do mapa: relações do arquivo no inspetor',
  );
});
