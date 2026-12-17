import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdtempSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { auditTab } from './audit-list';
import { pickFile, still } from './edit-helpers';
import {
  ALERT_ICONS,
  closeSummary,
  colorOf,
  enterProject,
  folderSummary,
  newProfile,
  openOnly,
  openSummary,
  partialStatus,
  readable,
  scanCounts,
  sessionHeaders,
  showMap,
  summaryContent,
  summaryRow,
  summaryTool,
  summaryTotal,
  toneColor,
  writeTree,
} from './helpers';

function lab() {
  const { lab } = JSON.parse(
    execFileSync(
      'python3',
      [
        'tests/create_audit_lab.py',
        '--destination',
        join(mkdtempSync(join(tmpdir(), 'aae-status-lab-')), 'lab'),
      ],
      { encoding: 'utf8' },
    ),
  );
  return [join(lab, 'aurora'), join(lab, 'compartilhado'), join(lab, 'sem-entrada')];
}

function whole() {
  const root = join(mkdtempSync(join(tmpdir(), 'aae-status-')), 'inteiro');
  writeTree(root, {
    'AGENTS.md': '# Entrada\n[Nota](nota.md)\n[Falta](falta.md)\n',
    'nota.md': '# Nota\n',
  });
  return root;
}

function linked() {
  const root = join(mkdtempSync(join(tmpdir(), 'aae-status-link-')), 'vinculos');
  writeTree(root, { 'AGENTS.md': '# Entrada\n[B](docs/b.md)\n', 'docs/b.md': '# B\n' });
  symlinkSync('b.md', join(root, 'docs', 'atalho.md'));
  return root;
}

function overCap(large = false) {
  const root = join(mkdtempSync(join(tmpdir(), 'aae-status-cap-')), 'teto');
  const many = '[t](t.md)\n'.repeat(60000);
  writeTree(root, {
    'AGENTS.md': '# Entrada\n[A](docs/a.md)\n[B](docs/b.md)\n',
    'docs/t.md': '# t\n',
    'docs/a.md': many,
    'docs/b.md': many,
    ...(large ? { 'docs/grande.md': `# G\n${'x'.repeat(1_100_000)}\n` } : {}),
  });
  return root;
}

async function workspace(page: Page) {
  const headers = await sessionHeaders(page);
  return await (await page.request.get('/api/workspace', { headers })).json();
}

const textSizes = (scope: Locator) =>
  scope.evaluate((root) => {
    const sizes: number[] = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode())
      if (node.textContent?.trim())
        sizes.push(parseFloat(getComputedStyle(node.parentElement!).fontSize));
    return sizes;
  });

const rowKeys = (page: Page) =>
  page
    .locator('.summary-tabpanel [data-row]')
    .evaluateAll((rows) => rows.map((row) => row.getAttribute('data-row')));
const rowNumber = async (page: Page, key: string) => {
  const number = summaryRow(page, key).locator('.summary-number');
  return (await number.count()) ? Number((await number.textContent())!.replace(/\D/g, '')) : 0;
};

