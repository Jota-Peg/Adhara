import { expect, test } from '@playwright/test';
import { auditRow, auditTab, openAuditDetail, showAudit } from './audit-list';
import type { Page } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  enterProject,
  expectSummaryRow,
  fileFacts,
  openOnlyWithWorkspace,
  readable,
  scanCounts,
  writeTree,
} from './helpers';
import { runMoreAction } from './more-menu';

const files: Record<string, string> = {
  'AGENTS.md':
    '# Pacote\n[P](shared/politica.md)\n[Guia](guide.md)\nVer [[folha-c-slug]] e [[dup-slug]].\nOutra vez: [P](shared/politica.md)\n[Execução](run/saida.md)\n',
  'guide.md': '# Guia\n[P](shared/politica.md)\nVeja `unico.md`.\n',
  'shared/politica.md': '# Política\nVeja [esta política](politica.md).\n[Volta](../AGENTS.md)\n',
  'scripts/check.py': 'print("shared/politica.md")\n',
  'docs/unico.md': '---\nname: unico\n---\n# Único\n',
  'folha_c.md': '---\nname: folha-c-slug\n---\n# Folha C\n',
  'dup_a.md': '---\nname: dup-slug\n---\n# A\n',
  'dup_b.md': '---\nname: dup-slug\n---\n# B\n',
  'agent-architecture.json': JSON.stringify(
    { version: 1, scope: { version: 1, runtimeWorkspace: ['run/'] } },
    null,
    2,
  ),
};

function fixture() {
  const root = join(mkdtempSync(join(tmpdir(), 'aae-inspector-counts-')), 'pacote');
  writeTree(root, files);
  symlinkSync('guide.md', join(root, 'atalho.md'));
  return root;
}

async function search(page: Page, text: string, name: string) {
  await page.keyboard.press('Control+k');
  await page.getByLabel('Buscar arquivos').fill(text);
  await page.locator('.search-results button', { hasText: name }).first().click();
  await expect(page.locator('.inspector h2')).toHaveText(name.split('/').at(-1)!);
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem('aae-layout'))
      localStorage.setItem(
        'aae-layout',
        JSON.stringify({ inspector: true, bottom: false, bottomHeight: 420 }),
      );
  });
});

test('inspector counts distinct files and relations, keeps self-references apart and matches the map badge', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const root = fixture();
  const listing = readdirSync(root, { recursive: true }).map(String).sort();
  const model = await (await openOnlyWithWorkspace(page, root))();
  await page.goto('/');
  expect(model.nodes.some((node: any) => node.kind === 'symlink')).toBe(true);
  expect([model.stats.files, model.stats.unresolvedTargets]).toEqual([
    Object.keys(files).length,
    1,
  ]);
  expect(await scanCounts(page)).toMatchObject({
    listed: model.stats.files,
    read: model.stats.parsed,
  });
  await expectSummaryRow(page, 'references', 'unresolved', '1');
  await search(page, 'shared/politica', 'shared/politica.md');
  await page.getByRole('tab', { name: 'Relações', exact: true }).click();
  const [outgoingHeading, incomingHeading] = [
    page.locator('.relation-heading').first(),
    page.locator('.relation-heading').nth(1),
  ];
  await expect(outgoingHeading.locator('h3')).toHaveText('Para onde aponta');
  await expect(outgoingHeading.locator('.count')).toHaveText('1 destino · 1 relação');
  await expect(outgoingHeading.locator('.self-count')).toHaveText('+ 1 autorreferência');
  await expect(incomingHeading.locator('h3')).toHaveText('Quem aponta para ele');
  await expect(incomingHeading.locator('.count')).toHaveText('2 arquivos · 3 relações');
  await expect(incomingHeading.locator('.self-count')).toHaveText('+ 1 autorreferência');
  const incoming = page.locator('.relation-list').nth(1).locator('.relation-row');
  await expect(incoming).toHaveCount(3);
  await expect(incoming.filter({ hasText: 'AGENTS.md' }).locator('.relation-evidence')).toHaveCount(
    2,
  );
  await expect(incoming.last().locator('.self-mark')).toHaveText('autorreferência');
  await expect(incoming.last().locator('.relation-target')).toContainText('politica.md');
  await expect(page.locator('.relation-list').nth(1).locator('.self-mark')).toHaveCount(1);
  await expect(page.locator('.relation-scope-note')).toHaveCount(0);
  const badge = page.locator('.file-tile.focused .tile-foot > span').last();
  await expect(badge).toHaveText(/↙ 2\s*↗ 1/);
  await expect(badge).toHaveAttribute(
    'aria-label',
    'citado por 2 arquivos · aponta para 1 arquivo',
  );
  await expect(badge).toHaveAttribute('title', 'citado por 2 arquivos · aponta para 1 arquivo');
  for (const [theme, next] of [
    ['dark', 'claro'],
    ['light', 'escuro'],
  ]) {
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    for (const selector of [
      '.relation-heading .count',
      '.relation-heading .self-count',
      '.self-mark',
    ])
      expect(
        await readable(page.locator(selector).first()),
        `${selector} (${theme})`,
      ).toBeGreaterThanOrEqual(4.5);
    await page
      .locator('.inspector')
      .screenshot({ path: test.info().outputPath(`inspector-counts-${theme}.png`) });
    await runMoreAction(page, `Ativar tema ${next}`);
  }

  await page.getByLabel('Limpar busca').click();
  await search(page, 'scripts/check', 'scripts/check.py');
  await page.getByRole('tab', { name: 'Relações', exact: true }).click();
  await expect(page.locator('.relation-heading').first().locator('.count')).toHaveText(
    '0 destinos',
  );
  await expect(page.locator('.relation-list').first()).toContainText('Outro tipo (.py)');
  for (const [name, text] of Object.entries(files))
    expect(readFileSync(join(root, name), 'utf8')).toBe(text);
  expect(readdirSync(root, { recursive: true }).map(String).sort()).toEqual(listing);
  expect(errors).toEqual([]);
});

