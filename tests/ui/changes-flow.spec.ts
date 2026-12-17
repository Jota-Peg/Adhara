import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { closeAllProjects, readable, sessionHeaders, toneColor } from './helpers';
import { runMoreAction } from './more-menu';

const files: Record<string, string> = {
  'AGENTS.md': '# Pacote\n[Contrato](contrato.md)\n[Novo](novo.md)\n[Apagar](apagar.md)\n',
  'contrato.md': '# Contrato\n',
  'apagar.md': '# Apagar\n',
};

function fixture() {
  const root = join(mkdtempSync(join(tmpdir(), 'aae-changes-flow-')), 'pacote');
  mkdirSync(root, { recursive: true });
  for (const [name, text] of Object.entries(files)) writeFileSync(join(root, name), text);
  return root;
}

async function openOnly(page: Page, root: string) {
  const headers = await sessionHeaders(page);
  await closeAllProjects(page, headers);
  expect((await page.request.post('/api/open', { headers, data: { path: root } })).status()).toBe(
    200,
  );
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem('aae-layout'))
      localStorage.setItem(
        'aae-layout',
        JSON.stringify({ inspector: false, bottom: false, bottomHeight: 470 }),
      );
  });
});

test('changes flow: edits outside, the panel asks for a reading, "Reler" shows the three file changes and their observations, adopting empties it', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const root = fixture();
  try {
    await openOnly(page, root);
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    const top = page.getByRole('button', { name: 'Reler projetos', exact: true });
    await expect(top.locator('svg')).toBeVisible();
    await top.hover();
    await expect(page.getByRole('tooltip')).toHaveText('Reler projetos');

    writeFileSync(join(root, 'contrato.md'), '# Contrato\nNova cláusula.\n');
    writeFileSync(join(root, 'novo.md'), '# Novo\n');
    rmSync(join(root, 'apagar.md'));

    await page.getByRole('button', { name: 'Comparar leituras', exact: true }).click();
    const empty = page.locator('.changes-empty');
    await expect(empty).toHaveText('Nenhuma alteração.');
    await expect(empty.locator('svg')).toHaveCount(0);
    await expect(page.locator('.changes-times')).toContainText('Leitura atual:');
    await expect(page.locator('.tool-panel').getByRole('button', { name: /^Reler/ })).toHaveCount(
      0,
    );
    await expect(page.locator('.changes-content > .audit-note')).toHaveCount(0);
    await expect(page.locator('.changes-content details')).toHaveCount(0);
    for (const [theme, next] of [
      ['dark', 'claro'],
      ['light', 'escuro'],
    ]) {
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      for (const selector of ['.changes-adopt', '.changes-empty span', '.reread-button'])
        expect(
          await readable(page.locator(selector).first()),
          `${selector} (${theme})`,
        ).toBeGreaterThanOrEqual(4.5);
      await page
        .locator('.tool-panel')
        .screenshot({ path: test.info().outputPath(`changes-needs-reading-${theme}.png`) });
      await runMoreAction(page, `Ativar tema ${next}`);
    }

    const reading = page.waitForResponse((response) => response.url().endsWith('/api/refresh'));
    await top.click();
    expect((await reading).status()).toBe(200);
    await expect(top).toBeEnabled();
    await expect(page.locator('.change-notice')).toHaveCount(0);
    await expect(empty).toHaveCount(0);

    const changed = page.locator('.changes-section[aria-label="Arquivos"] .change-row');
    await expect(changed).toHaveText([
      /alterado.*contrato\.md/,
      /adicionado.*novo\.md/,
      /removido.*apagar\.md/,
    ]);
    await expect(page.locator('.changes-section[aria-label="Arquivos"] h3')).toContainText(
      '1 alterado · 1 adicionado · 1 removido',
    );
    const observations = page.locator('.changes-section[aria-label="Observações"] .change-row');
    await expect(observations).toHaveCount(2);
    const fresh = observations.filter({ has: page.locator('.change-tag.added') });
    const resolved = observations.filter({ has: page.locator('.change-tag.removed') });
    await expect(fresh).toContainText('apagar.md');
    await expect(fresh).not.toContainText('Destino não encontrado');
    await expect(resolved).toContainText('novo.md');
    const color = (locator: import('@playwright/test').Locator) =>
      locator.first().evaluate((element) => getComputedStyle(element).color);
    const fileSection = page.locator('.changes-section[aria-label="Arquivos"]');
    const text = await page.evaluate(() => getComputedStyle(document.body).color);
    for (const word of [fresh.locator('.change-tag'), fileSection.locator('.change-tag.removed')]) {
      expect(await color(word)).toBe(text);
      expect(await color(word)).not.toBe(await toneColor(page, 'warning'));
    }
    expect(await color(resolved.locator('.change-tag'))).toBe(
      await color(fileSection.locator('.change-tag.added')),
    );
    await expect(fresh.locator('.change-code')).toHaveText('Referência ausente');
    await expect(fresh.locator('.change-code')).toHaveAttribute('title', 'Problema');
    await expect(page.locator('.changes-section[aria-label="Observações"]')).not.toContainText(
      'broken',
    );
    await expect(
      page.getByRole('button', { name: 'Comparar leituras', exact: true }).locator('.dock-count'),
    ).toHaveText('3');
    await expect(page.getByRole('button', { name: 'Salvar a leitura atual' })).toBeEnabled();
    for (const [theme, next] of [
      ['dark', 'claro'],
      ['light', 'escuro'],
    ]) {
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      expect(
        await readable(page.locator('.change-code').first()),
        `.change-code (${theme})`,
      ).toBeGreaterThanOrEqual(4.5);
      await page
        .locator('.tool-panel')
        .screenshot({ path: test.info().outputPath(`changes-flow-${theme}.png`) });
      await runMoreAction(page, `Ativar tema ${next}`);
    }

    await fresh.click();
    await expect(page.locator('.inspector h2')).toHaveText('AGENTS.md');
    await expect(page.locator('.highlight-line')).toContainText('[Apagar](apagar.md)');

    await page.getByRole('button', { name: 'Salvar a leitura atual' }).click();
    await expect(empty).toHaveText('Nenhuma alteração.');
    await expect(page.locator('.tool-panel')).not.toContainText(/Leitura de .+ salva\./);
    await expect(page.locator('.changes-section')).toHaveCount(0);
    await expect(
      page.getByRole('button', { name: 'Comparar leituras', exact: true }).locator('.dock-count'),
    ).toHaveCount(0);
    expect(readFileSync(join(root, 'contrato.md'), 'utf8')).toBe('# Contrato\nNova cláusula.\n');
    expect(readFileSync(join(root, 'AGENTS.md'), 'utf8')).toBe(files['AGENTS.md']);
    expect(errors).toEqual([]);
  } finally {
    await page.request.post('/api/close', {
      headers: await sessionHeaders(page),
      data: { path: root },
    });
  }
});