test('Summary: the lab (a partial scan) has "Leitura parcial" in the bar, and the Scan tab adds up to the files listed, each number once, with its base', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const close = await openOnly(page, lab());
  await page.goto('/');
  const model = await workspace(page);
  const files = model.stats.files;

  const partial = partialStatus(page);
  await expect(partial).toHaveText('Leitura parcial');
  expect(await colorOf(partial)).toBe(await toneColor(page, 'warning'));
  const bar = page.locator('.app-footer');
  await expect(bar.locator('.status-bar')).not.toContainText(/\d/);
  await expect(bar.locator('.tool-scope')).toHaveText('Todos os projetos');
  for (const gone of [
    'Pronto',
    'Somente leitura',
    /\d[\d.]* projetos/,
    'relações',
    'citados',
    'lidos',
  ])
    await expect(bar).not.toContainText(gone);
  await expect(bar.getByRole('button', { name: 'Estado', exact: true })).toHaveCount(0);
  const tool = summaryTool(page);
  await expect(tool).toHaveAccessibleName('Resumo');
  await expect(page.locator('.app-header [data-tour="status"]')).toHaveCount(1);
  await expect(bar.getByRole('button', { name: 'Resumo', exact: true })).toHaveCount(0);

  await partial.click();
  const cut = page.getByRole('dialog', { name: 'Resumo · aurora' });
  await expect(cut).toBeVisible();
  await expect(cut.getByRole('tab', { name: 'Leitura', exact: true })).toBeFocused();
  await expect(cut.getByLabel('Projeto do resumo')).toHaveValue(
    model.roots.find((root: { name: string }) => root.name === 'aurora').path,
  );
  await expect(summaryRow(page, 'limit').locator('.summary-number')).toHaveText('1');
  await expect(summaryRow(page, 'unreadable').locator('.summary-number')).toHaveText('1');
  await cut.getByLabel('Projeto do resumo').selectOption('');
  const panel = page.getByRole('dialog', { name: 'Resumo · todos os projetos' });
  await expect(panel).toBeVisible();
  const scanTab = panel.getByRole('tab', { name: 'Leitura', exact: true });
  await expect(scanTab).toHaveAttribute('aria-selected', 'true');
  await scanTab.focus();
  await expect(tool).toHaveAttribute('aria-expanded', 'true');
  await expect(panel.getByRole('tab')).toHaveText(['Leitura', 'Referências']);
  await expect(panel.getByLabel('Projeto do resumo')).toHaveValue('');
  await expect(panel.locator('.summary-popover-title')).toHaveText('Resumo');
  await expect(panel.locator('.summary-meta')).toHaveText(/^Leitura de hoje, \d{2}:\d{2}$/);
  await expect(panel.locator('.summary-heading')).toHaveText([`Arquivos listados${files}`]);
  expect(await rowKeys(page)).toEqual(['read', 'limit', 'unreadable', 'symlinks']);
  const counted = (predicate: (node: Record<string, string>) => boolean) =>
    model.nodes.filter(
      (node: Record<string, string>) =>
        !['directory', 'unresolved', 'symlink'].includes(node.kind) && predicate(node),
    ).length;
  expect(await rowNumber(page, 'read')).toBe(model.stats.parsed);
  expect(await rowNumber(page, 'limit')).toBe(
    counted((node) => ['size', 'budget'].includes(node.skippedBy)),
  );
  expect(await rowNumber(page, 'unreadable')).toBe(
    counted((node) => node.skippedBy === 'unreadable'),
  );
  expect(await rowNumber(page, 'symlinks')).toBe(
    model.nodes.filter((node: { kind: string }) => node.kind === 'symlink').length,
  );
  expect(
    (await rowNumber(page, 'read')) +
      (await rowNumber(page, 'other')) +
      (await rowNumber(page, 'limit')) +
      (await rowNumber(page, 'unreadable')),
  ).toBe(files);
  await expect(panel.locator('.summary-row .summary-name')).toHaveText([
    'Lidos em busca de referências',
    'Não lidos',
    'Falhas de leitura',
    'Links simbólicos',
  ]);
  const details = await panel.locator('.summary-row > .summary-detail').allTextContents();
  expect(details[0]).toBe('.md .markdown .mdc .txt .json .yaml .yml .toml');
  expect(await rowNumber(page, 'other')).toBe(0);
  expect(details.slice(1)).toEqual(['acima do limite de tamanho', '', '']);
  const warning = await toneColor(page, 'warning');
  for (const key of ['limit', 'unreadable'])
    expect(await colorOf(summaryRow(page, key).locator('.summary-number'))).toBe(warning);
  for (const key of ['read', 'symlinks'])
    expect(await colorOf(summaryRow(page, key).locator('.summary-number'))).not.toBe(warning);
  expect(await colorOf(summaryTotal(page, 'files'))).not.toBe(warning);
  const links = panel.locator('.summary-tabpanel').getByRole('button');
  await expect(links).toHaveText(['Não lidos', 'Falhas de leitura']);
  for (const link of await links.all()) {
    expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(24);
    expect(await link.evaluate((item) => getComputedStyle(item).textDecorationLine)).toBe(
      'underline',
    );
  }
  await expect(panel.locator(ALERT_ICONS)).toHaveCount(0);
  await expect(panel.locator('.summary-tabpanel svg')).toHaveCount(0);
  expect(Math.min(...(await textSizes(panel)))).toBeGreaterThanOrEqual(11);
  expect(Math.min(...(await textSizes(page.locator('.app-footer'))))).toBeGreaterThanOrEqual(11);
  const rights = await panel
    .locator('.summary-tabpanel .summary-number')
    .evaluateAll((items) => items.map((item) => Math.round(item.getBoundingClientRect().right)));
  expect(new Set(rights).size).toBe(1);

  await page.keyboard.press('ArrowRight');
  const referencesTab = panel.getByRole('tab', { name: 'Referências', exact: true });
  await expect(referencesTab).toBeFocused();
  await expect(referencesTab).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('End');
  await expect(referencesTab).toBeFocused();
  await page.keyboard.press('Home');
  await expect(scanTab).toBeFocused();
  await expect(panel.locator('[role="tab"][tabindex="0"]')).toHaveCount(1);
  await page.keyboard.press('Tab');
  await expect(panel.getByLabel('Projeto do resumo')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(summaryRow(page, 'limit').getByRole('button')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await expect(tool).toBeFocused();
  await expect(tool).toHaveAttribute('aria-expanded', 'false');
  await tool.click();
  await expect(panel).toBeVisible();
  await tool.click();
  await expect(panel).toHaveCount(0);
  await expect(tool).toHaveAttribute('aria-expanded', 'false');

  await openSummary(page, 'scan');
  await summaryRow(page, 'limit').getByRole('button').click();
  await expect(summaryContent(page)).toHaveCount(0);
  await expect(auditTab(page, 'Avisos')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByLabel('Tipo de observação')).toHaveValue('limit');
  await openSummary(page, 'scan');
  await summaryRow(page, 'unreadable').getByRole('button').click();
  await expect(auditTab(page, 'Avisos')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByLabel('Tipo de observação')).toHaveValue('unreadable');
  await openSummary(page, 'references');
  expect(await rowNumber(page, 'written')).toBe(
    model.edges.filter((edge: { kind: string }) => edge.kind !== 'scope').length,
  );
  expect(await rowNumber(page, 'unresolved')).toBe(
    model.nodes.filter((node: { kind: string }) => node.kind === 'unresolved').length,
  );
  await expect(page.locator('.summary-tabpanel .summary-block')).toHaveCount(1);
  await summaryRow(page, 'unresolved').getByRole('button').click();
  await expect(auditTab(page, 'Todas')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByLabel('Tipo de observação')).toHaveValue('unresolved-targets');
  await close();
  expect(errors).toEqual([]);
});

test('Summary: it opens on the project of the active view, another one can be chosen, and the folder of the view is in References when it is of the project shown; the Structure keeps its counts (the lab)', async ({
  page,
}) => {
  const close = await openOnly(page, lab());
  await page.goto('/');
  const model = await workspace(page);
  await enterProject(page, 'aurora');
  const aurora = model.roots.find((root: { name: string }) => root.name === 'aurora').path;
  for (const folder of [null, 'limites']) {
    if (folder) await page.locator('.structure-open', { hasText: folder }).first().click();
    const content = await openSummary(page, 'scan');
    await expect(page.getByRole('dialog', { name: 'Resumo · aurora' })).toBeVisible();
    await expect(content.getByLabel('Projeto do resumo')).toHaveValue(aurora);
    await expect(content.locator('.summary-heading')).toHaveText(
      [/^Arquivos listados em aurora\d+$/],
      { timeout: 1800 },
    );
    await page.screenshot({ path: test.info().outputPath('summary-project-count.png') });
    const inAurora = model.nodes.filter(
      (node: { kind: string; path: string }) =>
        !['directory', 'unresolved', 'symlink'].includes(node.kind) &&
        node.path.startsWith(`${aurora}/`),
    ).length;
    expect(Number((await summaryTotal(page, 'files').textContent())!.replace(/\D/g, ''))).toBe(
      inAurora,
    );
    await openSummary(page, 'references');
    await expect(content.locator('[data-block="project-references"] h3')).toHaveCount(0);
    await expect(content.locator('.summary-heading')).toHaveText([
      folder ? `Na pasta ${folder}` : 'Na pasta raiz de aurora',
    ]);
    const left = async (selector: string) =>
      (await content.locator(selector).first().boundingBox())!.x;
    expect(await left('[data-block="project-references"] .summary-name')).toBe(
      await left('.summary-heading > span:first-child'),
    );
    await closeSummary(page);
  }
  const header = page.locator('.structure-summary').first();
  await expect(header).toHaveText('');
  expect((await folderSummary(page)).kinds).toBe('0 pastas · 2 arquivos');
  await expect(
    page.locator('.structure-row', { hasText: 'grande.md' }).locator('.structure-state'),
  ).toHaveText('não lido');
  await expect(
    page.locator('.structure-row', { hasText: 'invalido-utf8.md' }).locator('.structure-state'),
  ).toHaveText('falha de leitura');
  const scan = await openSummary(page, 'scan');
  await expect(scan.locator('[data-row="limit"] .summary-name')).toHaveText('Não lidos');
  await expect(scan.locator('[data-row="unreadable"] .summary-name')).toHaveText(
    'Falhas de leitura',
  );
  await closeSummary(page);
  await page.locator('.structure-up').click();
  await expect(header).not.toContainText('lido');
  const content = await openSummary(page, 'scan');
  await content.getByLabel('Projeto do resumo').selectOption('');
  await expect(page.getByRole('dialog', { name: 'Resumo · todos os projetos' })).toBeVisible();
  expect(Number((await summaryTotal(page, 'files').textContent())!.replace(/\D/g, ''))).toBe(
    model.stats.files,
  );
  await closeSummary(page);

  const shared = model.roots.find((root: { name: string }) => root.name === 'compartilhado').path;
  await openSummary(page, 'references');
  await expect(page.getByRole('dialog', { name: 'Resumo · aurora' })).toBeVisible();
  await expect(content.locator('[data-block="folder-references"]')).toContainText('aurora');
  await content.getByLabel('Projeto do resumo').selectOption(shared);
  await expect(page.getByRole('dialog', { name: 'Resumo · compartilhado' })).toBeVisible();
  await expect(content.locator('[data-block="project-references"]')).toBeVisible();
  await expect(content.locator('[data-block="folder-references"]')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Início', exact: true }).click();
  await openSummary(page, 'references');
  await expect(page.getByRole('dialog', { name: 'Resumo · todos os projetos' })).toBeVisible();
  await expect(content.locator('[data-block="folder-references"]')).toHaveCount(0);
  await closeSummary(page);
  await enterProject(page, 'compartilhado');
  await openSummary(page, 'references');
  await expect(page.getByRole('dialog', { name: 'Resumo · compartilhado' })).toBeVisible();
  await expect(content.getByLabel('Projeto do resumo')).toHaveValue(shared);
  await expect(content.locator('[data-block="folder-references"]')).toContainText('compartilhado');
  await close();
});

async function quantities(page: Page) {
  const parts: string[] = await page.evaluate(() => {
    const found: string[] = [];
    for (const tool of document.querySelectorAll('.dock-tools > button')) {
      const count = tool.querySelector('.tool-count');
      if (count) found.push(`${count.textContent!.replace('·', '').trim()} ${tool.ariaLabel}`);
    }
    found.push(...document.querySelector('.status-bar')!.textContent!.split(' · '));
    return found.map((part) => part.trim()).filter((part) => /\d/.test(part));
  });
  for (const tab of ['scan', 'references'] as const) {
    const content = await openSummary(page, tab);
    for (const line of await content
      .locator('.summary-heading, .summary-row:not(.is-nested)')
      .evaluateAll((items) =>
        items.map((item) => {
          const number = item.querySelector('.summary-number')?.textContent ?? '';
          const name = item.querySelector('.summary-name, span:first-child')?.textContent ?? '';
          return `${number} ${name}`;
        }),
      ))
      if (/^\d/.test(line)) parts.push(line);
  }
  await closeSummary(page);
  return parts.map((part) => {
    const number = part.match(/\d[\d.]*/)![0];
    const word = part
      .replace(/[^\p{L} ]/gu, ' ')
      .trim()
      .split(/\s+/)
      .at(-1)!
      .toLowerCase();
    return { part, key: `${number}:${word.slice(0, 4)}` };
  });
}

test('Summary: no quantity is said twice among the tools, the bottom bar and the Summary (the lab)', async ({
  page,
}) => {
  const close = await openOnly(page, lab());
  await page.goto('/');
  await enterProject(page, 'aurora');
  for (const folder of [null, 'limites']) {
    if (folder) await page.locator('.structure-open', { hasText: folder }).first().click();
    const found = await quantities(page);
    const keys = found.map((item) => item.key);
    expect(found.length).toBeGreaterThan(8);
    expect(new Set(keys).size, found.map((item) => item.part).join(' | ')).toBe(keys.length);
  }
  await close();
});

test('Summary: the targets not found of one project open the Audit in that project, on their references', async ({
  page,
}) => {
  const base = mkdtempSync(join(tmpdir(), 'aae-summary-notes-'));
  const one = join(base, 'uno');
  const two = join(base, 'dos');
  writeTree(one, { 'AGENTS.md': '# Uno\n[A](falta-a.md)\n[B](falta-b.md)\n[C](falta-c.md)\n' });
  writeTree(two, { 'AGENTS.md': '# Dos\n[X](falta-x.md)\n' });
  const close = await openOnly(page, [one, two]);
  await page.goto('/');
  await enterProject(page, 'dos');
  await openSummary(page, 'references');
  await expect(summaryRow(page, 'unresolved').locator('.summary-number')).toHaveText('1');
  await summaryRow(page, 'unresolved').getByRole('button').click();
  await expect(page.getByRole('dialog', { name: /^Resumo/ })).toHaveCount(0);
  await expect(page.locator('.audit-content')).toBeVisible();
  await expect(page.getByLabel('Projeto da auditoria')).toHaveValue(two);
  const references = page
    .getByLabel('Tipo de observação')
    .locator('option[value="unresolved-targets"]');
  await expect(references).toHaveText('Referências sem destino encontrado (1)');
  await page.getByLabel('Projeto da auditoria').selectOption('');
  await expect(references).toHaveText('Referências sem destino encontrado (4)');
  await close();
});

test('Summary: the counts of the explorer and of the tools have the bases of the Summary and one format', async ({
  page,
}) => {
  const close = await openOnly(page, lab());
  await page.goto('/');
  const model = await workspace(page);
  await enterProject(page, 'aurora');
  const explorer = page.locator('.explorer');
  await expect(explorer.getByLabel('Classe dos arquivos').locator('option').first()).toHaveText(
    `Todos · ${model.stats.files}`,
  );
  const content = await openSummary(page, 'scan');
  await content.getByLabel('Projeto do resumo').selectOption('');
  await expect(summaryTotal(page, 'files')).toHaveText(String(model.stats.files));
  await closeSummary(page);
  await expect(explorer.locator('.small-tabs button').nth(1)).toHaveText(
    `Skills e objetos · ${model.objects.length}`,
  );

  const audit = page.locator('.dock-tools').getByRole('button', { name: 'Auditoria', exact: true });
  const count = audit.locator('.dock-count');
  await audit.click();
  const tabs = page.getByRole('tablist', { name: 'Nível das observações' });
  const tabCount = async (name: string) =>
    (await tabs.getByRole('tab', { name: new RegExp(`^${name}\\b`) }).count())
      ? Number(
          (await tabs.getByRole('tab', { name: new RegExp(`^${name}\\b`) }).textContent())!.replace(
            /\D/g,
            '',
          ),
        )
      : 0;
  const problems = await tabCount('Problemas');
  const warnings = await tabCount('Avisos');
  expect(problems + warnings).toBeGreaterThan(0);
  await expect(audit.locator('.tool-count')).toHaveText(String(problems + warnings));
  expect(await colorOf(count)).toBe(await toneColor(page, problems ? 'problem' : 'warning'));
  expect(await colorOf(audit.locator('.tool-count'))).not.toBe(await colorOf(count));
  await expect(audit).toHaveAttribute(
    'data-action-hint',
    /^Auditoria · .*\d+ (problemas?(, \d+ avisos?)?|avisos?)$/,
  );
  const changes = page
    .locator('.dock-tools')
    .getByRole('button', { name: 'Comparar leituras', exact: true });
  if (await changes.locator('.tool-count').count())
    expect(await colorOf(changes.locator('.dock-count'))).toBe(
      await colorOf(changes.locator('.tool-count')),
    );

  const closed = explorer.locator('.tree-directory-toggle[aria-expanded="false"]');
  for (let turn = 0; turn < 200 && (await closed.count()); turn++) await closed.first().click();
  await expect(closed).toHaveCount(0);
  const marked = await explorer
    .locator('.tree-file-row.has-marker .tree-item')
    .evaluateAll((items) => items.map((item) => item.getAttribute('title')).sort());
  expect(marked.length).toBeGreaterThan(0);
  const observed = explorer.getByRole('button', { name: /^Com observações/ });
  await expect(observed).toHaveText(`Com observações · ${marked.length}`);
  await observed.click();
  await expect(observed).toHaveAttribute('aria-pressed', 'true');
  const kept = await explorer
    .locator('.tree-file-row .tree-item')
    .evaluateAll((items) => items.map((item) => item.getAttribute('title')).sort());
  expect(kept).toEqual(marked);

  const filters = page.locator('.dock-tools .map-filter-button');
  await expect(filters).toHaveAccessibleName('Filtros do mapa');
  await expect(filters.locator('.tool-count')).toHaveCount(0);
  const file = model.nodes.find((node: { kind: string }) => node.kind === 'entry').path;
  await page.evaluate(
    (files) =>
      localStorage.setItem(
        'aae-map-filters',
        JSON.stringify(
          ['um', 'dois'].map((name) => ({
            id: name,
            name,
            files,
            kind: 'connections',
            direction: 'both',
          })),
        ),
      ),
    [file],
  );
  await page.reload();
  await expect(filters).toHaveText('2');
  await expect(filters).toHaveAccessibleName('Filtros do mapa · 2');
  await page.evaluate(() => localStorage.removeItem('aae-map-filters'));
  await close();
});

test('Summary: a symbolic link is listed, but no count of files takes it, and the class filter leaves it out', async ({
  page,
}) => {
  const root = linked();
  const close = await openOnly(page, [root]);
  await page.goto('/');
  await enterProject(page, 'vinculos');
  const explorer = page.locator('.explorer');
  expect(await scanCounts(page)).toMatchObject({ listed: 2, read: 2 });
  const classes = explorer.getByLabel('Classe dos arquivos');
  await expect(classes.locator('option')).toHaveText(['Todos · 2', 'Instruções · 1', 'Outros · 1']);
  const closed = explorer.locator('.tree-directory-toggle[aria-expanded="false"]');
  for (let turn = 0; turn < 20 && (await closed.count()); turn++) await closed.first().click();
  await expect(closed).toHaveCount(0);
  const listed = () =>
    explorer
      .locator('.tree-file-row .tree-item')
      .evaluateAll((items) => items.map((item) => item.getAttribute('title')).sort());
  expect(await listed()).toEqual(
    [join(root, 'AGENTS.md'), join(root, 'docs', 'atalho.md'), join(root, 'docs', 'b.md')].sort(),
  );
  const header = page.locator('.structure-summary').first();
  await expect(header).toHaveText('');
  expect((await folderSummary(page)).kinds).toBe('1 pasta · 1 arquivo');
  await classes.selectOption('other');
  await expect.poll(listed).toEqual([join(root, 'docs', 'b.md')]);
  await expect(header).toHaveText('1 arquivo (de 2)');
  await classes.selectOption('');
  await expect.poll(listed).toHaveLength(3);
  await page.locator('.structure-open', { hasText: /^docs$/ }).click();
  await expect(header).toHaveText('');
  await openSummary(page, 'scan');
  await expect(summaryRow(page, 'symlinks').locator('.summary-number')).toHaveText('1');
  await openSummary(page, 'references');
  await expect(summaryRow(page, 'items').locator('.summary-detail')).toHaveText(
    '0 pastas · 1 arquivo · 1 link simbólico',
  );
  await closeSummary(page);
  await page.locator('.structure-up').click();
  await showMap(page);
  const card = page.locator('.react-flow__node-file', {
    has: page.locator(`strong[title="${join(root, 'docs')}"]`),
  });
  await expect(card.locator('.item-facts')).toHaveText('1 arquivo');
  await close();
});

function harnessProject(name = 'orion') {
  const root = join(mkdtempSync(join(tmpdir(), 'aae-summary-harness-')), name);
  writeTree(root, {
    'CLAUDE.md':
      '# Orion\n\n@AGENTS.md\n@docs/glossario.md\n\nLeia [a arquitetura](docs/arquitetura.md).\n',
    'CLAUDE.local.md': 'Notas locais. Veja [o roteiro](docs/roteiro.md).\n',
    'AGENTS.md':
      '# Agentes\n\nVeja [convenções](docs/convencoes.md).\nQuebrado: [plano](docs/plano-antigo.md).\n',
    '.claude/rules/estilo.md': '# Estilo\nSiga [convenções](../../docs/convencoes.md).\n',
    '.claude/rules/cobranca.md':
      '---\npaths: times/cobranca/**\n---\n# Cobrança\nVeja [o time](../../times/cobranca/AGENTS.md).\n',
    '.claude/skills/lancar/SKILL.md':
      '---\nname: lancar\ndescription: Lança uma versão.\n---\nPassos no [roteiro](../../../docs/roteiro.md).\n',
    '.claude/skills/triagem/SKILL.md':
      '---\nname: triagem\ndescription: Triagem.\n---\nVeja [o suporte](../../../times/suporte/AGENTS.md).\n',
    '.claude/agents/revisor.md':
      '---\nname: revisor\ndescription: Revisa.\n---\nSiga [convenções](../../docs/convencoes.md).\n',
    '.claude/commands/enviar.md': 'Rode a [skill](../skills/lancar/SKILL.md).\n',
    '.claude/settings.json': JSON.stringify({
      hooks: {
        PreToolUse: [
          {
            matcher: 'Bash',
            hooks: [{ type: 'command', command: '$CLAUDE_PROJECT_DIR/.claude/hooks/guarda.sh' }],
          },
        ],
        PostToolUse: [
          {
            matcher: 'Edit|Write',
            hooks: [{ type: 'command', command: '$CLAUDE_PROJECT_DIR/.claude/hooks/formata.sh' }],
          },
        ],
        SessionStart: [{ hooks: [{ type: 'command', command: 'bash .claude/hooks/falta.sh' }] }],
      },
    }),
    '.claude/hooks/guarda.sh': '#!/bin/sh\nexit 0\n',
    '.claude/hooks/formata.sh': '#!/bin/sh\nexit 0\n',
    'docs/arquitetura.md': '# Arquitetura\nVeja [convenções](convencoes.md).\n',
    'docs/convencoes.md': '# Convenções\n',
    'docs/roteiro.md': '# Roteiro\n',
    'docs/glossario.md': '# Glossário\n',
    'times/cobranca/AGENTS.md': '# Cobrança\nVeja [a raiz](../../AGENTS.md).\n',
    'times/suporte/AGENTS.md': '# Suporte\n',
    'assets/logo.png': 'png',
    'scripts/a.ts': 'export const a = 1;\n',
  });
  chmodSync(join(root, '.claude/hooks/guarda.sh'), 0o755);
  chmodSync(join(root, '.claude/hooks/formata.sh'), 0o644);
  return root;
}

test('Summary: References of a project with Claude Code and AGENTS.md, each number checked against the API', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const root = harnessProject();
  const close = await openOnly(page, [root]);
  await page.goto('/');
  const model = await workspace(page);
  const at = (relative: string) => join(root, relative);
  await enterProject(page, 'orion');

  const panel = page.getByRole('dialog', { name: 'Resumo · orion' });

  await page.locator('.explorer .tree-item', { hasText: /^\.claude$/ }).click();
  await openSummary(page, 'references');
  await expect(panel.locator('.summary-heading')).toHaveText(['Na pasta .claude']);
  const folder = at('.claude');
  const inside = (path: string) => path.startsWith(`${folder}/`);
  const written = model.edges.filter(
    (edge: { kind: string; origin: string }) => edge.kind !== 'scope' && inside(edge.origin),
  );
  const item = (path: string) => path.slice(folder.length + 1).split('/')[0];
  const real = (path: string) =>
    model.nodes.find((node: { id: string }) => node.id === path)?.kind !== 'unresolved';
  const stays = (edge: { target: string }) => inside(edge.target) && real(edge.target);
  const leave = written.filter((edge: { target: string }) => !stays(edge));
  const stay = written.filter(stays);
  const between = stay.filter(
    (edge: { origin: string; target: string }) => item(edge.origin) !== item(edge.target),
  );
  const arrive = model.edges.filter(
    (edge: { kind: string; origin: string; target: string }) =>
      edge.kind !== 'scope' && !inside(edge.origin) && inside(edge.target),
  );
  const items = model.nodes.filter(
    (node: { id: string }) => inside(node.id) && !node.id.slice(folder.length + 1).includes('/'),
  );
  expect(await rowNumber(page, 'items')).toBe(
    items.filter((node: { kind: string }) => node.kind !== 'unresolved').length,
  );
  expect(await rowNumber(page, 'written-here')).toBe(written.length);
  expect(await rowNumber(page, 'between')).toBe(between.length);
  expect(await rowNumber(page, 'inside')).toBe(stay.length - between.length);
  expect(await rowNumber(page, 'leave')).toBe(leave.length);
  expect(await rowNumber(page, 'arrive')).toBe(arrive.length);
  expect(leave.length).toBeGreaterThan(0);
  const toggle = summaryRow(page, 'leave').getByRole('button');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(panel.locator('[data-row^="edge-"]')).toHaveCount(leave.length);
  expect(await rowNumber(page, 'written')).toBe(
    model.edges.filter((edge: { kind: string }) => edge.kind !== 'scope').length,
  );
  expect(await rowNumber(page, 'unresolved')).toBe(
    model.nodes.filter((node: { kind: string }) => node.kind === 'unresolved').length,
  );
  await close();
  expect(errors).toEqual([]);
});

test('Home: an observation without a file (the cap of relations) stays out of the rows, is said once in the header and opens the Audit of all projects at its line; a marker then opens its own level', async ({
  page,
}) => {
  const capped = overCap(true);
  const other = whole();
  const close = await openOnly(page, [capped, other]);
  await page.goto('/');
  const model = await workspace(page);
  const cap = model.issues.filter((item: { code: string; node: string | null }) => !item.node);
  expect(cap.map((item: { code: string }) => item.code)).toEqual(['limit']);
  const audit = page.locator('.dock-tools').getByRole('button', { name: 'Auditoria', exact: true });
  await expect(audit.locator('.tool-count')).toHaveText('3');
  const marker = (path: string) =>
    page.locator(`.home-row[data-project="${path}"] .observation-marker`);
  await expect(page.locator(`.home-row[data-project="${other}"]`)).toBeVisible();
  await expect(marker(capped)).toHaveText('1');
  await expect(marker(capped)).toHaveAttribute(
    'aria-label',
    /^1 aviso nos arquivos deste projeto: limite de leitura\b/,
  );
  await expect(marker(other)).toHaveText('1');
  await expect(marker(other)).toHaveAttribute(
    'aria-label',
    /^1 problema nos arquivos deste projeto/,
  );
  const header = page.locator('.home-list .structure-summary');
  await expect(header).toHaveText('limite de relações atingido');
  const link = header.getByRole('button', {
    name: 'Limite de relações atingido. Abrir a Auditoria com todos os projetos',
    exact: true,
  });
  const { omitted, max } = model.stats.relations;
  expect(omitted).toBeGreaterThan(0);
  const number = (value: number) => new Intl.NumberFormat('pt-BR').format(value);
  await expect(link).toHaveAttribute(
    'title',
    `${number(omitted)} relações deixadas de fora · limite de ${number(max)} relações`,
  );
  expect(await colorOf(link)).toBe(await toneColor(page, 'warning'));
  await expect(link).toHaveCSS('text-decoration-line', 'underline');
  expect((await link.boundingBox())!.height).toBe(24);
  expect((await page.locator('.home-list .structure-columns').boundingBox())!.height).toBe(
    (await page.locator(`.home-row[data-project="${other}"]`).boundingBox())!.height,
  );
  await link.click();
  await expect(page.getByLabel('Projeto da auditoria')).toHaveValue('');
  await expect(auditTab(page, 'Avisos')).toHaveAttribute('aria-selected', 'true');
  await expect(auditTab(page, 'Avisos')).toHaveText(/^Avisos\s*2$/);
  await expect(auditTab(page, 'Problemas')).toHaveText(/^Problemas\s*1$/);
  await expect(page.locator('.audit-project strong')).toHaveText(['teto', 'Todos os projetos']);
  const heads = page.locator('.audit-file-group .observation-group-head');
  await expect(heads).toHaveText(['docs/grande.md', 'Sem arquivo de origem']);
  await expect(heads.nth(1)).toHaveAttribute('aria-expanded', 'true');
  const row = page.locator(`[data-audit-id="${cap[0].id}"]`);
  await expect(row).toBeInViewport();
  await expect(row.locator('.file-observation-open')).toBeFocused();
  await heads.nth(1).click();
  await expect(heads.nth(1)).toHaveAttribute('aria-expanded', 'false');
  await page.locator('.dock-tools').getByRole('button', { name: 'Caminho', exact: true }).click();
  await expect(page.locator('.audit-observations')).toHaveCount(0);
  await audit.click();
  await expect(auditTab(page, 'Avisos')).toHaveAttribute('aria-selected', 'true');
  await expect(heads.nth(1)).toHaveAttribute('aria-expanded', 'false');
  await expect(audit).toBeFocused();
  await audit.click();
  await expect(page.locator('.audit-observations')).toHaveCount(0);
  await audit.click();
  await expect(heads.nth(1)).toHaveAttribute('aria-expanded', 'false');
  await expect(audit).toBeFocused();
  await marker(other).click();
  await expect(page.getByLabel('Projeto da auditoria')).toHaveValue(other);
  await expect(auditTab(page, 'Problemas')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('.audit-observations')).toContainText('falta.md');
  await marker(capped).click();
  await expect(page.getByLabel('Projeto da auditoria')).toHaveValue(capped);
  await expect(auditTab(page, 'Avisos')).toHaveAttribute('aria-selected', 'true');
  await page.getByLabel('Projeto da auditoria').selectOption(other);
  await expect(auditTab(page, 'Avisos')).toHaveText(/^Avisos\s*1$/);
  await page.evaluate(() => localStorage.setItem('aae-lang', 'en'));
  await page.reload();
  await expect(header).toHaveText('relation limit reached');
  await expect(
    header.getByRole('button', {
      name: 'Relation limit reached. Open the Audit with all projects',
      exact: true,
    }),
  ).toHaveAttribute(
    'title',
    `${omitted.toLocaleString('en-US')} relations left out · limit of ${max.toLocaleString('en-US')} relations`,
  );
  await close();
});

test('Home: with one project, the cap is reached by the keyboard (Tab and Enter) and opens its group in the Audit, with the focus on its line', async ({
  page,
}) => {
  const capped = overCap(true);
  const close = await openOnly(page, [capped]);
  await page.goto('/');
  const model = await workspace(page);
  const cap = model.issues.find((item: { node: string | null }) => !item.node);
  const header = page.locator('.home-list .structure-summary');
  await expect(header).toHaveText('limite de relações atingido');
  const link = header.getByRole('button', {
    name: 'Limite de relações atingido. Abrir a Auditoria com todos os projetos',
    exact: true,
  });
  await page.getByRole('button', { name: 'Nova arquitetura', exact: true }).focus();
  await page.keyboard.press('Tab');
  await expect(link).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(auditTab(page, 'Avisos')).toHaveAttribute('aria-selected', 'true');
  const heads = page.locator('.audit-file-group .observation-group-head');
  await expect(heads).toHaveText(['docs/grande.md', 'Sem arquivo de origem']);
  await expect(heads.nth(1)).toHaveAttribute('aria-expanded', 'true');
  const row = page.locator(`[data-audit-id="${cap.id}"]`);
  await expect(row).toBeInViewport();
  await expect(row.locator('.file-observation-open')).toBeFocused();
  await close();
});

test('Summary: during a scan the bar says so, and nothing after a whole one; with editing on, the bar says the mode and the Summary only the time', async ({
  page,
}) => {
  const root = whole();
  const close = await openOnly(page, [root]);
  await page.goto('/');
  const status = page.locator('.status-bar');
  await expect(summaryTool(page)).toBeVisible();
  await expect(status).toHaveText('');
  await page.route('**/api/refresh', async (route) => {
    await new Promise((done) => setTimeout(done, 800));
    await route.continue();
  });
  await page.getByRole('button', { name: 'Reler projetos', exact: true }).click();
  await expect(status.locator('.status-scanning')).toHaveText('Lendo arquivos…');
  await expect(status.locator('.status-scanning')).toHaveCount(0);
  await expect(partialStatus(page)).toHaveCount(0);
  await page.unrouteAll();
  const headers = await sessionHeaders(page);
  await page.request.post('/api/edit/enable', { headers, data: { root } });
  await page.reload();
  await expect(page.locator('.status-bar [data-key="editing"]')).toHaveText(
    'Edição ligada: inteiro',
  );
  await openSummary(page, 'scan');
  await expect(page.locator('.summary-meta')).toHaveText(/^Leitura de hoje, \d{2}:\d{2}$/);
  await expect(page.locator('.summary-popover-title')).toHaveText('Resumo · inteiro');
  await closeSummary(page);
  await page.request.post('/api/edit/disable', { headers, data: { root } });
  await close();
});

const footerLayout = (page: Page) =>
  page.evaluate(() => {
    const box = (element: Element) => {
      const { left, right, width } = element.getBoundingClientRect();
      return { left, right, width };
    };
    const footer = document.querySelector('.app-footer')!;
    const bar = footer.querySelector('.status-bar')!;
    const name = bar.querySelector<HTMLElement>('.status-editing-name');
    const out = (element: Element) => !!element.closest('[data-hidden]');
    return {
      end: footer.getBoundingClientRect().right - parseFloat(getComputedStyle(footer).paddingRight),
      room: bar.clientWidth,
      gap: parseFloat(getComputedStyle(bar).columnGap),
      tools: box(footer.querySelector('.dock-tools')!),
      parts: [...bar.children]
        .filter((child) => getComputedStyle(child).position !== 'fixed' || out(child))
        .map((child) => ({
          key: child.getAttribute('data-key') ?? child.id,
          out: out(child),
          text: (child as HTMLElement).innerText.replaceAll('\n', ''),
          ...box(child),
        })),
      cut: [...bar.querySelectorAll<HTMLElement>('*')]
        .filter((element) => !out(element) && element.scrollWidth > element.clientWidth + 0.5)
        .map((element) => element.className),
      name: name && {
        whole: name.scrollWidth,
        shown: name.clientWidth,
        em: parseFloat(getComputedStyle(name).fontSize),
        ellipsis: getComputedStyle(name).textOverflow,
        title: name.closest('button')!.title,
      },
    };
  });

async function checkFooter(page: Page, label: string, project: string, shot = true) {
  let last = '';
  await expect
    .poll(async () => {
      const now = JSON.stringify(await footerLayout(page));
      const same = now === last;
      last = now;
      return same;
    })
    .toBe(true);
  const fit = await footerLayout(page);
  const shown = fit.parts.filter((part) => !part.out);
  for (const part of shown) {
    expect(part.left, `${label}: ${part.key} over the tools`).toBeGreaterThanOrEqual(
      fit.tools.right,
    );
    expect(part.right, `${label}: ${part.key} off the line`).toBeLessThanOrEqual(fit.end + 0.5);
  }
  for (const [a, b] of shown.slice(1).map((part, index) => [shown[index], part]))
    expect(a.right, `${label}: ${a.key} over ${b.key}`).toBeLessThanOrEqual(b.left);
  const out = fit.parts.filter((part) => part.out).map((part) => part.key);
  if (out.includes('editing'))
    expect(
      shown.map((part) => part.key),
      label,
    ).not.toContain('cursor');
  expect(
    fit.cut.filter((className) => className !== 'status-editing-name'),
    label,
  ).toEqual([]);
  const editing = shown.find((part) => part.key === 'editing');
  const cut = !!editing && !!fit.name && fit.name.whole > fit.name.shown;
  if (editing && fit.name) {
    expect(editing.text, label).toMatch(
      /^(Edição ligada|Editing on): .* · (1 não salvo|1 unsaved)$/,
    );
    if (cut) {
      expect(fit.name.ellipsis, label).toBe('ellipsis');
      expect(fit.name.title, label).toContain(project);
      if (!out.includes('cursor'))
        expect(fit.name.shown, label).toBeGreaterThanOrEqual(5 * fit.name.em - 1);
    } else expect(fit.name.title, label).not.toContain(project);
  }
  const back = ['editing', 'cursor'].find((key) => out.includes(key));
  if (back) {
    const free =
      fit.room -
      shown.reduce((sum, part) => sum + part.width, 0) -
      (shown.length - 1) * fit.gap +
      (cut && fit.name ? fit.name.shown - 5 * fit.name.em : 0);
    const width = fit.parts.find((part) => part.key === back)!.width;
    expect(width + fit.gap, `${label}: ${back} left with room for it`).toBeGreaterThan(free);
  }
  if (shot) await page.screenshot({ path: test.info().outputPath(`bottom-bar ${label}.png`) });
  return { out, cut };
}

test('bottom bar: with a long project name, editing on and the cursor, in the Map and the Structure, the right side never reaches the tools, from 600 to 1512 px and in both languages', async ({
  page,
}) => {
  test.setTimeout(240000);
  page.on('dialog', (dialog) => void dialog.accept());
  const name = 'customer-support-agent-knowledge-base-and-runbooks-2026';
  const root = join(mkdtempSync(join(tmpdir(), 'aae-status-long-')), name);
  writeTree(root, {
    'AGENTS.md':
      '# Entrada\n[Nota](nota.md)\nUma linha comprida, para que a coluna do cursor tenha dois dígitos.\n',
    'nota.md': '# Nota\n',
  });
  const close = await openOnly(page, [root]);
  const headers = await sessionHeaders(page);
  await page.request.post('/api/edit/enable', { headers, data: { root } });
  const sizes = [
    { width: 1512, height: 671 },
    { width: 1200, height: 671 },
    { width: 1050, height: 671 },
    { width: 1024, height: 600 },
    { width: 749, height: 396 },
    { width: 600, height: 400 },
  ];
  const seen = new Set<string>();
  const mode = async (map: boolean) => {
    await page
      .locator('#top-view-mode')
      .getByRole('button', { name: map ? /^(Mapa de|Map of) / : /^(Estrutura de|Structure of) / })
      .click();
    await expect(page.locator('.app-footer .convention-toggle')).toHaveCount(0);
    await expect(page.locator('.app-footer input[type="checkbox"]')).toHaveCount(0);
  };
  try {
    for (const language of ['pt', 'en']) {
      await page.goto('/');
      await page.evaluate((language) => localStorage.setItem('aae-lang', language), language);
      for (const size of sizes) {
        await page.setViewportSize(size);
        await page.reload();
        await pickFile(page, join(root, 'AGENTS.md'));
        await still(page);
        await page.waitForTimeout(500);
        await page.locator('.inspector .edit-button').click();
        await page.locator('.inspector .editor-text').click();
        await page.keyboard.press('Control+Home');
        await page.keyboard.press('ArrowDown');
        await page.keyboard.press('ArrowDown');
        await page.keyboard.press('End');
        await page.keyboard.type('!');
        const cursor = page.locator('.status-bar [data-key="cursor"]');
        await expect(cursor).toHaveAttribute('data-key', 'cursor');
        for (const map of [true, false]) {
          await mode(map);
          const { out, cut } = await checkFooter(
            page,
            `${language} ${map ? 'map' : 'structure'} ${size.width}`,
            name,
          );
          seen.add([...out, cut ? 'name cut' : ''].filter(Boolean).join(', ') || 'whole');
        }
        if (size.width !== 1512) continue;
        await mode(true);
        const wider = await page.addStyleTag({ content: '/* tools */' });
        const steps: string[] = [];
        for (let extra = 0; !steps.at(-1)?.startsWith('cursor, editing'); extra += 30) {
          expect(extra, `${language}: "Editing on" never left`).toBeLessThan(size.width);
          await wider.evaluate(
            (style, extra) =>
              (style.textContent = `html .app-footer .dock-tools { padding-right: ${extra}px }`),
            extra,
          );
          const { out, cut } = await checkFooter(page, `${language} +${extra}`, name, false);
          const state =
            [...out.sort(), cut ? 'name cut' : ''].filter(Boolean).join(', ') || 'whole';
          if (state !== steps.at(-1)) steps.push(state);
        }
        expect(steps, language).toEqual([
          'whole',
          'name cut',
          'cursor, name cut',
          'cursor, editing',
        ]);
        await wider.evaluate((style) => style.remove());
      }
    }
    expect([...seen]).toEqual(['whole']);
  } finally {
    await page.request.post('/api/edit/disable', { headers, data: { root } });
    await close();
  }
});

const CLASS_LINE = {
  pt: {
    group: 'Filtrar arquivos por classe',
    select: 'Classe dos arquivos',
    observed: /^Com observações/,
    all: 'Todos · 2.927',
    other: 'Outros · 2.926',
    count: 'Com observações · 10',
  },
  en: {
    group: 'Filter files by class',
    select: 'File class',
    observed: /^With observations/,
    all: 'All · 2,927',
    other: 'Other · 2,926',
    count: 'With observations · 10',
  },
};

async function classLine(
  page: Page,
  size: { width: number; height: number },
  words: (typeof CLASS_LINE)['pt'],
) {
  const root = join(mkdtempSync(join(tmpdir(), 'aae-status-wide-')), 'grande');
  const files: Record<string, string> = { 'AGENTS.md': '# Entrada\n' };
  for (let index = 0; index < 10; index++)
    files[`notas/n${index}.md`] = `# N\n[Falta](falta-${index}.md)\n`;
  for (let index = 0; index < 2916; index++) files[`dados/d${index}.md`] = '# D\n';
  writeTree(root, files);
  const close = await openOnly(page, [root]);
  await page.goto('/');
  await enterProject(page, 'grande');
  const explorer = page.locator('.explorer');
  if (!(await explorer.isVisible())) await page.keyboard.press('Control+b');
  const line = explorer.getByRole('group', { name: words.group });
  const select = line.getByRole('combobox', { name: words.select });
  const observed = line.getByRole('button', { name: words.observed });
  await expect(observed).toHaveText(words.count);
  await expect.poll(async () => (await explorer.boundingBox())!.x).toBe(0);
  const box = (await explorer.boundingBox())!;
  expect(box.width).toBeCloseTo(Math.min(246, size.width * (size.width < 1024 ? 0.32 : 0.28)), 0);
  const tree = explorer.locator('.explorer-scroll');
  const treeTop = (await tree.boundingBox())!.y;
  const check = async (state: string, shown: string) => {
    await expect(select.locator('option:checked')).toHaveText(shown);
    const [a, b] = [(await select.boundingBox())!, (await observed.boundingBox())!];
    expect(
      Math.abs(a.y + a.height / 2 - (b.y + b.height / 2)),
      `${state}: one line`,
    ).toBeLessThanOrEqual(1);
    expect(b.x + b.width, `${state}: inside the explorer`).toBeLessThanOrEqual(box.x + box.width);
    expect(
      await observed.evaluate((element) => element.scrollWidth <= element.clientWidth),
      `${state}: the button whole`,
    ).toBe(true);
    expect((await tree.boundingBox())!.y, `${state}: the tree stays`).toBe(treeTop);
    await expect(line.getByRole('button')).toHaveCount(1);
  };
  await check('no filter', words.all);
  await observed.click();
  await expect(observed).toHaveAttribute('aria-pressed', 'true');
  await check('with observations', words.all);
  await select.selectOption('other');
  await check('a class and with observations', words.other);
  await explorer.screenshot({
    path: test.info().outputPath(`explorer-line-${size.width}-both.png`),
  });
  await observed.click();
  await expect(observed).toHaveAttribute('aria-pressed', 'false');
  await check('a class', words.other);
  await select.selectOption('');
  await check('no filter again', words.all);
  await close();
}

for (const size of [
  { width: 1512, height: 671, scale: 1.25 },
  { width: 749, height: 396, scale: 1 },
])
  test.describe(`in Portuguese at ${size.width}×${size.height}`, () => {
    test.use({
      viewport: { width: size.width, height: size.height },
      deviceScaleFactor: size.scale,
    });
    test(`explorer at ${size.width}×${size.height}: the class selector and "Com observações" share one line in each state with the usual numbers (a four-digit total and class, a two-digit count)`, async ({
      page,
    }) => {
      await classLine(page, size, CLASS_LINE.pt);
    });
  });

for (const size of [
  { width: 1512, height: 671, scale: 1.25 },
  { width: 749, height: 396, scale: 1 },
])
  test.describe(`explorer in English at ${size.width}×${size.height}`, () => {
    test.use({
      storageState: newProfile,
      viewport: { width: size.width, height: size.height },
      deviceScaleFactor: size.scale,
    });
    test(`explorer at ${size.width}×${size.height}: the class selector and "With observations" share one line in each state with the usual numbers (a four-digit total and class, a two-digit count)`, async ({
      page,
    }) => {
      await classLine(page, size, CLASS_LINE.en);
    });
  });

for (const size of [
  { width: 1512, height: 671, scale: 1.25 },
  { width: 749, height: 396, scale: 1 },
])
  test.describe(`in English at ${size.width}×${size.height}`, () => {
    test.use({
      storageState: { cookies: [], origins: [] },
      viewport: { width: size.width, height: size.height },
      deviceScaleFactor: size.scale,
    });
    test(`Summary at ${size.width}×${size.height}: each tab whole, inside the window, readable in both themes`, async ({
      page,
    }) => {
      await page.addInitScript(() => localStorage.setItem('aae-tour', 'seen'));
      const root = whole();
      const close = await openOnly(page, [root]);
      for (const theme of ['dark', 'light']) {
        await page.goto('/');
        await page.evaluate((name) => localStorage.setItem('aae-theme', name), theme);
        await page.reload();
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        await expect(page.locator('html')).toHaveAttribute('lang', 'en');
        await expect(partialStatus(page)).toHaveCount(0);
        for (const gone of ['Ready', 'Read-only', 'project', 'files read'])
          await expect(page.locator('.app-footer')).not.toContainText(gone);
        const tool = summaryTool(page);
        await expect(tool).toHaveAccessibleName('Summary');
        await tool.click();
        const panel = page.getByRole('dialog', { name: 'Summary · inteiro' });
        await expect(panel).toBeVisible();
        await expect(panel.getByRole('tab')).toHaveText(['Scan', 'References']);
        await expect(panel.locator('.summary-meta')).toHaveText(/^Scanned today at [^·]+$/);
        await expect(panel.locator('.summary-heading')).toHaveText(['Files listed2']);
        await expect(panel.locator('.summary-row .summary-name')).toHaveText([
          'Read for references',
          'Not read',
        ]);
        await expect(panel.locator('.summary-row .summary-number')).toHaveText(['2', '0']);
        const check = async (tab: string) => {
          const box = (await panel.boundingBox())!;
          expect(box.x).toBeGreaterThanOrEqual(0);
          expect(box.x + box.width).toBeLessThanOrEqual(size.width);
          expect(box.y + box.height).toBeLessThanOrEqual(size.height);
          expect(
            await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
          ).toBeLessThanOrEqual(0);
          for (const selector of [
            '[role="tab"][aria-selected="true"]',
            '.summary-meta',
            '.summary-heading',
            '.summary-row .summary-name',
            '.summary-row > .summary-detail',
            '.summary-row .summary-number',
          ]) {
            const element = panel.locator(selector).first();
            if (!(await element.count())) continue;
            expect(await readable(element), `${tab} ${selector} (${theme})`).toBeGreaterThanOrEqual(
              4.5,
            );
          }
          expect(Math.min(...(await textSizes(panel)))).toBeGreaterThanOrEqual(11);
          await page.screenshot({
            path: test.info().outputPath(`summary-${tab}-${size.width}-${theme}.png`),
          });
        };
        await check('scan');
        await panel.getByRole('tab', { name: 'References', exact: true }).click();
        await expect(summaryRow(page, 'written').locator('.summary-number')).toHaveText('2');
        await expect(summaryRow(page, 'unresolved').locator('.summary-number')).toHaveText('1');
        await expect(summaryRow(page, 'unresolved').locator('.summary-detail')).toHaveText('');
        await check('references');
        await panel.getByRole('tab', { name: 'References', exact: true }).focus();
        await page.keyboard.press('Escape');
        await expect(panel).toHaveCount(0);
        await expect(tool).toBeFocused();
      }
      await close();
    });
  });
