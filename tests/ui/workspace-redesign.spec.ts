import { expect, test, type Page } from '@playwright/test';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runMoreAction, runProjectsAction } from './more-menu';
import { sessionHeaders } from './helpers';

async function resetWorkspace(page: Page) {
  const headers = await sessionHeaders(page);
  const previous = await (await page.request.get('/api/workspace', { headers })).json();
  for (const root of previous.roots)
    await page.request.post('/api/close', { headers, data: { path: root.path } });
  return headers;
}

async function openFixture(page: Page) {
  const root = mkdtempSync(join(tmpdir(), 'aae-workspace-redesign-'));
  const files = {
    'AGENTS.md':
      '# Entrada\n[Alpha](alpha/context.md)\n[Beta](beta/context.md)\n[Gamma](gamma/context.md)\n',
    'alpha/AGENTS.md': '# Alpha\n[Contexto](context.md)\n',
    'alpha/context.md':
      '# Contexto Alpha\nTexto exclusivo da seleção Alpha.\n\n' +
      Array.from(
        { length: 30 },
        (_, index) => `${index + 1}. Uma observação documental sobre o contexto do agente.\n`,
      ).join(''),
    'beta/CLAUDE.md': '# Beta\n[Contexto](context.md)\n',
    'beta/context.md': '# Contexto Beta\nTexto exclusivo da seleção Beta.\n',
    'gamma/AGENTS.md': '# Gamma\n[Contexto](context.md)\n',
    'gamma/context.md': '# Contexto Gamma\nTexto exclusivo da seleção Gamma.\n',
    'agent-architecture.json': JSON.stringify(
      {
        version: 1,
        relationships: [{ source: 'AGENTS.md', target: 'alpha/context.md', type: 'reads' }],
      },
      null,
      2,
    ),
  };
  for (const child of ['alpha', 'beta', 'gamma']) mkdirSync(join(root, child));
  for (const [name, body] of Object.entries(files)) writeFileSync(join(root, name), body);
  await resetWorkspace(page);
  await page.goto('/');
  await runProjectsAction(page, 'Adicionar pasta');
  await page.getByLabel('Caminho da pasta').fill(root);
  await page.getByRole('button', { name: 'Abrir esta pasta' }).click();
  return { root, files };
}

async function selectFile(page: Page, path: string) {
  await page.keyboard.press('Control+k');
  await page.getByLabel('Buscar arquivos').fill(path);
  await page.locator(`.search-results button[title="${path}"]`).click();
  await page.getByRole('button', { name: 'Limpar busca' }).click();
}

