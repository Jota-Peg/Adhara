import { expect, test } from '@playwright/test';
import { showAudit } from './audit-list';
import {
  mkdirSync,
  writeFileSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  lstatSync,
  statSync,
  existsSync,
  realpathSync,
} from 'node:fs';
import { createHash } from 'node:crypto';
import { basename, delimiter, dirname, join, relative, isAbsolute } from 'node:path';
import { homedir, tmpdir } from 'node:os';
import { menuButton, runMoreAction, runProjectsAction } from './more-menu';
import { enterProject, sessionHeaders, setAs, showFileMap, writeTree } from './helpers';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem('aae-layout'))
      localStorage.setItem('aae-layout', JSON.stringify({ inspector: true, bottom: false }));
  });
});

test('open, inspect, trace, annotate, audit, nested roots and create real files', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const { token: sessionToken, home } = await (await page.request.get('/api/session')).json();
  const sessionHeaders = { 'X-AAE-Token': sessionToken };
  const previous = await (
    await page.request.get('/api/workspace', { headers: sessionHeaders })
  ).json();
  for (const root of previous.roots)
    await page.request.post('/api/close', { headers: sessionHeaders, data: { path: root.path } });
  const folder = mkdtempSync(join(tmpdir(), 'aae-browser-'));
  const project = join(folder, 'research-agent');
  mkdirSync(join(project, 'memory'), { recursive: true });
  mkdirSync(join(project, 'tools'));
  writeFileSync(
    join(project, 'AGENTS.md'),
    '# Research assistant\n\n[Context](memory/context.md)\n[Tools](tools/search.md)\n[Missing](missing.md)\n',
  );
  writeFileSync(join(project, 'memory/context.md'), '# Context\n\n[Search](../tools/search.md)\n');
  writeFileSync(join(project, 'tools/search.md'), '# Search\n\nRead-only search.\n');
  writeFileSync(
    join(project, 'memory/CLAUDE.md'),
    '# Memory instructions\n[Context](context.md)\n',
  );
  const before = readFileSync(join(project, 'AGENTS.md'), 'utf8');
  await page.route(
    (url) => url.pathname === '/api/directories' && url.searchParams.get('path') === home,
    async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 250));
      await route.continue();
    },
  );
  await page.goto('/');
  await runProjectsAction(page, 'Adicionar pasta');
  await page.getByRole('textbox', { name: 'Caminho da pasta' }).fill(project);
  await page.getByRole('button', { name: 'Abrir esta pasta' }).click();
  await page.locator('.structure-open', { hasText: 'AGENTS.md' }).click();
  await expect(page.locator('.inspector h2')).toHaveText('AGENTS.md');
  await page.getByRole('button', { name: 'Relações', exact: true }).click();
  await expect(page.locator('.relation-heading').first()).toContainText('Para onde aponta');
  await expect(page.locator('.relation-list').first()).toContainText('context.md');
  await showFileMap(page);
  await expect(page.locator('.react-flow__node-file')).not.toHaveCount(0);
  await page.locator('.react-flow__node-file').filter({ hasText: 'context.md' }).click();
  await expect(page.locator('.inspector h2')).toHaveText('context.md');
  await page.getByRole('button', { name: 'Relações', exact: true }).click();
  await expect(page.locator('.relation-list').last()).toContainText('AGENTS.md');
  await page.getByRole('button', { name: 'Voltar seleção' }).click();
  await expect(page.locator('.inspector h2')).toHaveText('AGENTS.md');
  await page.screenshot({ path: test.info().outputPath('workspace.png') });
  await expect(page.locator('.file-details')).toHaveCount(0);
  await setAs(page, 'A');
  await page.getByLabel('Arquivo de destino B').fill(join(project, 'tools/search.md'));
  await page.getByRole('button', { name: 'Traçar', exact: true }).click();
  await expect(page.locator('.trace-summary')).toContainText('1 passo');
  await page.getByLabel('Arquivo de origem A').fill(join(project, 'tools/search.md'));
  await page.getByLabel('Arquivo de destino B').fill(join(project, 'AGENTS.md'));
  await page.getByRole('button', { name: 'Traçar', exact: true }).click();
  await expect(page.locator('.bottom-content')).toHaveText('Nenhum caminho seguindo as setas.');
  await page.getByLabel('Direção do caminho').selectOption('undirected');
  await page.getByRole('button', { name: 'Traçar', exact: true }).click();
  await expect(page.locator('.trace-result')).toContainText('sentido inverso');
  await page.getByRole('button', { name: 'Anotações', exact: true }).click();
  await page
    .getByRole('textbox', { name: 'Anotação do arquivo' })
    .fill('Revisar as fontes deste agente.');
  await page.getByRole('button', { name: 'Salvar anotação' }).click();
  await expect
    .poll(async () => {
      const token = (await (await page.request.get('/api/session')).json()).token;
      const model = await (
        await page.request.get('/api/workspace', { headers: { 'X-AAE-Token': token } })
      ).json();
      return model.notes[join(project, 'AGENTS.md')];
    })
    .toBe('Revisar as fontes deste agente.');
  await page.reload();
  await enterProject(page);
  await page.locator('.explorer').getByTitle(join(project, 'AGENTS.md'), { exact: true }).click();
  await page.getByRole('button', { name: 'Anotações', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Anotação do arquivo' })).toHaveValue(
    'Revisar as fontes deste agente.',
  );
  await page.getByRole('button', { name: 'Auditoria', exact: true }).first().click();
  await expect(page.locator('.audit-content')).toContainText('missing.md');
  await runProjectsAction(page, 'Adicionar pasta');
  await page.getByRole('textbox', { name: 'Caminho da pasta' }).fill(join(project, 'memory'));
  await page.getByRole('button', { name: 'Abrir esta pasta' }).click();
  await expect(page.locator('.root-meta').last()).toContainText('+1 nível');
  await expect(page.locator(`.scope-pane[data-scope="${join(project, 'memory')}"]`)).toHaveCount(1);
  await expect(page.locator('.scope-parent')).toHaveCount(0);
  await runProjectsAction(page, 'Adicionar pasta');
  await page.getByLabel('Caminho da pasta').fill(project);
  await page.getByRole('button', { name: 'Abrir esta pasta' }).click();
  await expect(page.locator('.breadcrumbs [aria-current="location"]')).toHaveText('research-agent');
  await page.locator('.tree-item', { hasText: 'context.md' }).last().click();
  await page.getByRole('button', { name: 'Relações', exact: true }).click();
  await expect(page.locator('.relation-list').last()).toContainText('AGENTS.md');
  await page.getByRole('button', { name: 'Arquivo', exact: true }).click();
  await expect(page.locator('.source-code')).toContainText('# Context');
  expect(readFileSync(join(project, 'AGENTS.md'), 'utf8')).toBe(before);

  await runProjectsAction(page, 'Nova arquitetura');
  await page.getByLabel('Pasta pai').fill(folder);
  await page.getByLabel('Nome da nova pasta').fill('created-architecture');
  await page.getByRole('button', { name: 'Adicionar arquivo' }).click();
  await page.getByRole('textbox', { name: 'Nome do arquivo 4' }).fill('pesquisa');
  await page.getByLabel('Tipo do arquivo 4').selectOption('tool');
  await page.getByRole('button', { name: 'Conectar arquivos' }).click();
  await page.getByLabel('Destino da relação 3').selectOption('pesquisa');
  await page.getByRole('button', { name: 'Revisar arquivos' }).click();
  await expect(page.locator('.blueprint')).toContainText('tool/pesquisa.md');
  expect(readdirSync(folder)).not.toContain('created-architecture');
  await page.screenshot({ path: test.info().outputPath('create-preview.png') });
  await page.getByRole('button', { name: 'Criar e abrir' }).click();
  await expect(page.locator('.tree-root', { hasText: 'created-architecture' })).toBeVisible();
  expect(statSync(join(folder, 'created-architecture/AGENTS.md')).isFile()).toBeTruthy();
  expect(readFileSync(join(folder, 'created-architecture/agent/assistente.md'), 'utf8')).toContain(
    '../tool/pesquisa.md',
  );
  const created = page.getByRole('listitem', { name: 'Projeto created-architecture' });
  await created.getByRole('button', { name: 'Expandir pasta tool' }).click();
  await expect(created.getByRole('button', { name: 'pesquisa.md' })).toBeVisible();
  expect(readdirSync(join(folder, 'created-architecture'))).not.toContain(
    'agent-architecture.json',
  );
  await page.setViewportSize({ width: 749, height: 396 });
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          document.documentElement.scrollWidth <= window.innerWidth &&
          document.documentElement.scrollHeight <= window.innerHeight,
      ),
    )
    .toBe(true);
  await expect(menuButton(page, 'Projetos')).toBeInViewport({ ratio: 1 });
  await expect(menuButton(page, 'Mais')).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: test.info().outputPath('compact-window.png') });
  expect(errors).toEqual([]);
});

