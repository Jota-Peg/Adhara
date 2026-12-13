import { expect, test } from '@playwright/test';
import { auditRow, openAuditDetail, showAudit } from './audit-list';
import type { Locator } from '@playwright/test';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openObservations, openOnly, selectFile, writeTree } from './helpers';

const many = Array.from({ length: 11 }, (_, index) => `[f${index}](falta-${index}.md)`).join('\n');
const tree: Record<string, string> = {
  'AGENTS.md':
    '# Projeto\n[Muitas](docs/muitas.md)\n[Nomes](docs/nomes.md)\n[Linhas](docs/linhas.md)\n[Limpo](docs/limpo.md)\n[Só nomes](docs/so-info.md)\n[Grande](docs/grande.md)\n',
  'docs/muitas.md': `# Muitas ausências\n${many}\n`,
  'docs/nomes.md': '# Nomes\nVeja `alvo.md` e [[ident]].\n',
  'docs/linhas.md': '# Endereços\nVeja `dup.md:41`.\nE `nome-ausente.md:41`.\nE `./nada.md`.\n',
  'docs/limpo.md': '# Limpo\n[Volta](../AGENTS.md)\n',
  'docs/so-info.md': '# Só informativos\nSaída em `relatorio-final.md`.\n',
  'docs/grande.md': `# Grande\n${'texto de enchimento '.repeat(60000)}\n`,
  'a/dup.md': '# A\n',
  'b/dup.md': '# B\n',
};
for (let index = 0; index < 25; index++) {
  tree[`alvos/p${String(index).padStart(2, '0')}/alvo.md`] = '# Alvo\n';
  tree[`idents/i${String(index).padStart(2, '0')}.md`] = '---\nname: ident\n---\n# Ident\n';
}

function fixture() {
  const root = join(mkdtempSync(join(tmpdir(), 'aae-inspector-observations-')), 'projeto');
  writeTree(root, tree);
  return root;
}

const occurrence = (block: Locator, target: string) =>
  block.locator('.file-observation', {
    has: block.page().locator('.file-observation-target', {
      hasText: new RegExp(`^${target.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`),
    }),
  });
const group = (block: Locator, title: string) =>
  block.locator('.observation-group', {
    has: block.page().locator('.observation-group-head strong', { hasText: title }),
  });

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem('aae-layout'))
      localStorage.setItem(
        'aae-layout',
        JSON.stringify({ inspector: true, bottom: false, bottomHeight: 420 }),
      );
  });
});