test('workspace redesign: selection reads on the right, manifest evidence and drafts remain tied to real files', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const { root, files } = await openFixture(page);
  await page.locator('.structure-open', { hasText: 'AGENTS.md' }).click();
  const listing = readdirSync(root).sort();
  const inspector = page.locator('.inspector');
  await expect(inspector.locator('.source-code')).toContainText('# Entrada');
  await expect(inspector.locator('.source-code [data-line="2"]')).toContainText(
    '[Alpha](alpha/context.md)',
  );
  await expect(page.locator('.app-footer')).toBeVisible();
  await expect(page.locator('.bottom-panel .source-code')).toHaveCount(0);

  await inspector.getByRole('tab', { name: 'Anotações', exact: true }).click();
  await page
    .getByLabel('Anotação do arquivo')
    .fill('Rascunho da entrada, fora da raiz inspecionada.');
  await selectFile(page, join(root, 'alpha/context.md'));
  await expect(inspector.locator('.source-code')).toContainText(
    'Texto exclusivo da seleção Alpha.',
  );
  await selectFile(page, join(root, 'AGENTS.md'));
  await inspector.getByRole('tab', { name: 'Anotações', exact: true }).click();
  await expect(page.getByLabel('Anotação do arquivo')).toHaveValue(
    'Rascunho da entrada, fora da raiz inspecionada.',
  );
  await page.getByRole('button', { name: 'Salvar anotação' }).click();
  await expect(page.locator('.save-status')).toHaveText('');

  await inspector.getByRole('tab', { name: 'Evidências', exact: true }).click();
  await inspector
    .locator('.evidence-item')
    .filter({ hasText: 'Relação declarada' })
    .getByRole('button', { name: 'Ler evidência em agent-architecture.json', exact: true })
    .click();
  await expect(inspector.locator('.source-path')).toContainText(
    join(root, 'agent-architecture.json'),
  );
  await expect(inspector.locator('.highlight-line')).toHaveAttribute('data-line', '5');
  await expect(inspector.locator('.highlight-line')).toContainText('"source": "AGENTS.md"');
  await expect(inspector.locator('.source-code')).toContainText('"target": "alpha/context.md"');
  await selectFile(page, join(root, 'beta/context.md'));
  await expect(inspector.locator('.inspector-head h2')).toHaveAttribute(
    'title',
    join(root, 'beta/context.md'),
  );
  await expect(inspector.locator('.source-path')).toHaveCount(0);
  await expect(inspector.locator('.source-code')).toContainText('Texto exclusivo da seleção Beta.');
  await expect(inspector.locator('.highlight-line')).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath('workspace-right-reader.png') });

  for (const [name, body] of Object.entries(files))
    expect(readFileSync(join(root, name), 'utf8')).toBe(body);
  expect(readdirSync(root).sort()).toEqual(listing);
  expect(errors).toEqual([]);
});

test('workspace redesign: welcome and tool dock remain aligned in both themes and compact windows', async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: 'light' });
  const headers = await resetWorkspace(page);
  const closed = mkdtempSync(join(tmpdir(), 'aae-workspace-redesign-saved-'));
  writeFileSync(join(closed, 'AGENTS.md'), '# Salvo\n');
  for (const operation of ['open', 'close'])
    expect(
      (await page.request.post(`/api/${operation}`, { headers, data: { path: closed } })).status(),
    ).toBe(200);
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  const home = page.locator('.home');
  await expect(home).toBeVisible();
  await expect(page.locator(`.home-row[data-project="${closed}"]`)).toBeVisible();
  for (const size of [
    { width: 1536, height: 960 },
    { width: 749, height: 396 },
  ]) {
    await page.setViewportSize(size);
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            document.documentElement.scrollWidth <= innerWidth &&
            document.documentElement.scrollHeight <= innerHeight,
        ),
      )
      .toBe(true);
    const actions = page.locator('.welcome-actions').getByRole('button');
    for (const button of await actions.all()) await expect(button).toBeInViewport({ ratio: 1 });
    const saved = page.locator('.home-row').getByRole('button');
    for (const button of (await saved.all()).slice(0, 4)) {
      await button.scrollIntoViewIfNeeded();
      await expect(button).toBeInViewport({ ratio: 1 });
    }
    await page.screenshot({ path: test.info().outputPath(`workspace-welcome-${size.width}.png`) });
  }
  await runMoreAction(page, 'Ativar tema claro');
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await expect(home).toBeVisible();
  await runProjectsAction(page, 'Nova arquitetura');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await runMoreAction(page, 'Ativar tema escuro');
  await page.emulateMedia({ colorScheme: 'light' });
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});

test('workspace redesign: a delayed file read never replaces the newer right-hand selection', async ({
  page,
}) => {
  const { root } = await openFixture(page);
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  let reading = false;
  await page.route(
    `**/api/content?path=${encodeURIComponent(join(root, 'alpha/context.md'))}`,
    async (route) => {
      const response = await route.fetch();
      reading = true;
      await pending;
      await route.fulfill({ response });
    },
  );
  await selectFile(page, join(root, 'alpha/context.md'));
  await expect.poll(() => reading).toBe(true);
  await selectFile(page, join(root, 'beta/context.md'));
  await expect(page.locator('.inspector .source-code')).toContainText(
    'Texto exclusivo da seleção Beta.',
  );
  const staleResponse = page.waitForResponse((response) =>
    response.url().includes(encodeURIComponent(join(root, 'alpha/context.md'))),
  );
  release();
  await staleResponse;
  await expect(page.locator('.inspector .inspector-head h2')).toHaveAttribute(
    'title',
    join(root, 'beta/context.md'),
  );
  await expect(page.locator('.inspector .source-code')).not.toContainText(
    'Texto exclusivo da seleção Alpha.',
  );
});