function copyInventory(root: string) {
  const MAX_ENTRIES = 5000;
  const MAX_HASHED_FILE = 1 << 20;
  const MAX_HASHED_TOTAL = 64 << 20;
  const rows: Record<string, string> = {};
  const unhashed = new Set<string>();
  let hashedBytes = 0;
  let truncated = false;
  const pending = [''];
  while (pending.length) {
    if (Object.keys(rows).length >= MAX_ENTRIES) {
      truncated = true;
      break;
    }
    const path = pending.pop()!;
    const full = path ? join(root, path) : root;
    const info = lstatSync(full);
    if (info.isDirectory()) {
      rows[path || '.'] = `d:${info.mtimeMs}`;
      if (path && ['.git', 'node_modules'].includes(basename(path))) continue;
      for (const name of readdirSync(full).sort().reverse())
        pending.push(path ? join(path, name) : name);
    } else if (info.isFile()) {
      let digest = '';
      if (info.size <= MAX_HASHED_FILE && hashedBytes + info.size <= MAX_HASHED_TOTAL) {
        digest = createHash('sha256').update(readFileSync(full)).digest('hex');
        hashedBytes += info.size;
      } else unhashed.add(path);
      rows[path] = `f:${info.size}:${info.mtimeMs}:${digest}`;
    } else if (info.isSymbolicLink()) rows[path] = `l:${readlinkSync(full)}:${info.mtimeMs}`;
    else rows[path] = `o:${info.mode}`;
  }
  const digest = createHash('sha256').update(JSON.stringify(rows)).digest('hex');
  return {
    rows,
    digest,
    entries: Object.keys(rows).length,
    hashedBytes,
    unhashed: unhashed.size,
    truncated,
  };
}