test('inspector observations: eight per group with "Mostrar mais", the total in the group, marking from the inspector, and no generic advice', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const root = fixture();
  const close = await openOnly(page, [root]);
  await page.goto('/');
  const count = page.locator('.inspector .observations-open');
  const block = page.locator('.inspector .observations-popover');

  await selectFile(page, join(root, 'docs/limpo.md'));
  await expect(count).toHaveCount(0);

  await selectFile(page, join(root, 'docs/muitas.md'));
  await expect(count).toHaveText('11 problemas');
  await openObservations(page);
  const missing = group(block, 'Referência ausente');
  await expect(missing.locator('.observation-group-count')).toHaveText('· 11');
  await expect(missing.locator('.observation-group-meaning')).toHaveCount(0);
  await expect(missing.locator('.observation-group-head strong')).toHaveAttribute(
    'title',
    /^O arquivo citado não existe/,
  );
  const rows = missing.locator('.file-observation-row');
  await expect(rows).toHaveCount(8);
  await expect(rows.first()).toHaveText(/^L2\s*falta-0\.md$/);
  await expect(rows.last()).toHaveText(/^L9\s*falta-7\.md$/);
  const more = missing.getByRole('button', { name: /^Mostrar mais/ });
  await expect(more).toHaveText('Mostrar mais 3 · faltam 3');
  await more.click();
  await expect(rows).toHaveCount(11);
  await expect(rows.last()).toHaveText(/^L12\s*falta-10\.md$/);
  await expect(more).toHaveCount(0);
  await expect(block).not.toContainText('A Auditoria lista todas');

  const last = missing.locator('.file-observation', { hasText: 'falta-10.md' });
  await last.locator('.file-observation-open').click();
  await last.getByRole('button', { name: /^Marcar como esperada:/ }).click();
  await last.getByLabel('Motivo (opcional)').fill('Gerado na execução');
  await last.getByRole('button', { name: 'Marcar como esperada', exact: true }).click();
  await expect(missing.locator('.observation-group-count')).toHaveText('· 10');
  await expect(missing.locator('.file-observation', { hasText: 'falta-10.md' })).toHaveCount(0);
  await expect(count).toHaveText('10 problemas');
  await expect(block.locator('.observation-group.expected .expected-note')).toContainText(
    'Gerado na execução',
  );
  await block.getByRole('button', { name: /^Desmarcar:/ }).click();
  await expect(missing.locator('.observation-group-count')).toHaveText('· 11');

  const first = missing.locator('.file-observation').first();
  await first.locator('.file-observation-open').click();
  await expect(first.locator('.diagnosis-scope')).toHaveCount(0);
  await first.getByRole('button', { name: 'Declarar no projeto…' }).click();
  await expect(first.locator('.diagnosis-scope .scope-choice')).toBeVisible();

  await page.getByRole('button', { name: 'Auditoria', exact: true }).first().click();
  await showAudit(page, 'Problemas');
  await openAuditDetail(auditRow(page, 'falta-0.md'));
  await expect(page.locator('.audit-observations .diagnosis')).toHaveCount(1);
  for (const label of [
    'Por que importa',
    'O que fazer',
    'O que significa',
    'Tipo de citação',
    'Onde procurou',
  ])
    await expect(page.getByText(label, { exact: true })).toHaveCount(0);
  expect(errors).toEqual([]);
  await close();
});

