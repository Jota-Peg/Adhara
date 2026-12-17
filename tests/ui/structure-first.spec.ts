import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  clickMarked,
  closeAllProjects,
  enterProject,
  folderSummary,
  readable,
  scanDone,
  sessionHeaders,
  writeTree,
} from './helpers';
import { runMoreAction, runProjectsAction } from './more-menu';

function fixture() {
  const root = join(mkdtempSync(join(tmpdir(), 'aae-structure-')), 'loja');
  const tree: Record<string, string> = {
    'AGENTS.md': '# Loja\nSiga [CLAUDE.md](CLAUDE.md).\n',
    'CLAUDE.md':
      '# Loja\n' +
      '- [Arquitetura](docs/arquitetura.md)\n' +
      '- [Estilo](docs/estilo.md)\n' +
      '- [Memória](memory/MEMORY.md)\n' +
      '- [Skill](.claude/skills/revisar/SKILL.md)\n' +
      '- [Pagamentos](servicos/pagamentos/CLAUDE.md)\n' +
      '- [Deploy](docs/deploy.md)\n',
    'agent-architecture.json': '{"nodes": []}\n',
    'package.json': '{"name": "loja"}\n',
    'build.sh': '#!/bin/sh\necho build\n',
    'docs/arquitetura.md': '# Arquitetura\n[API](api.md)\n',
    'docs/api.md': '# API\n',
    'docs/estilo.md': '# Estilo\n[Checklist](checklist.md)\n',
    'docs/checklist.md': '# Checklist\n',
    'memory/MEMORY.md': '# Memória\n- [[decisoes]]\n',
    'memory/decisoes.md': '---\nname: decisoes\n---\n# Decisões\n',
    '.claude/skills/revisar/SKILL.md': '---\nname: revisar\n---\n# Revisar\n',
    'servicos/pagamentos/CLAUDE.md': '# Pagamentos\nLeia [o runbook](runbook.md).\n',
    'servicos/pagamentos/runbook.md': '# Runbook\n',
    'servicos/pagamentos/main.go': 'package main\n',
  };
  writeTree(root, tree);
  return root;
}

async function closeAll(page: Page) {
  const headers = await sessionHeaders(page);
  await closeAllProjects(page, headers);
  return headers;
}

async function addProject(page: Page, root: string) {
  await runProjectsAction(page, 'Adicionar pasta');
  await page.getByLabel('Caminho da pasta').fill(root);
  await page.getByRole('button', { name: 'Abrir esta pasta', exact: true }).click();
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const row = (structure: Locator, name: string) =>
  structure.locator('.structure-row').filter({
    has: structure.page().locator('.structure-open', { hasText: new RegExp(`^${escape(name)}$`) }),
  });

const location = (page: Page) => page.locator('.breadcrumbs [aria-current="location"]');

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem('aae-layout'))
      localStorage.setItem('aae-layout', JSON.stringify({ inspector: true, bottom: false }));
  });
});