function inside(path: string, parent: string) {
  const rest = relative(parent, path);
  return rest === '' || (!rest.startsWith('..') && !isAbsolute(rest));
}

test('Optional run on a real directory copy (AAE_REAL_COPY)', async ({ page }) => {
  test.setTimeout(180000);
  const configuredRoot = process.env.AAE_REAL_COPY;
  test.skip(!configuredRoot, 'No copy given; set AAE_REAL_COPY to run this scenario.');
  const candidate = configuredRoot!;
  expect(existsSync(candidate), 'AAE_REAL_COPY must point to an existing directory').toBe(true);
  expect(statSync(candidate).isDirectory(), 'AAE_REAL_COPY must be a directory').toBe(true);
  const root = realpathSync(candidate);
  for (const raw of (process.env.AAE_PROTECTED_PATHS ?? '').split(delimiter)) {
    if (!raw.trim()) continue;
    const entry = raw === '~' || raw.startsWith('~/') ? join(homedir(), raw.slice(1)) : raw;
    const real = existsSync(entry) ? realpathSync(entry) : entry;
    expect(inside(root, real), 'The copy must not be inside AAE_PROTECTED_PATHS').toBe(false);
  }
  const before = copyInventory(root);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const headers = await sessionHeaders(page);
  const workspace = async () => (await page.request.get('/api/workspace', { headers })).json();
  for (const opened of (await workspace()).roots)
    await page.request.post('/api/close', { data: { path: opened.path }, headers });
  await page.goto('/');
  await runProjectsAction(page, 'Adicionar pasta');
  await page.getByRole('textbox', { name: 'Caminho da pasta' }).fill(root);
  const start = Date.now();
  await page.getByRole('button', { name: 'Abrir esta pasta' }).click();
  await expect
    .poll(async () => (await workspace()).roots.some((r: { path: string }) => r.path === root), {
      timeout: 30000,
    })
    .toBe(true);
  type Node = { id: string; name: string; relative: string; status: string; kind: string };
  type Edge = { source: string; target: string };
  const model = await workspace();
  const opened = model.roots.find((r: { path: string }) => r.path === root);
  const entry: string | undefined = opened.entries[0];
  expect(entry, 'A cópia precisa de um AGENTS.md ou CLAUDE.md').toBeTruthy();
  expect(['AGENTS.md', 'CLAUDE.md']).toContain(basename(entry!));
  const nodes = new Map<string, Node>(model.nodes.map((node: Node) => [node.id, node]));
  const reference = (model.edges as Edge[])
    .filter((edge) => edge.source === entry && edge.target !== entry)
    .map((edge) => nodes.get(edge.target))
    .find((node) => node && node.status === 'resolved' && inside(node.id, root));
  expect(reference, 'A entrada precisa de ao menos uma referência resolvida na cópia').toBeTruthy();
  await expect(page.getByRole('region', { name: `Estrutura de ${basename(root)}` })).toBeVisible({
    timeout: 30000,
  });
  await page.getByRole('textbox', { name: 'Buscar arquivos' }).fill(relative(root, entry!));
  await page.locator(`.search-results button[title="${entry}"]`).click();
  await page.getByRole('textbox', { name: 'Buscar arquivos' }).fill('');
  await expect(page.locator('.inspector h2')).toHaveText(basename(entry!), { timeout: 30000 });
  await page.getByRole('button', { name: 'Relações', exact: true }).click();
  await expect(page.locator('.relation-list').first()).toContainText(reference!.name);
  await page.getByRole('button', { name: 'Arquivo', exact: true }).click();
  const firstLine = readFileSync(entry!, 'utf8')
    .split('\n')
    .map((line) => line.trim())
    .find(Boolean);
  if (firstLine) await expect(page.locator('.source-code')).toContainText(firstLine.slice(0, 60));
  await page.getByRole('button', { name: 'Auditoria', exact: true }).first().click();
  await expect(page.locator('.audit-content')).toBeVisible();
  await expect(page.locator('details.audit-counting')).toHaveCount(0);
  if ((model.issues as { code: string }[]).some((issue) => issue.code === 'limit')) {
    await showAudit(page, 'Avisos', 'limit');
    await expect(page.locator('.audit-content')).toContainText('limite');
  }
  const nested = (opened.entries as string[]).find((path) => dirname(path) !== root);
  const child = nested
    ? join(root, relative(root, nested).split('/')[0])
    : readdirSync(root, { withFileTypes: true })
        .filter((item) => item.isDirectory() && !item.name.startsWith('.'))
        .map((item) => join(root, item.name))
        .sort()[0];
  if (child) {
    await runProjectsAction(page, 'Adicionar pasta');
    await page.getByRole('textbox', { name: 'Caminho da pasta' }).fill(child);
    await page.getByRole('button', { name: 'Abrir esta pasta' }).click();
    await expect(page.locator('.root-meta').last()).toContainText(`${basename(root)} · +1 nível`, {
      timeout: 30000,
    });
  } else
    test.info().annotations.push({
      type: 'sem-hierarquia',
      description: 'A cópia não tem subdiretório visível; a hierarquia não foi exercitada.',
    });
  await page.getByRole('button', { name: 'Recolher painel inferior' }).click();
  await page.getByRole('textbox', { name: 'Buscar arquivos' }).fill(reference!.relative);
  await page.locator(`.search-results button[title="${reference!.id}"]`).click();
  await expect(page.locator('.inspector h2')).toHaveText(reference!.name);
  await page.getByRole('button', { name: 'Relações', exact: true }).click();
  await expect(page.locator('.relation-list').last()).toContainText(basename(entry!));
  await page.screenshot({ path: test.info().outputPath('copia-real-espaco.png') });
  await page.getByLabel('Buscar arquivos').fill(basename(entry!));
  await page.locator(`.search-results button[title="${entry}"]`).click();
  await page.getByRole('button', { name: /^Filtros do mapa(?: · \d+)?$/ }).click();
  await page.getByLabel('Nome do filtro', { exact: true }).fill('Entrada da cópia');
  await page.getByLabel('Direção do filtro').selectOption('outgoing');
  await page.getByRole('button', { name: 'Salvar e destacar', exact: true }).click();
  await runMoreAction(page, 'Recolher painéis');
  const filterPane = page.getByRole('region', {
    name: 'Vista do filtro Entrada da cópia',
    exact: true,
  });
  await expect(filterPane.locator('.react-flow__edge.filter-matched')).not.toHaveCount(0);
  await expect(filterPane.locator('.filter-summary')).toContainText('relações');
  await expect
    .poll(() =>
      filterPane
        .locator('.file-tile.focused')
        .evaluate((element) => element.getBoundingClientRect().width),
    )
    .toBeGreaterThanOrEqual(180);
  await expect(filterPane.locator('.file-tile.focused')).toBeInViewport({ ratio: 0.9 });
  await page.screenshot({ path: test.info().outputPath('copia-real-filtro.png') });
  const after = copyInventory(root);
  expect(after.rows).toEqual(before.rows);
  expect(errors).toEqual([]);
  writeFileSync(
    test.info().outputPath('copia-real-somente-leitura.json'),
    JSON.stringify(
      {
        root,
        testedAt: new Date().toISOString(),
        elapsedSeconds: (Date.now() - start) / 1000,
        inventory: {
          entries: before.entries,
          hashedBytes: before.hashedBytes,
          unhashedFiles: before.unhashed,
          truncated: before.truncated,
          digestBefore: before.digest,
          digestAfter: after.digest,
        },
        hierarchyExercised: Boolean(child),
        browserErrors: errors,
      },
      null,
      2,
    ),
  );
});

