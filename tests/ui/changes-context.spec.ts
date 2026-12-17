import { expect, test } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { closeAllProjects, readable, sessionHeaders, toneColor, writeTree } from './helpers';

function fixture() {
  const base = mkdtempSync(join(tmpdir(), 'aae-changes-context-'));
  const first = join(base, 'primeiro');
  const second = join(base, 'segundo');
  writeTree(first, { 'AGENTS.md': '# Primeiro\n[X](x.md)\n', 'x.md': '# X\n' });
  writeTree(second, { 'AGENTS.md': '# Segundo\n' });
  return { first, second };
}

test('changes context: another open project leaves relations and observations not compared until the baseline is updated', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const { first, second } = fixture();
  const headers = await sessionHeaders(page);
  await closeAllProjects(page, headers);
  const open = async (path: string) =>
    expect((await page.request.post('/api/open', { headers, data: { path } })).status()).toBe(200);
  try {
    await open(first);
    await page.goto('/');
    const tool = page.getByRole('button', { name: 'Comparar leituras', exact: true });
    await expect(tool.locator('.dock-count')).toHaveCount(0);
    await tool.click();
    const panel = page.locator('.tool-panel');
    await expect(panel).toContainText('Nenhuma alteração.');
    await expect(page.locator('.changes-context')).toHaveCount(0);

    await open(second);
    await page.reload();
    await expect(tool.locator('.dock-count')).toHaveCount(0);
    await expect(tool).toHaveAttribute('data-action-hint', /não comparadas/);
    if ((await tool.getAttribute('aria-expanded')) !== 'true') await tool.click();
    const note = page.locator('.changes-context');
    await expect(note).toHaveText(
      'Relações e observações de primeiro não comparadas: abra os mesmos projetos na ordem da leitura salva.',
    );
    expect(await readable(note.locator('span'))).toBeGreaterThanOrEqual(4.5);
    expect(await note.evaluate((element) => getComputedStyle(element).color)).not.toBe(
      await toneColor(page, 'warning'),
    );
    await expect(panel).not.toContainText('Nenhuma alteração.');
    await expect(page.locator('.changes-section[aria-label="Relações"]')).toHaveCount(0);
    await expect(page.locator('.changes-section[aria-label="Observações"]')).toHaveCount(0);
    await expect(page.locator('.changes-section[aria-label="Arquivos"] h3')).toContainText(
      'nenhuma alteração',
    );

    await expect(page.getByRole('button', { name: 'Salvar a leitura atual' })).toBeEnabled();
    await page.getByRole('button', { name: 'Salvar a leitura atual' }).click();
    await expect(note).toHaveCount(0);
    await expect(panel).toContainText('Nenhuma alteração.');
    await expect(tool.locator('.dock-count')).toHaveCount(0);

    await page.reload();
    if ((await tool.getAttribute('aria-expanded')) !== 'true') await tool.click();
    await expect(panel).toContainText('Nenhuma alteração.');
    await expect(note).toHaveCount(0);
    expect(errors).toEqual([]);
  } finally {
    for (const path of [second, first])
      await page.request.post('/api/close', { headers, data: { path } });
  }
});

test('changes context: two projects opened in the same second still offer the baseline update', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const { first, second } = fixture();
  const headers = await sessionHeaders(page);
  await closeAllProjects(page, headers);
  try {
    for (const path of [first, second])
      expect((await page.request.post('/api/open', { headers, data: { path } })).status()).toBe(
        200,
      );
    await page.goto('/');
    const tool = page.getByRole('button', { name: 'Comparar leituras', exact: true });
    if ((await tool.getAttribute('aria-expanded')) !== 'true') await tool.click();
    await expect(page.locator('.changes-context')).toHaveCount(1);
    const adopt = page.getByRole('button', { name: 'Salvar a leitura atual' });
    await expect(adopt).toBeEnabled();
    await expect(adopt).not.toHaveAttribute('title', 'A leitura atual já está salva');
    await adopt.click();
    await expect(page.locator('.changes-context')).toHaveCount(0);
    expect(errors).toEqual([]);
  } finally {
    for (const path of [second, first])
      await page.request.post('/api/close', { headers, data: { path } });
  }
});
