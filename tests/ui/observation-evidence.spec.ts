import { expect, test } from '@playwright/test';
import { auditRow, auditRows, auditTab, openAllAuditFiles, showAudit } from './audit-list';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  closeAllProjects,
  expectSummaryRow,
  openSummary,
  readable,
  sessionHeaders,
  summaryRow,
  scanCounts,
  writeTree,
} from './helpers';
import { runMoreAction } from './more-menu';

function fixture() {
  const base = mkdtempSync(join(tmpdir(), 'aae-observation-evidence-'));
  const tree: Record<string, string> = {
    'loja/AGENTS.md':
      '# Loja\nSkill: [gerar](.claude/skills/gerar-release/SKILL.md).\nRevisão: [revisar](.claude/skills/revisar-pr/checklist.md) e [docs](docs/checklist.md).\nTermos: [glossário](glossario).\nFora: [vizinho](../vizinho/guia.md) e [outro](../vizinho/ausente.md).\nAusente: [deploy](docs/deploy.md).\nDe novo: [deploy](docs/deploy.md).\nE outra vez: [deploy](docs/deploy.md).\n',
    'loja/.claude/skills/gerar-release/SKILL.md':
      '---\nname: gerar-release\ndescription: Gera notas.\n---\n# Gerar release\n\nUse [o checklist](checklist.md) e escreva o resultado em [notas](notas.md).\n',
    'loja/.claude/skills/revisar-pr/checklist.md': '# Checklist da skill\n',
    'loja/docs/checklist.md': '# Checklist de revisão\n',
    'vizinho/guia.md': '# Guia fora do diretório aberto\n',
  };
  writeTree(base, tree);
  return join(base, 'loja');
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem('aae-layout'))
      localStorage.setItem(
        'aae-layout',
        JSON.stringify({ inspector: true, bottom: false, bottomHeight: 360 }),
      );
  });
});

test('observations: each reference of a line opens its own evidence, and the footer count opens the audit on unresolved references', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const root = fixture();
  const skill = join(root, '.claude/skills/gerar-release/SKILL.md');
  const headers = await sessionHeaders(page);
  await closeAllProjects(page, headers);
  expect((await page.request.post('/api/open', { headers, data: { path: root } })).status()).toBe(
    200,
  );
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

  expect((await scanCounts(page)).listed).toBe(4);
  await expectSummaryRow(page, 'references', 'unresolved', '5');
  await page.keyboard.press('Control+k');
  await page.getByLabel('Buscar arquivos').fill('/');
  await expect(page.locator('.search-unresolved summary')).toHaveText('5 citados não encontrados');
  await page.getByLabel('Limpar busca').click();

  await openSummary(page, 'references');
  const link = summaryRow(page, 'unresolved').getByRole('button', {
    name: 'Citados não encontrados',
  });
  await expect(link).not.toHaveAttribute('title');
  await link.click();
  await expect(auditTab(page, 'Todas')).toHaveAttribute('aria-selected', 'true');
  await expect(auditTab(page, 'Todas')).toHaveText('Todas 6');
  await expect(page.getByLabel('Tipo de observação')).toHaveValue('unresolved-targets');
  await expect(
    page.getByLabel('Tipo de observação').locator('option[value="unresolved-targets"]'),
  ).toHaveText('Referências sem destino encontrado (6)');
  await openAllAuditFiles(page);
  await expect(auditRows(page)).toHaveCount(6);
  await expect(page.locator('.audit-counting')).toHaveCount(0);
  await expect(page.locator('.unresolved-note')).toHaveCount(0);

  await auditRow(page, 'checklist.md').locator('.file-observation-line').click();
  await expect(page.locator('.inspector h2')).toHaveText('SKILL.md');
  await expect(page.locator('.inspector .inspector-head h2')).toHaveAttribute('title', skill);
  await expect(page.locator('.source-path')).toHaveCount(0);
  await expect(page.locator('.highlight-line')).toHaveAttribute('data-line', '7');
  const foot = page.locator('.inspector .inspector-band');
  const named = foot.locator('.editor-status-text .editor-motive');
  await expect(named).toContainText('checklist.md');
  await expect(named).not.toContainText('notas.md');
  await expect(foot.getByRole('button', { name: 'Limpar destaque' })).toBeVisible();
  for (const [theme, next] of [
    ['dark', 'claro'],
    ['light', 'escuro'],
  ]) {
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    for (const selector of ['.inspector .inspector-band .editor-status-text .editor-motive'])
      expect(
        await readable(page.locator(selector).first()),
        `${selector} (${theme})`,
      ).toBeGreaterThanOrEqual(4.5);
    await page.screenshot({ path: test.info().outputPath(`observation-ambiguous-${theme}.png`) });
    await runMoreAction(page, `Ativar tema ${next}`);
  }

  await auditRow(page, 'notas.md').locator('.file-observation-line').click();
  await expect(named).toContainText('notas.md');
  await expect(named).not.toContainText('checklist.md');
  await expect(page.locator('.highlight-line')).toHaveAttribute('data-line', '7');
  await page.getByRole('button', { name: 'Evidências', exact: true }).click();
  await expect(page.locator('.evidence-item')).toHaveCount(1);
  await expect(page.locator('.evidence-item')).toContainText('[notas](notas.md)');

  await auditRow(page, 'checklist.md').locator('.file-observation-line').click();
  await expect(named).toContainText('checklist.md');
  await foot.getByRole('button', { name: 'Limpar destaque' }).click();
  await expect(page.locator('.highlight-line')).toHaveCount(0);
  await expect(foot).toHaveCount(0);

  await showAudit(page, 'Problemas', 'broken');
  await expect(auditRows(page)).toHaveCount(4);
  await auditRow(page, 'docs/deploy.md').first().locator('.file-observation-line').click();
  await expect(page.locator('.inspector h2')).toHaveText('AGENTS.md');
  await expect(page.locator('.highlight-line')).toHaveAttribute('data-line', '6');
  expect(errors).toEqual([]);
  await page.request.post('/api/close', { headers, data: { path: root } });
});