test('search: a path cut at the start ends in an ellipsis and keeps its end, a short one starts at the left, as in Skills and objects', async ({
  page,
}) => {
  const root = join(mkdtempSync(join(tmpdir(), 'aae-search-paths-')), 'caminhos');
  const long = '.claude/skills/knowledge-base-search/reference/SKILL.md';
  for (const [path, text] of [
    ['AGENTS.md', `# Entrada\n[Longa](${long})\n[Curta](s/SKILL.md)\n`],
    [long, '---\nname: busca\ndescription: Busca.\n---\n# Busca\n'],
    ['s/SKILL.md', '---\nname: curta\ndescription: Curta.\n---\n# Curta\n'],
  ]) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  const headers = await sessionHeaders(page);
  for (const old of (await (await page.request.get('/api/workspace', { headers })).json()).roots)
    await page.request.post('/api/close', { headers, data: { path: old.path } });
  await page.request.post('/api/open', { headers, data: { path: root } });
  await page.goto('/');
  await enterProject(page, 'caminhos');
  const paths = (selector: string) =>
    page.locator(selector).evaluateAll((lines) =>
      lines.map((line) => {
        const style = getComputedStyle(line);
        const box = line.getBoundingClientRect();
        const text = line.querySelector('bdi')!.getBoundingClientRect();
        return {
          path: line.textContent,
          form: [style.display, style.overflow, style.textOverflow, style.direction].join(' '),
          cut: line.scrollWidth > line.clientWidth,
          start: Math.abs(text.left - box.left) <= 1,
          end: Math.abs(text.right - box.right) <= 1,
        };
      }),
    );
  await page.keyboard.press('Control+k');
  await page.getByLabel('Buscar arquivos').fill('SKILL');
  await expect(page.locator('.search-results button')).toHaveCount(2);
  const found = await paths('.search-results .path-tail');
  await page.locator('.explorer').screenshot({ path: test.info().outputPath('search-paths.png') });
  expect(found).toEqual([
    { path: long, form: 'block hidden ellipsis rtl', cut: true, start: false, end: true },
    { path: 's/SKILL.md', form: 'block hidden ellipsis rtl', cut: false, start: true, end: false },
  ]);
  await page.getByLabel('Limpar busca').click();
  await page.locator('.explorer .small-tabs button', { hasText: /^Skills/ }).click();
  const objects = await paths('.object-list .path-tail');
  expect(objects.map(({ form, cut, end }) => ({ form, cut, end }))).toContainEqual({
    form: found[0].form,
    cut: true,
    end: true,
  });
});