test('the Audit counts the observations of the scan and does not mention the CLI, which also counts the resolution notes', async ({
  page,
}) => {
  const root = fixture();
  const workspace = await openOnlyWithWorkspace(page, root);
  const model = await workspace();
  const cli = spawnSync('python3', ['-B', 'scripts/aae.py', 'audit', '--root', root, '--summary'], {
    encoding: 'utf8',
  });
  const total = JSON.parse(cli.stdout).summary.total;
  expect(JSON.parse(cli.stdout).summary.byCode).toMatchObject({
    'basename-resolved': 1,
    'declared-external': 1,
  });
  expect(total).toBe(model.issues.length + 2);
  await page.goto('/');
  await page.getByRole('button', { name: 'Auditoria', exact: true }).first().click();
  await expect(auditTab(page, 'Todas')).toHaveText(`Todas ${model.issues.length}`);
  const audit = page.locator('.audit-content');
  await expect(audit).not.toContainText('aae audit');
  await expect(audit).not.toContainText('CLI');
  await showAudit(page, 'Todas');
  await expect(audit).not.toContainText('aae audit');
});

test('wikilink resolved by the declared frontmatter name: label, note without guess warning, declared name and ambiguity candidates', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const root = fixture();
  const workspace = await openOnlyWithWorkspace(page, root);
  const model = await workspace();
  const edge = model.edges.find((item: any) => item.raw === 'folha-c-slug');
  expect([edge.target, edge.resolvedBy]).toEqual([join(root, 'folha_c.md'), 'frontmatter-name']);
  await page.goto('/');
  await enterProject(page);
  await page.locator('.explorer').getByTitle(join(root, 'AGENTS.md'), { exact: true }).click();
  await page.getByRole('tab', { name: 'Relações', exact: true }).click();
  const row = page
    .locator('.relation-list')
    .first()
    .locator('.relation-row', { hasText: 'folha_c.md' });
  await expect(row.locator('.resolution-mark')).toHaveText(
    '(resolvida pelo nome declarado no frontmatter)',
  );
  await row.locator('.relation-evidence').click();
  const evidenceNote = page.locator('.evidence-item .resolution-note');
  await expect(evidenceNote).toContainText('Resolvida pelo nome declarado no frontmatter.');
  await expect(evidenceNote).toContainText('identidade declarada pelo destino');
  await expect(evidenceNote).not.toContainText('Confira se é o destino pretendido');
  await page.locator('.evidence-item').getByRole('button', { name: 'folha_c.md' }).click();
  await expect(page.locator('.inspector h2')).toHaveText('folha_c.md');
  const declared = page.locator('#inspector-file-menu .menu-info', { hasText: 'Nome declarado' });
  expect(await fileFacts(page)).toContain('Nome declarado: folha-c-slug');
  for (const [theme, next] of [
    ['dark', 'claro'],
    ['light', 'escuro'],
  ]) {
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await page.locator('.inspector .inspector-more').click();
    expect(await readable(declared), theme).toBeGreaterThanOrEqual(4.5);
    await page.keyboard.press('Escape');
    await runMoreAction(page, `Ativar tema ${next}`);
  }
  await search(page, 'docs/unico', 'docs/unico.md');
  expect((await fileFacts(page)).filter((fact) => fact.startsWith('Nome declarado'))).toEqual([]);
  await page.getByLabel('Limpar busca').click();

  await page.getByRole('button', { name: 'Auditoria', exact: true }).first().click();
  await showAudit(page, 'Todas', 'ambiguous');
  const ambiguity = await openAuditDetail(auditRow(page, 'dup-slug'));
  await expect(ambiguity.locator('.diagnosis-searched')).toHaveText(
    '2 arquivos do projeto declaram name: dup-slug no frontmatter.',
  );
  await expect(ambiguity.locator('.diagnosis-candidates button')).toHaveText([
    'dup_a.md',
    'dup_b.md',
  ]);
  await ambiguity.getByRole('button', { name: 'dup_b.md' }).click();
  await expect(page.locator('.inspector h2')).toHaveText('dup_b.md');
  expect(await fileFacts(page)).toContain('Nome declarado: dup-slug');
  expect(errors).toEqual([]);
});