test('inspector observations: candidates counted by the total, line addresses and ./ mentions searched where the reader looks, informative-only files collapsed', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const root = fixture();
  const close = await openOnly(page, [root]);
  await page.goto('/');
  const count = page.locator('.inspector .observations-open');
  const block = page.locator('.inspector .observations-popover');

  await selectFile(page, join(root, 'docs/nomes.md'));
  await openObservations(page);
  const names = group(block, 'Nome com vários arquivos possíveis');
  await expect(names.locator('.observation-group-count')).toHaveText('· 2');
  await names.locator('.observation-group-head').click();
  const alvo = occurrence(names, 'alvo.md');
  await alvo.locator('.file-observation-open').click();
  await expect(alvo.locator('.diagnosis-searched')).toContainText(
    '25 arquivos do projeto correspondem ao que está escrito',
  );
  await expect(alvo.locator('.diagnosis-candidates-count')).toHaveText('20 de 25 candidatos:');
  await expect(alvo.locator('.diagnosis-candidates li')).toHaveCount(20);
  const ident = occurrence(names, 'ident');
  await ident.locator('.file-observation-open').click();
  await expect(ident.locator('.diagnosis-searched')).toHaveText(
    '25 arquivos do projeto correspondem a esse nome; os 20 listados declaram name: ident no frontmatter.',
  );
  await expect(ident.locator('.diagnosis-candidates-count')).toHaveText('20 de 25 candidatos:');
  await page.getByRole('button', { name: 'Auditoria', exact: true }).first().click();
  await showAudit(page, 'Todas', 'ambiguous');
  const audited = await openAuditDetail(auditRow(page, 'alvo.md'));
  await expect(audited.locator('.diagnosis-searched')).toContainText(
    '25 arquivos do projeto correspondem ao que está escrito',
  );
  await expect(audited.locator('.diagnosis-candidates-count')).toHaveText('20 de 25 candidatos:');
  const dupLine = await openAuditDetail(auditRow(page, 'dup.md:41'));
  await expect(dupLine.locator('.diagnosis-candidates li')).toHaveCount(2);
  await expect(dupLine.locator('.diagnosis-candidates-count')).toHaveCount(0);
  await page.getByRole('button', { name: 'Auditoria', exact: true }).first().click();

  await selectFile(page, join(root, 'docs/linhas.md'));
  await openObservations(page);
  await expect(block.locator('.observation-group-head strong')).toHaveText([
    'Referência ausente',
    'Nome com vários arquivos possíveis',
    'Nome citado sem arquivo',
  ]);
  await expect(block.locator('.observation-group-head[aria-expanded="true"] strong')).toHaveText([
    'Referência ausente',
  ]);
  const dup = occurrence(block, 'dup.md:41');
  await expect(dup).toHaveCount(0);
  await group(block, 'Nome com vários').locator('.observation-group-head').click();
  await dup.locator('.file-observation-open').click();
  await expect(dup.locator('.diagnosis-searched')).toContainText(
    'Não existe em docs/dup.md (a partir da pasta deste arquivo)',
  );
  await expect(dup.locator('.diagnosis-searched')).not.toContainText(':41');
  const named = occurrence(block, 'nome-ausente.md:41');
  await group(block, 'Nome citado sem arquivo').locator('.observation-group-head').click();
  await named.locator('.file-observation-open').click();
  await expect(named.locator('.diagnosis-searched')).toContainText(
    'Procurou em docs/nome-ausente.md a partir da pasta deste arquivo',
  );
  await expect(named.locator('.diagnosis-searched')).not.toContainText(':41');
  const dot = occurrence(block, './nada.md');
  await dot.locator('.file-observation-open').click();
  await expect(dot.locator('.diagnosis-searched')).toHaveText(
    'Procurou em docs/nada.md (a partir da pasta deste arquivo) e em nada.md (a partir do projeto aberto).',
  );

  await selectFile(page, join(root, 'docs/so-info.md'));
  await expect(count).toHaveText('1 informativo');
  await expect(count.locator('svg')).toHaveCount(0);
  await expect(count.locator('.tone-problem, .tone-warning')).toHaveCount(0);
  await openObservations(page);
  await expect(block.locator('.observation-group-head')).toHaveAttribute('aria-expanded', 'false');
  await expect(block.locator('.file-observation')).toHaveCount(0);
  await expect(block.locator('.tone-problem, .tone-warning')).toHaveCount(0);
  await expect(block.locator('.observation-group-head svg')).toHaveCount(1);
  await count.click();
  await expect(block).toBeHidden();

  const head = page.locator('.inspector .inspector-head');
  const name = head.locator('h2');
  await expect(name).toHaveAttribute('title', join(root, 'docs/so-info.md'));
  expect((await head.boundingBox())!.height).toBe(36);
  await head.locator('.inspector-more').click();
  await expect(page.getByRole('menuitem', { name: /^Copiar caminho/ })).toContainText(
    join(root, 'docs/so-info.md'),
  );
  await page.keyboard.press('Escape');
  await expect(page.locator('.inspector .file-details')).toHaveCount(0);
  await expect(page.locator('.inspector .source-path')).toHaveCount(0);
  await expect(head.locator('.type-label')).toHaveCount(0);
  await selectFile(page, join(root, 'docs/grande.md'));
  await expect(head.locator('.inspector-read.tone-warning')).toHaveCount(0);
  await expect(head.locator('.inspector-meta')).toContainText('prévia limitada a 1 MiB');
  await openObservations(page);
  await expect(block.locator('.observation-group-head strong')).toHaveText(['Limite de leitura']);
  for (const [name, text] of Object.entries(tree))
    expect(readFileSync(join(root, name), 'utf8')).toBe(text);
  expect(errors).toEqual([]);
  await close();
});