test('Skills and agents: under the name of each project when more than one is open, each with the icon of its class; in the Structure a folder sums the problems and warnings of its files', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const base = mkdtempSync(join(tmpdir(), 'aae-objects-'));
  const roots: string[] = [];
  for (const name of ['alfa', 'beta']) {
    writeTree(join(base, name), {
      'AGENTS.md': '# Entrada\n[Guia](docs/guia.md)\n',
      'docs/guia.md': '# Guia\n[Falta](falta.md)\n',
      '.claude/skills/revisar/SKILL.md':
        '---\nname: revisar\ndescription: Revisa.\n---\n# Revisar\n',
      '.claude/agents/planejador.md':
        '---\nname: planejador\ndescription: Planeja.\n---\n# Plano\n',
    });
    roots.push(join(base, name));
  }
  const headers = await sessionHeaders(page);
  for (const old of (await (await page.request.get('/api/workspace', { headers })).json()).roots)
    await page.request.post('/api/close', { headers, data: { path: old.path } });
  for (const root of roots) await page.request.post('/api/open', { headers, data: { path: root } });
  await page.goto('/');
  await enterProject(page, 'alfa');
  await page.locator('.explorer .small-tabs button', { hasText: /^Skills/ }).click();
  const list = page.locator('.object-list');
  await expect(list.locator('.object-project')).toHaveText(['alfa', 'beta']);
  await expect(list.locator('.object-project').first()).toHaveAttribute('title', roots[0]);
  await expect(list.locator('button')).toHaveCount(4);
  for (const [name, kind, icon] of [
    ['revisar', 'Skill', 'lucide-sparkles'],
    ['planejador', 'Agente', 'lucide-bot'],
  ]) {
    const rows = list.locator('button', { hasText: name });
    await expect(rows).toHaveCount(2);
    for (const row of await rows.all()) {
      await expect(row.locator('.object-kind')).toHaveText(`${kind} · `);
      await expect(row.locator(`svg[class*="${icon}"]`)).toHaveCount(1);
    }
  }
  await list.screenshot({ path: test.info().outputPath('objects-by-project.png') });
  await page.locator('.explorer .small-tabs button', { hasText: /^Arquivos/ }).click();
  const structure = page.getByRole('region', { name: 'Estrutura de alfa' });
  const folder = (name: string) =>
    structure
      .locator('.structure-row')
      .filter({ has: page.locator('.structure-open', { hasText: new RegExp(`^${name}`) }) });
  const sum = folder('docs').locator('.observation-sum');
  await expect(sum).toHaveCount(1);
  await expect(sum.locator('[aria-hidden="true"]')).toHaveText('1');
  await expect(sum).toHaveAttribute('title', /^1 problema nos arquivos desta pasta: /);
  await expect(folder('\\.claude').locator('.observation-sum')).toHaveCount(0);
  expect(errors).toEqual([]);
});