test('structure first: opening a project selects no file and lists the folder under a header of columns, with classes, unanalysed types and references as numbers', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const root = fixture();
  const agents = readFileSync(join(root, 'AGENTS.md'), 'utf8');
  await closeAll(page);
  await page.goto('/');
  await addProject(page, root);
  const pane = page.locator(`.scope-pane[data-scope="${root}"]`);
  await expect(pane).toBeVisible();
  await expect(location(page)).toHaveText('loja');
  await expect(page.locator('.inspector .inspector-head')).toHaveCount(0);
  await expect(page.locator('.tree-item.selected')).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: 'Estrutura de loja', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: 'Mapa de loja', exact: true })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  const structure = pane.getByRole('region', { name: 'Estrutura de loja' });
  await expect(pane.locator('.react-flow')).toHaveCount(0);
  await expect(structure.locator(':scope > .structure-root > li > .structure-row')).toHaveCount(9);
  await expect(
    structure.locator(':scope > .structure-root > li > .structure-row .structure-open'),
  ).toHaveText([
    '.claude',
    'docs',
    'memory',
    'servicos',
    'agent-architecture.json',
    'AGENTS.md',
    'build.sh',
    'CLAUDE.md',
    'package.json',
  ]);
  const columns = structure.locator('.structure-columns');
  await expect(columns.locator('.structure-summary')).toHaveText('');
  expect((await folderSummary(page)).kinds).toBe('4 pastas · 5 arquivos');
  await expect(columns.locator('.structure-heading')).toHaveText([
    'Classe',
    'Aponta para',
    'Citado por',
    'Observações',
  ]);
  await expect(columns.locator('.structure-heading', { hasText: 'Aponta para' })).toHaveAttribute(
    'title',
    /arquivos distintos/,
  );
  const visibleWords = await structure.evaluate((element) => {
    const words = { 'Aponta para': 0, 'Citado por': 0 };
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    for (let text = walker.nextNode(); text; text = walker.nextNode()) {
      const parent = text.parentElement;
      if (!parent || parent.closest('.visually-hidden')) continue;
      for (const word of Object.keys(words) as (keyof typeof words)[])
        if (text.nodeValue?.includes(word)) words[word]++;
    }
    return words;
  });
  expect(visibleWords).toEqual({ 'Aponta para': 1, 'Citado por': 1 });
  await expect(structure.locator('.structure-legend')).toHaveCount(0);

  await expect(row(structure, 'CLAUDE.md').locator('.structure-kind')).toHaveText('Instruções');
  await expect(row(structure, 'agent-architecture.json').locator('.structure-kind')).toHaveText(
    'Manifesto',
  );
  await expect(row(structure, 'package.json').locator('.structure-class')).toHaveText('');
  const script = row(structure, 'build.sh');
  await expect(script.locator('.structure-state')).toHaveText('outro tipo');
  await expect(script.locator('.structure-state')).toHaveAttribute(
    'title',
    /^Outro tipo \(\.sh\): as referências são procuradas só em \.md/,
  );
  const count = (item: Locator) => item.locator('.structure-count > [aria-hidden="true"]');
  const spoken = (item: Locator) => item.locator('.structure-count > .visually-hidden');
  await expect(count(script)).toHaveText(['–', '0']);
  await expect(spoken(script)).toHaveText(['aponta para: outro tipo', 'citado por 0 arquivos']);
  await expect(row(structure, 'CLAUDE.md').locator('.structure-state')).toHaveCount(0);
  const references = row(structure, 'CLAUDE.md').locator('.structure-count');
  // The sixth target, docs/deploy.md, is missing.
  await expect(count(row(structure, 'CLAUDE.md'))).toHaveText(['5 · 1 ausente', '1'], {
    useInnerText: true,
  });
  await expect(spoken(row(structure, 'CLAUDE.md'))).toHaveText([
    'aponta para 5 arquivos · 1 destino ausente',
    'citado por 1 arquivo',
  ]);
  await expect(count(row(structure, 'AGENTS.md'))).toHaveText(['1', '0']);
  await expect(count(row(structure, 'package.json'))).toHaveText(['0', '0']);
  await expect(row(structure, 'package.json').locator('.structure-count.is-zero')).toHaveCount(2);
  await expect(row(structure, 'servicos').locator('.structure-items')).toHaveText('1 item');
  await expect(count(row(structure, 'servicos'))).toHaveText(['0', '1 de fora']);
  await expect(row(structure, 'servicos').locator('.structure-outside')).toBeVisible();
  await expect(row(structure, 'servicos').locator('.structure-count').last()).toHaveAttribute(
    'title',
    'citado por 1 arquivo fora da pasta',
  );
  await expect(spoken(row(structure, 'servicos'))).toHaveText([
    'aponta para 0 arquivos fora da pasta',
    'citado por 1 arquivo fora da pasta',
  ]);
  const right = async (item: Locator) =>
    (await item.boundingBox())!.x + (await item.boundingBox())!.width;
  const heading = await right(columns.locator('.structure-heading', { hasText: 'Aponta para' }));
  for (const name of ['CLAUDE.md', 'AGENTS.md', 'package.json', 'build.sh'])
    expect(
      Math.abs((await right(row(structure, name).locator('.structure-count').first())) - heading),
      name,
    ).toBeLessThan(1);
  await expect(structure.locator('.structure-row')).toHaveCount(
    await structure.locator('[data-slot="marker"]').count(),
  );

  await structure.getByRole('button', { name: 'Mostrar conteúdo de servicos' }).click();
  await expect(row(structure, 'pagamentos').locator('.structure-own-entry')).toHaveText(
    'instruções próprias',
  );
  await expect(row(structure, 'pagamentos').locator('.structure-own-entry')).toHaveAttribute(
    'title',
    'Pasta com instruções próprias: CLAUDE.md',
  );
  await structure.getByRole('button', { name: 'Mostrar conteúdo de .claude' }).click();
  await structure.getByRole('button', { name: 'Mostrar conteúdo de skills' }).click();
  await structure.getByRole('button', { name: 'Mostrar conteúdo de revisar' }).click();
  await expect(row(structure, 'SKILL.md').locator('.structure-kind')).toHaveText('Skill');
  await expect(location(page)).toHaveText('loja');
  await structure.getByRole('button', { name: 'Ocultar conteúdo de .claude' }).click();
  await expect(row(structure, 'SKILL.md')).toHaveCount(0);

  await row(structure, 'memory').locator('.structure-open').click();
  await expect(location(page)).toHaveText('memory');
  const memory = pane.getByRole('region', { name: 'Estrutura de memory' });
  await expect(row(memory, 'MEMORY.md').locator('.structure-kind')).toHaveText('Memória');
  await expect(memory.getByRole('button', { name: 'Pasta acima: loja' })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('structure-memory-dark.png') });
  await memory.getByRole('button', { name: 'Pasta acima: loja' }).click();
  await expect(location(page)).toHaveText('loja');

  await row(structure, 'CLAUDE.md').locator('.structure-open').click();
  await expect(page.locator('.inspector h2')).toHaveText('CLAUDE.md');
  await expect(row(structure, 'CLAUDE.md')).toHaveClass(/is-selected/);
  await expect(
    page.getByRole('button', { name: 'Estrutura de loja', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Mapa de loja', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Mapa de loja', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(pane.locator('.file-tile.focused')).toContainText('CLAUDE.md');
  await expect(pane.locator('.structure-view')).toHaveCount(0);

  await page.getByRole('button', { name: 'Estrutura de loja' }).click();
  for (const [theme, next] of [
    ['dark', 'claro'],
    ['light', 'escuro'],
  ]) {
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    for (const [label, cell] of [
      ['name', row(structure, 'CLAUDE.md').locator('.structure-open > span')],
      ['class', row(structure, 'CLAUDE.md').locator('.structure-kind')],
      ['state', script.locator('.structure-state')],
      ['references', references.first()],
      ['header', structure.locator('.structure-heading').first()],
    ] as const)
      expect(await readable(cell), `${label} (${theme})`).toBeGreaterThanOrEqual(4.5);
    await page.screenshot({ path: test.info().outputPath(`structure-${theme}.png`) });
    await runMoreAction(page, `Ativar tema ${next}`);
  }
  expect(readFileSync(join(root, 'AGENTS.md'), 'utf8')).toBe(agents);
  expect(errors).toEqual([]);
});

test('structure first: Estrutura | Mapa per view, the map of a folder with omission count, the folder of a file with it marked, and history without extra steps', async ({
  page,
}) => {
  const root = fixture();
  for (let i = 0; i < 30; i++)
    writeFileSync(join(root, `docs/nota-${i}.md`), `# Nota ${i}\n[API](api.md)\n`);
  await closeAll(page);
  await page.goto('/');
  await addProject(page, root);
  const pane = page.locator(`.scope-pane[data-scope="${root}"]`);
  const structure = pane.getByRole('region', { name: 'Estrutura de loja' });
  await row(structure, 'docs').locator('.structure-open').click();
  await expect(location(page)).toHaveText('docs');
  const docs = pane.getByRole('region', { name: 'Estrutura de docs' });
  await expect(docs.locator('.structure-row')).toHaveCount(34);

  await page.getByRole('button', { name: 'Mapa de loja', exact: true }).click();
  await expect(pane.locator('.folder-map')).toBeVisible();
  await expect(pane.locator('.react-flow__node-file')).toHaveCount(24);
  await expect(pane.locator('.map-notes')).toHaveText('10 itens além do limite de 24 cartões');
  await expect(pane.locator('.folder-strip')).toHaveCount(0);
  expect(await folderSummary(page)).toMatchObject({
    title: 'Na pasta docs',
    items: '34',
  });
  await expect(pane.locator('.structure-view')).toHaveCount(0);

  await page.keyboard.press('Control+k');
  await page.getByLabel('Buscar arquivos').fill('docs/estilo.md');
  await page.locator(`.search-results button[title="${join(root, 'docs/estilo.md')}"]`).click();
  await page.getByRole('button', { name: 'Limpar busca' }).click();
  await expect(page.locator('.inspector h2')).toHaveText('estilo.md');
  await expect(page.getByRole('button', { name: 'Mapa de loja', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.getByRole('button', { name: 'Estrutura de loja', exact: true }).click();
  const marked = docs.locator('.structure-row.is-selected');
  await expect(marked).toHaveCount(1);
  await expect(marked.locator('.structure-open')).toHaveText('estilo.md');
  await expect(marked.locator('.structure-open')).toHaveAttribute('aria-current', 'true');
  await expect(marked).toBeInViewport();
  await expect(page.locator('.inspector h2')).toHaveText('estilo.md');

  await page.getByRole('button', { name: 'Voltar seleção' }).click();
  await expect(location(page)).toHaveText('docs');
  await expect(page.getByRole('button', { name: 'Mapa de loja', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.getByRole('button', { name: 'Voltar seleção' }).click();
  await expect(location(page)).toHaveText('loja');
  await expect(
    page.getByRole('button', { name: 'Estrutura de loja', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Avançar seleção' }).click();
  await page.getByRole('button', { name: 'Avançar seleção' }).click();
  await expect(page.locator('.inspector h2')).toHaveText('estilo.md');
  await expect(marked.locator('.structure-open')).toHaveText('estilo.md');
  await expect(page.getByRole('button', { name: 'Avançar seleção' })).toBeDisabled();
  await page.getByRole('button', { name: 'Reler projetos', exact: true }).click();
  await scanDone(page);
  await expect(
    page.getByRole('button', { name: 'Estrutura de loja', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  await expect(marked.locator('.structure-open')).toHaveText('estilo.md');
});

test('structure first: a file in a folder with its own entry stays in the one view; no action opens another view', async ({
  page,
}) => {
  const root = fixture();
  const nested = join(root, 'servicos/pagamentos');
  await closeAll(page);
  await page.goto('/');
  await addProject(page, root);
  const parent = page.locator(`.scope-pane[data-scope="${root}"]`);
  const child = page.locator(`.scope-pane[data-scope="${nested}"]`);
  await expect(parent).toBeVisible();
  await row(parent.getByRole('region', { name: 'Estrutura de loja' }), 'CLAUDE.md')
    .locator('.structure-open')
    .click();
  await page.getByRole('button', { name: 'Estrutura de loja', exact: true }).click();
  await page.getByRole('button', { name: 'Auditoria', exact: true }).click();
  await page.getByRole('button', { name: 'Comparar leituras', exact: true }).click();
  await page.getByRole('button', { name: 'Recolher painel inferior' }).click();
  await expect(page.locator('.scope-pane')).toHaveCount(1);
  await expect(page.locator('[data-view-id]')).toHaveCount(0);
  await expect(parent.locator('.scope-header')).toHaveCount(0);
  await expect(parent.locator('.scope-reason')).toHaveCount(0);

  await page.keyboard.press('Control+k');
  await page.getByLabel('Buscar arquivos').fill('runbook');
  await page.locator('.search-results button').first().click();
  await page.getByRole('button', { name: 'Limpar busca' }).click();
  await expect(location(page)).toHaveText('runbook.md');
  await expect(page.locator('.scope-pane')).toHaveCount(1);
  await expect(child).toHaveCount(0);
  const pagamentos = parent.getByRole('region', { name: 'Estrutura de pagamentos' });
  await expect(pagamentos.locator('.structure-row.is-selected .structure-open')).toHaveText(
    'runbook.md',
  );
  await expect(page.getByText(/Aberta automaticamente/)).toHaveCount(0);

  await page
    .getByRole('navigation', { name: 'Localização' })
    .getByRole('button', { name: 'pagamentos', exact: true })
    .click();
  await expect(page.locator('.inspector h2')).toHaveText('pagamentos');
  await expect(
    page.locator('.inspector').getByRole('button', { name: /ao lado|vista/i }),
  ).toHaveCount(0);
  await expect(page.locator('.scope-pane')).toHaveCount(1);
  await expect(page.locator('.tree-root')).toHaveCount(1);

  await page.getByRole('button', { name: 'Início', exact: true }).click();
  await expect(page.locator('.scope-pane')).toHaveCount(0);
  await page.keyboard.press('Control+k');
  await page.getByLabel('Buscar arquivos').fill('runbook');
  await page.locator('.search-results button').first().click();
  await expect(page.locator('.scope-pane')).toHaveCount(1);
  await expect(parent.locator('.file-tile.focused')).toContainText('runbook.md');
  await expect(parent.locator('.scope-reason')).toHaveCount(0);
});

test('vistas estáveis: a traced path takes the centre until it is cleared, and the view comes back', async ({
  page,
}) => {
  const root = fixture();
  await closeAll(page);
  await page.goto('/');
  await addProject(page, root);
  const view = page.locator(`.map-workspace > .scope-pane[data-scope="${root}"]`);
  const structure = page.getByRole('region', { name: 'Estrutura de loja' });
  await row(structure, 'servicos').locator('.structure-open').click();
  await row(page.getByRole('region', { name: 'Estrutura de servicos' }), 'pagamentos')
    .locator('.structure-open')
    .click();
  await expect(location(page)).toHaveText('pagamentos');
  await expect(page.locator('.scope-pane')).toHaveCount(1);

  await page.getByRole('button', { name: 'Caminho', exact: true }).click();
  await page.getByLabel('Arquivo de origem A').fill('loja/CLAUDE.md');
  await page.getByLabel('Arquivo de destino B').fill('memory/decisoes.md');
  await page.getByLabel('Arquivo de destino B').press('Enter');
  await expect(page.locator('.trace-summary')).toContainText('2 passos');
  const tracePane = page.getByRole('region', { name: 'Caminho', exact: true });
  await expect(tracePane).toBeVisible();
  await expect(page.locator('.map-workspace > *')).toHaveCount(1);
  await expect(view).toHaveCount(0);
  await expect(page.locator('[data-view-id]')).toHaveCount(0);
  await expect(page.locator('#top-view-mode .view-mode')).toHaveCount(0);
  await expect(tracePane.locator('.file-tile.traced')).toHaveCount(3);
  await tracePane.locator('.react-flow__node-file').filter({ hasText: 'MEMORY.md' }).click();
  await expect(page.locator('.inspector h2')).toHaveText('MEMORY.md');
  await expect(tracePane).toBeVisible();
  await expect(view).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath('trace-in-the-centre.png') });

  await page.getByRole('button', { name: 'Limpar caminho', exact: true }).click();
  await expect(tracePane).toHaveCount(0);
  await expect(view).toBeVisible();
  await expect(location(page)).toHaveText('MEMORY.md');
  await expect(
    page.getByRole('button', { name: 'Estrutura de loja', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.trace-summary')).toHaveCount(0);
  await expect(page.getByLabel('Arquivo de origem A')).toHaveValue('loja/CLAUDE.md');
  await page.getByRole('button', { name: 'Traçar', exact: true }).click();
  await expect(tracePane).toBeVisible();
  await expect(view).toHaveCount(0);
  await tracePane.getByRole('button', { name: 'Limpar caminho' }).click();
  await expect(tracePane).toHaveCount(0);
  await expect(view).toBeVisible();
  await expect(location(page)).toHaveText('MEMORY.md');
});

async function cutOnTheRight(pane: Locator) {
  const box = (await pane.locator('.react-flow').boundingBox())!;
  const tiles = await pane
    .locator('.react-flow__node-file')
    .evaluateAll((elements) => elements.map((element) => element.getBoundingClientRect().toJSON()));
  return tiles.filter(
    (tile: DOMRect) =>
      tile.left < box.x + box.width &&
      tile.top < box.y + box.height &&
      tile.bottom > box.y &&
      tile.right > box.x + box.width + 1,
  ).length;
}

test('vistas estáveis: switching view, mode or selection frames the map by width, without cutting tiles on the right, unless adjusted by hand', async ({
  page,
}) => {
  const root = fixture();
  for (let i = 0; i < 6; i++) writeFileSync(join(root, `extra-${i}.md`), `# Extra ${i}\n`);
  await closeAll(page);
  await page.goto('/');
  await addProject(page, root);
  const pane = page.locator(`.scope-pane[data-scope="${root}"]`);
  const structure = pane.getByRole('region', { name: 'Estrutura de loja' });
  await row(structure, 'docs').locator('.structure-open').click();
  await row(pane.getByRole('region', { name: 'Estrutura de docs' }), 'estilo.md')
    .locator('.structure-open')
    .click();
  await expect(page.locator('.inspector h2')).toHaveText('estilo.md');
  await page.getByRole('button', { name: 'Mapa de loja', exact: true }).click();
  await expect(pane.locator('.folder-map .file-tile.focused')).toContainText('estilo.md');
  await clickMarked(page);
  await expect.poll(() => pane.evaluate((element) => element.clientWidth)).toBeLessThan(1000);
  await expect(pane.locator('.file-tile.focused')).toContainText('estilo.md');
  await expect.poll(() => cutOnTheRight(pane)).toBe(0);
  for (const name of ['CLAUDE.md', 'estilo.md', 'checklist.md'])
    await expect(pane.locator('.react-flow__node-file').filter({ hasText: name })).toBeInViewport({
      ratio: 0.95,
    });
  await page.getByRole('button', { name: 'Voltar seleção' }).click();
  await page.getByRole('button', { name: 'Voltar seleção' }).click();
  await expect(location(page)).toHaveText('loja');
  await page.getByRole('button', { name: 'Mapa de loja', exact: true }).click();
  await expect(pane.locator('.folder-map')).toBeVisible();
  await expect.poll(() => cutOnTheRight(pane)).toBe(0);
  await page.getByRole('button', { name: 'Estrutura de loja', exact: true }).click();
  await page.getByRole('button', { name: 'Mapa de loja', exact: true }).click();
  await expect.poll(() => cutOnTheRight(pane)).toBe(0);
  await page.screenshot({ path: test.info().outputPath('framed-folder-map.png') });

  const zoom = () =>
    pane
      .locator('.react-flow__viewport')
      .evaluate((element) => new DOMMatrixReadOnly(getComputedStyle(element).transform).a);
  await pane.getByRole('button', { name: 'Aproximar mapa', exact: true }).click();
  await page.waitForTimeout(400);
  const manual = await zoom();
  await page.waitForTimeout(400);
  expect(Math.abs((await zoom()) - manual)).toBeLessThan(0.02);
});

test('structure first: an empty folder says "vazia"; a folder cut by the inventory limit never does', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const root = '/tmp/aae-structure-cut-fixture/cortes';
  const node = (relative: string, kind: string, extra: Record<string, unknown> = {}) => ({
    id: `${root}${relative ? `/${relative}` : ''}`,
    path: `${root}${relative ? `/${relative}` : ''}`,
    name: relative.split('/').at(-1) || 'cortes',
    relative: relative || '.',
    kind,
    status: 'resolved',
    root,
    roots: [root],
    ...extra,
  });
  const model = {
    savedCases: [{ path: root, name: 'cortes', available: true }],
    roots: [{ path: root, name: 'cortes', parent: null, level: 0, entries: [`${root}/AGENTS.md`] }],
    nodes: [
      node('', 'directory', { listing: 'complete', omitted: 5 }),
      node('AGENTS.md', 'entry', { analysis: 'parsed', lines: 1 }),
      node('cortada', 'directory', { listing: 'unread', omitted: 3 }),
      node('parcial', 'directory', { listing: 'partial', omitted: 2 }),
      node('parcial/a.md', 'file', { analysis: 'parsed', lines: 1 }),
      node('vazia', 'directory', { listing: 'complete', omitted: 0 }),
    ],
    edges: [],
    objects: [],
    issues: [],
    signals: [],
    notes: {},
    expected: {},
    restoreErrors: [],
    delta: null,
    scope: { source: null, patterns: [] },
    stats: {
      files: 2,
      parsed: 2,
      edges: 0,
      entries: 1,
      inventory: {
        complete: false,
        lookupComplete: true,
        omitted: 5,
        omittedFiles: 5,
        byTopLevel: [],
      },
    },
    policy: { excluded: [], maxNodes: 5, maxFileBytes: 1048576, maxTextBytes: 33554432, ai: false },
  };
  await page.route('**/api/**', (route) => {
    const path = new URL(route.request().url()).pathname.slice('/api/'.length);
    if (path === 'session')
      return route.fulfill({
        json: { token: 'test-session', home: '/tmp', defaultParent: '/tmp' },
      });
    if (path === 'workspace' || path === 'refresh') return route.fulfill({ json: model });
    if (path === 'content') return route.fulfill({ json: { text: '# x', truncated: false } });
    return route.fulfill({ status: 404, json: { error: `Operação inesperada ${path}` } });
  });
  await page.goto('/');
  await enterProject(page, 'cortes');
  const structure = page.getByRole('region', { name: 'Estrutura de cortes' }).first();
  const name = (folder: string) => row(structure, folder).locator('.structure-name');

  await expect(row(structure, 'vazia').locator('.structure-items')).toHaveText('vazia');
  await expect(row(structure, 'vazia').locator('.structure-listing')).toHaveCount(0);
  await expect(row(structure, 'parcial').locator('.structure-items')).toHaveCount(0);
  for (const [folder, text] of [
    ['cortada', 'não lida · 3 itens no disco'],
    ['parcial', 'lida em parte · 2 itens fora'],
  ]) {
    const listing = row(structure, folder).locator('.structure-listing');
    await expect(listing).toHaveText(text);
    await expect(listing.locator('svg')).toHaveCount(0);
    await expect(listing).toHaveAttribute('title', /limite de itens/);
    await expect(name(folder)).not.toContainText('vazia');
    await expect(name(folder)).not.toContainText('0 itens');
  }
  await expect(structure.getByText('0 itens')).toHaveCount(0);
  const listing = row(structure, 'cortada').locator('.structure-listing');
  const colors = await listing.evaluate((element) => {
    const probe = document.createElement('span');
    probe.style.color = 'var(--tone-warning)';
    document.body.append(probe);
    const warning = getComputedStyle(probe).color;
    probe.remove();
    return { text: getComputedStyle(element).color, warning };
  });
  expect(colors.text).toBe(colors.warning);
  expect(await readable(listing)).toBeGreaterThanOrEqual(4.5);
  await page.screenshot({ path: test.info().outputPath('structure-cut-folders.png') });

  await page.setViewportSize({ width: 749, height: 396 });
  await expect
    .poll(() => structure.evaluate((element) => element.scrollWidth - element.clientWidth))
    .toBeLessThanOrEqual(0);
  await expect(row(structure, 'parcial').locator('.structure-listing')).toBeVisible();
  await expect(
    structure.locator('.structure-heading', { hasText: 'Observações' }),
  ).toBeInViewport();
  await page.screenshot({ path: test.info().outputPath('structure-cut-folders-compact.png') });
  await page.setViewportSize({ width: 1280, height: 720 });

  await row(structure, 'cortada').locator('.structure-open').click();
  const inside = page.getByRole('region', { name: 'Estrutura de cortada' }).first();
  await expect(inside.locator('.structure-empty')).toContainText(
    'Pasta não lida · 3 itens no disco',
  );
  await expect(inside.locator('.structure-summary .structure-listing')).toHaveText(
    'não lida · 3 itens no disco',
  );
  await expect(inside).not.toContainText('vazia');
  expect(errors).toEqual([]);
});