test('workspace redesign: a complete trace temporarily takes priority over an active highlight', async ({
  page,
}) => {
  const { root } = await openFixture(page);
  await selectFile(page, join(root, 'alpha/context.md'));
  await page.getByRole('button', { name: /^Filtros do mapa(?: · \d+)?$/ }).click();
  await page.getByLabel('Nome do filtro', { exact: true }).fill('Só Alpha');
  await page.getByRole('button', { name: 'Salvar e destacar', exact: true }).click();
  await expect(
    page.getByRole('region', { name: 'Vista do filtro Só Alpha', exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Caminho', exact: true }).click();
  await page.getByLabel('Arquivo de origem A').fill(join(root, 'AGENTS.md'));
  await page.getByLabel('Arquivo de destino B').fill(join(root, 'gamma/context.md'));
  await page.getByRole('button', { name: 'Traçar', exact: true }).click();
  await expect(page.locator('.trace-summary')).toContainText('1 passo');
  const trace = page.getByRole('region', { name: 'Caminho', exact: true });
  await expect(trace).toBeVisible();
  await expect(
    trace.locator('.file-tile .tile-name strong[title="' + join(root, 'gamma/context.md') + '"]'),
  ).toHaveCount(1);
  await expect(trace.locator('.trace-bundle')).toHaveCount(1);
  await expect(
    page.getByRole('region', { name: 'Vista do filtro Só Alpha', exact: true }),
  ).toHaveCount(0);
  await page.getByRole('button', { name: 'Caminho', exact: true }).click();
  await expect(
    page.getByRole('region', { name: 'Vista do filtro Só Alpha', exact: true }),
  ).toBeVisible();
});

test('workspace redesign: the trace and the filters take the centre one at a time, and their × gives back what was there', async ({
  page,
}) => {
  const { root } = await openFixture(page);
  const name = root.split('/').at(-1)!;
  await selectFile(page, join(root, 'alpha/context.md'));
  await runMoreAction(page, 'Recolher painéis');
  const centre = page.locator('.map-workspace');
  const view = centre.locator('.scope-pane');
  const location = page.locator('.breadcrumbs [aria-current="location"]');
  await expect(view).toHaveAttribute('data-scope', root);
  await expect(location).toHaveText('context.md');
  await expect(
    page.getByRole('button', { name: `Estrutura de ${name}`, exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: /^Filtros do mapa(?: · \d+)?$/ }).click();
  await page.getByLabel('Nome do filtro', { exact: true }).fill('Contexto filtrado');
  await page.getByRole('button', { name: 'Salvar e abrir vista', exact: true }).click();
  const filtered = page.getByRole('region', {
    name: 'Vista do filtro Contexto filtrado',
    exact: true,
  });
  await expect(filtered).toBeVisible();
  await expect(centre.locator(':scope > *')).toHaveCount(1);
  await expect(page.locator('#top-view-mode .view-mode')).toHaveCount(0);
  await page.getByRole('button', { name: 'Caminho', exact: true }).click();
  await page.getByLabel('Arquivo de origem A').fill(join(root, 'AGENTS.md'));
  await page.getByLabel('Arquivo de destino B').fill(join(root, 'gamma/context.md'));
  await page.getByRole('button', { name: 'Traçar', exact: true }).click();
  const trace = page.getByRole('region', { name: 'Caminho', exact: true });
  await expect(trace).toBeVisible();
  await expect(filtered).toHaveCount(0);
  await expect(centre.locator(':scope > *')).toHaveCount(1);
  await trace.getByRole('button', { name: 'Limpar caminho', exact: true }).click();
  await expect(trace).toHaveCount(0);
  await expect(filtered).toBeVisible();
  await filtered
    .getByRole('button', { name: 'Fechar vista Contexto filtrado', exact: true })
    .click();
  await expect(filtered).toHaveCount(0);
  await expect(view).toHaveAttribute('data-scope', root);
  await expect(location).toHaveText('context.md');
  await expect(
    page.getByRole('button', { name: `Estrutura de ${name}`, exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  await page.screenshot({ path: test.info().outputPath('workspace-filter-trace-back.png') });
});

test('workspace redesign: a filter chosen over the trace closes the panel of the Trace; its × gives back the view, and Caminho the trace', async ({
  page,
}) => {
  const { root } = await openFixture(page);
  await selectFile(page, join(root, 'alpha/context.md'));
  const view = page.locator('.map-workspace .scope-pane');
  await page.getByRole('button', { name: 'Caminho', exact: true }).click();
  await page.getByLabel('Arquivo de origem A').fill(join(root, 'AGENTS.md'));
  await page.getByLabel('Arquivo de destino B').fill(join(root, 'gamma/context.md'));
  await page.getByRole('button', { name: 'Traçar', exact: true }).click();
  const trace = page.getByRole('region', { name: 'Caminho', exact: true });
  await expect(trace).toBeVisible();
  await page.getByRole('button', { name: /^Filtros do mapa(?: · \d+)?$/ }).click();
  await page.getByLabel('Nome do filtro', { exact: true }).fill('Sobre o caminho');
  await page.getByRole('button', { name: 'Salvar e destacar', exact: true }).click();
  const filtered = page.getByRole('region', {
    name: 'Vista do filtro Sobre o caminho',
    exact: true,
  });
  await expect(filtered).toBeVisible();
  await expect(trace).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Caminho', exact: true })).toHaveAttribute(
    'aria-expanded',
    'false',
  );
  await filtered.getByRole('button', { name: /^Fechar/ }).click();
  await expect(filtered).toHaveCount(0);
  await expect(view).toHaveAttribute('data-scope', root);
  await page.getByRole('button', { name: 'Caminho', exact: true }).click();
  await expect(trace).toBeVisible();
  await expect(page.locator('.trace-summary')).toContainText('1 passo');
});

test('workspace redesign: long source remains readable beside the view with compact tools and light dialogs', async ({
  page,
}) => {
  const { root } = await openFixture(page);
  await page.setViewportSize({ width: 1512, height: 806 });
  await selectFile(page, join(root, 'alpha/context.md'));
  await expect(page.locator('.inspector .source-code')).toContainText(
    '30. Uma observação documental',
  );
  await page
    .getByRole('button', { name: `Mapa de ${root.split('/').at(-1)}`, exact: true })
    .click();
  await expect(page.locator('.map-workspace .react-flow')).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('workspace-reader-desktop.png') });
  await page.setViewportSize({ width: 749, height: 396 });
  await expect(page.locator('.inspector .source-code')).toContainText(
    '30. Uma observação documental',
  );
  await expect(page.locator('.inspector-scroll')).toBeInViewport({ ratio: 0.99 });
  await page.locator('.source-code [data-line="33"]').scrollIntoViewIfNeeded();
  await expect(page.locator('.source-code [data-line="33"]')).toBeInViewport({ ratio: 1 });
  await expect(page.locator('.app-footer')).toBeInViewport({ ratio: 0.99 });
  await page.screenshot({ path: test.info().outputPath('workspace-reader-compact.png') });
  await runMoreAction(page, 'Ativar tema claro');
  await expect(page.locator('.react-flow').first()).toHaveClass(/light/);
  await runProjectsAction(page, 'Nova arquitetura');
  await expect(page.getByRole('dialog')).toBeInViewport({ ratio: 0.99 });
  await page.screenshot({ path: test.info().outputPath('workspace-dialog-light.png') });
  await page.keyboard.press('Escape');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
});
