import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  closeSummary,
  expectSummaryProjects,
  openSummary,
  ownServerEnv,
  sessionHeaders,
  writeTree,
} from './helpers';
import { runMenuAction, runMoreAction, runProjectsAction } from './more-menu';

const files: Record<string, string> = {
  'loja/AGENTS.md': '# Loja\n[Guia](docs/guia.md)\n[Falta](docs/falta.md)\n',
  'loja/docs/guia.md': '# Guia\n',
  'loja/pagamentos/CLAUDE.md': '# Pagamentos\n[Regras](regras.md)\n',
  'loja/pagamentos/regras.md': '# Regras\n',
  'outro/CLAUDE.md': '# Outro\n[Contrato](contrato.md)\n',
  'outro/contrato.md': '# Contrato\n',
  'sem-instrucoes/notas.md': '# Notas soltas\n',
  'fechado/AGENTS.md': '# Fechado\n',
  'sumido/AGENTS.md': '# Sumido\n',
};
function fixture() {
  const base = mkdtempSync(join(tmpdir(), 'aae-home-'));
  writeTree(base, files);
  const at = (name: string) => join(base, name);
  return {
    base,
    loja: at('loja'),
    pagamentos: at('loja/pagamentos'),
    outro: at('outro'),
    sem: at('sem-instrucoes'),
    fechado: at('fechado'),
    sumido: at('sumido'),
  };
}

function disk(root: string) {
  const entries: Record<string, string> = {};
  const walk = (folder: string) => {
    for (const name of readdirSync(folder).sort()) {
      const path = join(folder, name);
      const info = lstatSync(path, { bigint: true });
      entries[path] =
        `${info.mode}:${info.size}:${info.mtimeNs}:${info.ino}` +
        (info.isFile() ? `:${readFileSync(path, 'base64')}` : '');
      if (info.isDirectory()) walk(path);
    }
  };
  walk(root);
  return entries;
}

async function api(page: Page, base = '') {
  const { token } = await (await page.request.get(`${base}/api/session`)).json();
  const headers = { 'X-AAE-Token': token };
  return async (operation: string, data?: object) => {
    const response = data
      ? await page.request.post(`${base}/api/${operation}`, { headers, data })
      : await page.request.get(`${base}/api/${operation}`, { headers });
    expect(response.ok(), await response.text()).toBeTruthy();
    return response.json();
  };
}

async function only(page: Page, open: string[], closed: string[] = []) {
  const call = await api(page);
  const workspace = await call('workspace');
  for (const root of workspace.roots) await call('close', { path: root.path });
  for (const item of workspace.savedCases)
    if (![...open, ...closed].includes(item.path)) await call('forget', { path: item.path });
  for (const path of closed) {
    await call('open', { path });
    await call('close', { path });
  }
  for (const path of open) await call('open', { path });
  return call;
}

async function state(call: (operation: string) => Promise<any>) {
  const workspace = await call('workspace');
  return {
    roots: workspace.roots.map((root: { path: string }) => root.path),
    saved: workspace.savedCases.map((item: { path: string }) => item.path),
    notes: workspace.notes,
  };
}
const homeList = (page: Page) => page.getByRole('region', { name: 'Projetos' });
const row = (page: Page, path: string) => page.locator(`.home-row[data-project="${path}"]`);
const forgetButton = (scope: Page | Locator, name: string) =>
  scope.getByRole('button', { name: `Remover o projeto ${name} do aplicativo…`, exact: true });
const confirmation = (page: Page, name: string) =>
  page.getByRole('dialog', { name: `Remover ${name} do aplicativo?`, exact: true });
const box = async (locator: Locator) => (await locator.boundingBox())!;

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem('aae-layout'))
      localStorage.setItem('aae-layout', JSON.stringify({ inspector: false, bottom: false }));
  });
});

test('Home is the list of projects: open ones with their numbers, then the saved and closed, in the rows and columns of the Structure, without a canvas', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const paths = fixture();
  const deep = join(
    paths.base,
    'uma-pasta-com-um-nome-bem-comprido',
    'e-mais-outra-pasta-longa',
    'longo',
  );
  writeTree(deep, { 'AGENTS.md': '# Longo\n' });
  await only(page, [paths.loja, paths.outro, paths.sem, deep], [paths.fechado, paths.sumido]);
  rmSync(paths.sumido, { recursive: true });
  await page.goto('/');
  await expect(page.locator('.breadcrumbs')).toHaveText('Início');
  await expect(homeList(page)).toBeVisible();
  await expect(page.locator('.main-pane .react-flow')).toHaveCount(0);
  await expect(page.locator('.home-row.is-folder .structure-open > span')).toHaveText([
    'loja',
    'outro',
    'sem-instrucoes',
    'longo',
  ]);
  await expect(homeList(page).locator('.structure-grid')).toHaveText(
    /^\s*Pasta\s*Arquivos\s*Instruções\s*Observações\s*$/,
  );
  const numbers = async (path: string) =>
    (await row(page, path).locator('.structure-count > [aria-hidden]').allTextContents()).map(
      Number,
    );
  expect(await numbers(paths.loja)).toEqual([4, 2]);
  expect(await numbers(paths.outro)).toEqual([2, 1]);
  expect(await numbers(paths.sem)).toEqual([1, 0]);
  await expect(row(page, paths.loja).locator('.structure-count').nth(1)).toHaveAttribute(
    'title',
    'AGENTS.md\npagamentos/CLAUDE.md',
  );
  await expect(row(page, paths.loja).locator('.observation-marker')).toHaveText('1');
  await expect(row(page, paths.loja).locator('.observation-marker')).toHaveAccessibleName(
    /Abrir na Auditoria$/,
  );
  await expect(row(page, paths.outro).locator('.observation-marker')).toHaveCount(0);
  await expect(row(page, paths.outro).locator('.home-clear')).toHaveAttribute(
    'title',
    'Sem problemas ou avisos',
  );
  await expect(row(page, paths.loja).locator('.home-clear')).toHaveCount(0);
  await expect(homeList(page).locator('.home-group')).toHaveText('Salvos e fechados');
  await expect(page.locator('.home-row.is-closed .structure-open > span')).toHaveText([
    'fechado',
    'sumido',
  ]);
  await expect(row(page, paths.fechado).locator('.structure-count')).toHaveCount(0);
  await expect(row(page, paths.sumido).locator('.structure-listing')).toHaveText('indisponível');
  await expect(row(page, paths.fechado).locator('.structure-listing')).toHaveCount(0);
  await expect(
    row(page, paths.sumido).getByRole('button', { name: 'Abrir projeto sumido' }),
  ).toBeDisabled();
  for (const [path, name] of [
    [paths.loja, 'loja'],
    [paths.outro, 'outro'],
    [paths.sem, 'sem-instrucoes'],
    [deep, 'longo'],
    [paths.fechado, 'fechado'],
    [paths.sumido, 'sumido'],
  ]) {
    const button = forgetButton(row(page, path), name);
    await expect(button).toBeVisible();
    const [r, b] = [await box(row(page, path)), await box(button)];
    expect(b.x + b.width, `× of ${name} at the end of its row`).toBeLessThanOrEqual(r.x + r.width);
    expect(b.x + b.width, `× of ${name} is the last thing of the row`).toBeGreaterThan(
      r.x + r.width - 20,
    );
    expect(b.width).toBeGreaterThanOrEqual(24);
    expect(b.height).toBeGreaterThanOrEqual(24);
  }
  const path = row(page, deep).locator('.home-path');
  await expect(path).toHaveAttribute('title', deep);
  const cut = await path.evaluate((cell) => {
    const text = cell.querySelector('bdi')!.getBoundingClientRect();
    const own = cell.getBoundingClientRect();
    return {
      overflow: cell.scrollWidth > cell.clientWidth,
      start: text.left - own.left,
      end: own.right - text.right,
    };
  });
  expect(cut.overflow).toBe(true);
  expect(cut.start, 'the start of the path is cut').toBeLessThan(0);
  expect(Math.abs(cut.end), 'the end of the path is in view').toBeLessThanOrEqual(1);
  const shapes = await page.locator('.home-row').evaluateAll((rows) =>
    rows.map((element) => {
      const style = getComputedStyle(element);
      return [style.borderRadius, style.boxShadow, style.borderLeftColor, style.borderTopWidth];
    }),
  );
  for (const shape of shapes) expect(shape).toEqual(['0px', 'none', 'rgba(0, 0, 0, 0)', '0px']);
  const backgrounds = await page.evaluate(() =>
    ['.home', '.home-list'].map(
      (selector) => getComputedStyle(document.querySelector(selector)!).backgroundColor,
    ),
  );
  expect(backgrounds[0]).toBe(backgrounds[1]);
  const listed = await page
    .locator('.home-row')
    .evaluateAll((rows) => rows.map((element) => element.getBoundingClientRect().height));
  expect(new Set(listed)).toEqual(new Set([30]));
  const look = (selector: string) =>
    page
      .locator(selector)
      .first()
      .evaluate((element) => {
        const name = element.querySelector('.structure-open')!;
        const tracks = getComputedStyle(element).gridTemplateColumns.split(' ');
        return {
          height: element.getBoundingClientRect().height,
          font: getComputedStyle(name).fontSize,
          family: getComputedStyle(name).fontFamily,
          numbers: tracks.slice(2, 5),
        };
      });
  const home = await look('.home-row');
  await page.screenshot({ path: test.info().outputPath('home-list-dark.png') });
  await row(page, paths.outro).locator('.structure-count').first().click();
  await expect(page.locator('.breadcrumbs [aria-current="location"]')).toHaveText('outro');
  await expect(page.getByRole('region', { name: 'Estrutura de outro' })).toBeVisible();
  await expect(homeList(page)).toHaveCount(0);
  const structure = await look('.structure-row');
  expect(home).toEqual(structure);
  await page.getByRole('button', { name: 'Início', exact: true }).click();
  await row(page, paths.fechado).locator('.home-path').click();
  await expect(page.locator('.breadcrumbs [aria-current="location"]')).toHaveText('fechado');
  expect(
    (await (await api(page))('workspace')).roots.map((root: { path: string }) => root.path),
  ).toContain(paths.fechado);
  expect(errors).toEqual([]);
});

test('Home: no saved project keeps the first-use screen; the explorer and the inspector stay out of Home and come back as they were', async ({
  page,
}) => {
  const paths = fixture();
  await only(page, []);
  await page.goto('/');
  await expect(page.locator('.welcome-content > p')).toHaveText('Nenhum projeto salvo.');
  await expect(page.locator('.welcome-actions').getByRole('button')).toHaveText([
    'Adicionar pasta',
    'Nova arquitetura',
  ]);
  await expect(page.locator('.welcome-actions button.primary')).toHaveText('Adicionar pasta');
  await expect(homeList(page)).toHaveCount(0);
  await only(page, [paths.loja, paths.outro]);
  await page.evaluate(() =>
    localStorage.setItem(
      'aae-layout',
      JSON.stringify({ explorer: true, inspector: true, bottom: false }),
    ),
  );
  await page.reload();
  await expect(homeList(page)).toBeVisible();
  await expect(page.locator('.explorer')).toBeHidden();
  await expect(page.locator('.inspector')).toHaveCount(0);
  const shell = await box(page.locator('.main-layout'));
  const center = await box(page.locator('.home'));
  expect(center.x).toBe(shell.x);
  expect(center.width).toBe(shell.width);
  const toggle = page
    .locator('.app-header')
    .getByRole('button', { name: 'Explorador', exact: true });
  await expect(toggle).toBeEnabled();
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await page.locator('.app-header').getByRole('button', { name: 'Mais', exact: true }).click();
  await expect(page.getByRole('menuitem', { name: 'Mostrar inspetor' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: /^Mostrar explorador/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+b');
  await expect(page.locator('.explorer')).toBeVisible();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Control+b');
  await expect(page.locator('.explorer')).toBeHidden();
  await expect((await box(page.locator('.home'))).width).toBe(shell.width);
  await row(page, paths.loja).click();
  await expect(page.locator('.explorer')).toBeVisible();
  await expect(page.locator('.inspector')).toBeVisible();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Início', exact: true }).click();
  await expect(page.locator('.explorer')).toBeHidden();
  await expect(page.locator('.inspector')).toHaveCount(0);
  await row(page, paths.loja).click();
  await page.keyboard.press('Control+b');
  await expect(page.locator('.explorer')).toBeHidden();
  await page.getByRole('button', { name: 'Início', exact: true }).click();
  await expect(homeList(page)).toBeVisible();
  await row(page, paths.outro).click();
  await expect(page.getByRole('region', { name: 'Estrutura de outro' })).toBeVisible();
  await expect(page.locator('.explorer')).toBeHidden();
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await page.getByRole('button', { name: 'Início', exact: true }).click();
  await page.keyboard.press('Control+k');
  await expect(page.getByLabel('Buscar arquivos')).toBeFocused();
  await expect(page.locator('.breadcrumbs')).toHaveText('Início');
  await expect(homeList(page)).toBeVisible();
  await page.getByLabel('Buscar arquivos').fill('guia.md');
  await page.locator('.search-results button', { hasText: 'guia.md' }).first().click();
  await expect(page.locator('.breadcrumbs [aria-current="location"]')).toHaveText('guia.md');
  await expect(page.locator('.file-tile.focused')).toContainText('guia.md');
  await expect(homeList(page)).toHaveCount(0);
});

test('forget from Home: the dialog of the app says what goes and what stays, Cancel and Esc change nothing, the notes are the user’s choice, and the disk does not change', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const paths = fixture();
  const call = await only(page, [paths.loja, paths.pagamentos, paths.outro]);
  const notes = {
    [join(paths.loja, 'AGENTS.md')]: 'nota da loja',
    [join(paths.loja, 'docs/guia.md')]: 'outra nota da loja',
    [join(paths.pagamentos, 'regras.md')]: 'nota de pagamentos',
  };
  for (const [node, body] of Object.entries(notes)) await call('note', { node, body });
  const before = disk(paths.base);
  await page.goto('/');
  const start = await state(call);
  await forgetButton(row(page, paths.loja), 'loja').click();
  const dialog = confirmation(page, 'loja');
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveClass(/modal small/);
  expect((await box(dialog)).width).toBe(420);
  await expect(dialog.getByRole('button', { name: 'Cancelar' })).toBeFocused();
  await expect(dialog.locator('.confirm-body > p').first()).toHaveText(
    'A leitura salva, as marcações de “esperada” e a permissão de edição deste projeto são apagadas. A pasta e os arquivos no disco não são tocados.',
  );
  const option = dialog.getByRole('checkbox', {
    name: 'Apagar também as 2 anotações deste projeto',
  });
  await expect(option).not.toBeChecked();
  const consequence = dialog.locator('.confirm-consequence > span:not([aria-hidden])');
  await expect(consequence).toHaveCount(0);
  await expect(dialog).not.toContainText('ficam guardadas');
  await page.screenshot({ path: test.info().outputPath('forget-dialog-dark.png') });
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  expect(await state(call)).toEqual(start);
  await forgetButton(row(page, paths.loja), 'loja').click();
  await option.check();
  await dialog.getByRole('button', { name: 'Cancelar' }).click();
  await expect(dialog).toHaveCount(0);
  expect(await state(call)).toEqual(start);
  await forgetButton(row(page, paths.loja), 'loja').click();
  await expect(option).not.toBeChecked();
  const places = async () => [
    await box(dialog),
    await box(dialog.getByRole('button', { name: 'Cancelar' })),
    await box(dialog.getByRole('button', { name: 'Remover projeto' })),
  ];
  const unchecked = await places();
  await option.check();
  await expect(consequence).toHaveText('As 2 anotações são apagadas agora. Não há como recuperar.');
  expect(await places()).toEqual(unchecked);
  await option.uncheck();
  await dialog.getByRole('button', { name: 'Remover projeto' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(row(page, paths.loja)).toHaveCount(0);
  let now = await state(call);
  expect(now.roots).toEqual([paths.pagamentos, paths.outro]);
  expect(now.saved).not.toContain(paths.loja);
  expect(now.notes).toMatchObject(notes);
  await call('open', { path: paths.loja });
  await page.reload();
  await expect(row(page, paths.loja)).toBeVisible();
  await forgetButton(row(page, paths.loja), 'loja').click();
  await option.check();
  await dialog.getByRole('button', { name: 'Remover projeto' }).click();
  await expect(dialog).toHaveCount(0);
  now = await state(call);
  expect(now.saved).not.toContain(paths.loja);
  expect(Object.keys(now.notes).filter((key) => key.startsWith(paths.base + '/'))).toEqual([
    join(paths.pagamentos, 'regras.md'),
  ]);
  await forgetButton(row(page, paths.outro), 'outro').click();
  await expect(confirmation(page, 'outro')).toBeVisible();
  await expect(confirmation(page, 'outro').getByRole('checkbox')).toHaveCount(0);
  await expect(confirmation(page, 'outro').locator('.confirm-consequence')).toHaveCount(0);
  await confirmation(page, 'outro').getByRole('button', { name: 'Remover projeto' }).click();
  await expect(row(page, paths.outro)).toHaveCount(0);
  expect(disk(paths.base)).toEqual(before);
  expect(errors).toEqual([]);
});

test('forget, the same dialog everywhere: Abrir projeto and its confirmation, no side-bordered box; double click and Enter on Cancel', async ({
  page,
}) => {
  const paths = fixture();
  const call = await only(page, [paths.loja], [paths.fechado]);
  await page.goto('/');
  await forgetButton(row(page, paths.loja), 'loja').dblclick();
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await expect(confirmation(page, 'loja').getByRole('button', { name: 'Cancelar' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect((await state(call)).roots).toEqual([paths.loja]);
  await runProjectsAction(page, 'Abrir projeto');
  const cases = page.getByRole('dialog', { name: 'Abrir projeto' });
  await expect(cases.locator('.saved-case')).toHaveCount(2);
  await forgetButton(cases, 'fechado').click();
  await expect(page.getByRole('dialog')).toHaveCount(2);
  const dialog = confirmation(page, 'fechado');
  await expect(dialog.getByRole('button', { name: 'Cancelar' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(cases).toBeVisible();
  await forgetButton(cases, 'fechado').click();
  await dialog.getByRole('button', { name: 'Remover projeto' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(cases.locator('.saved-case')).toHaveCount(1);
  expect((await state(call)).saved).toEqual([paths.loja]);
  await forgetButton(cases, 'loja').click();
  const edges = await page.evaluate(
    () =>
      [...document.querySelectorAll('.modal *')].filter((element) => {
        const style = getComputedStyle(element);
        return (
          parseFloat(style.borderLeftWidth) >= 2 && style.borderLeftColor !== 'rgba(0, 0, 0, 0)'
        );
      }).length,
  );
  expect(edges).toBe(0);
  await expect(page.locator('.forget-confirm')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('the view of a project has no window controls: another project chosen in the tree keeps both read; a folder with its own instructions stays in the view; Fechar stays in the tree', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const paths = fixture();
  const call = await only(page, [paths.loja, paths.outro]);
  await page.goto('/');
  await row(page, paths.loja).click();
  const pane = (path: string) => page.locator(`.map-workspace > .scope-pane[data-scope="${path}"]`);
  await expect(pane(paths.loja)).toBeVisible();
  await expect(page.locator('.map-workspace > *')).toHaveCount(1);
  const view = pane(paths.loja);
  await expect(
    view.getByRole('button', { name: /^(Minimizar|Restaurar|Fechar|Organizar)/ }),
  ).toHaveCount(0);
  await expect(forgetButton(view, 'loja')).toHaveCount(0);
  await expect(page.locator('.pane-arrange, .pane-remove, .workspace-view-strip')).toHaveCount(0);
  const footer = async () => {
    const summary = await openSummary(page, 'scan');
    await summary.getByLabel('Projeto do resumo').selectOption('');
    const facts = await summary.locator('.summary-meta, .summary-number').allTextContents();
    await closeSummary(page);
    return facts;
  };
  const read = await footer();
  const model = await call('workspace');
  await page.getByRole('button', { name: 'Ir para o projeto outro', exact: true }).click();
  await expect(pane(paths.outro)).toBeVisible();
  await expect(pane(paths.loja)).toHaveCount(0);
  expect(await footer()).toEqual(read);
  const after = await call('workspace');
  expect(after.roots).toEqual(model.roots);
  expect(after.edges.length).toBe(model.edges.length);
  expect(after.issues.map((issue: { id: string }) => issue.id)).toEqual(
    model.issues.map((issue: { id: string }) => issue.id),
  );
  await page.getByRole('button', { name: 'Ir para o projeto loja', exact: true }).click();
  await expect(pane(paths.loja)).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect((await state(call)).roots).toEqual([paths.loja, paths.outro]);
  await page
    .getByRole('region', { name: 'Estrutura de loja' })
    .locator('.structure-open', { hasText: 'pagamentos' })
    .click();
  await expect(pane(paths.loja)).toBeVisible();
  await expect(page.locator('.map-workspace > *')).toHaveCount(1);
  await expect(page.locator('.inspector').getByRole('button', { name: /ao lado/ })).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath('view-without-window-controls.png') });
  await page.getByRole('button', { name: 'Fechar outro', exact: true }).click();
  await expect(page.locator(`[data-root-header="${paths.outro}"]`)).toHaveCount(0);
  const closed = await state(call);
  expect(closed.roots).toEqual([paths.loja]);
  expect(closed.saved).toContain(paths.outro);
  expect(errors).toEqual([]);
});

test('forget the last project, a parent or a nested one, with a traced path, a saved filter and Alterações that cite it', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const paths = fixture();
  const filter = {
    id: 'home-list-filter',
    name: 'Cita a loja',
    files: [join(paths.loja, 'AGENTS.md'), join(paths.outro, 'CLAUDE.md')],
    kind: 'connections',
    direction: 'both',
    conventions: false,
  };
  await page.addInitScript((saved) => {
    if (!sessionStorage.getItem('filter-set')) {
      localStorage.setItem('aae-map-filters', JSON.stringify([saved]));
      sessionStorage.setItem('filter-set', '1');
    }
  }, filter);
  const call = await only(page, [paths.loja, paths.pagamentos, paths.outro]);
  await page.goto('/');
  await forgetButton(row(page, paths.loja), 'loja').click();
  await confirmation(page, 'loja').getByRole('button', { name: 'Remover projeto' }).click();
  await expect(row(page, paths.loja)).toHaveCount(0);
  await expect(row(page, paths.pagamentos)).toBeVisible();
  expect((await state(call)).roots).toEqual([paths.pagamentos, paths.outro]);
  await call('open', { path: paths.loja });
  await page.reload();
  await forgetButton(row(page, paths.pagamentos), 'pagamentos').click();
  await confirmation(page, 'pagamentos').getByRole('button', { name: 'Remover projeto' }).click();
  await expect(row(page, paths.pagamentos)).toHaveCount(0);
  await expect(row(page, paths.loja)).toBeVisible();
  await call('open', { path: paths.sem });
  await page.reload();
  expect((await state(call)).roots).toEqual([paths.outro, paths.loja, paths.sem]);
  await row(page, paths.loja).click();
  await page.getByRole('button', { name: 'Filtros do mapa' }).click();
  await page
    .getByRole('dialog', { name: 'Filtros do mapa' })
    .getByRole('button', { name: 'Abrir vista', exact: true })
    .click();
  const filterPane = page.getByRole('region', { name: 'Vista do filtro Cita a loja', exact: true });
  await expect(filterPane).toBeVisible();
  await page.locator('.dock-tools').getByRole('button', { name: 'Caminho', exact: true }).click();
  await page.getByLabel('Arquivo de origem A').fill(join(paths.loja, 'AGENTS.md'));
  await page.getByLabel('Arquivo de destino B').fill(join(paths.loja, 'docs/guia.md'));
  await page.getByRole('button', { name: 'Traçar', exact: true }).click();
  const tracePane = page.getByRole('region', { name: 'Caminho', exact: true });
  await expect(tracePane).toBeVisible();
  const cases = page.getByRole('dialog', { name: 'Abrir projeto' });
  await runProjectsAction(page, 'Abrir projeto');
  await forgetButton(cases, 'loja').click();
  await confirmation(page, 'loja').getByRole('button', { name: 'Remover projeto' }).click();
  await expect(confirmation(page, 'loja')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(cases).toHaveCount(0);
  await expect(tracePane).toHaveCount(0);
  await expect(page.getByLabel('Arquivo de origem A')).toHaveValue('');
  await expect(page.getByLabel('Arquivo de destino B')).toHaveValue('');
  await expect(filterPane).toContainText('Arquivo fora dos projetos abertos:');
  await expect(filterPane).toContainText(join(paths.loja, 'AGENTS.md'));
  await expect(page.locator(`.scope-pane[data-scope="${paths.loja}"]`)).toHaveCount(0);
  await page.getByRole('button', { name: 'Fechar vista Cita a loja', exact: true }).click();
  await page
    .locator('.dock-tools')
    .getByRole('button', { name: 'Comparar leituras', exact: true })
    .click();
  const changes = page.locator('.tool-panel.tool-changes');
  await expect(changes).toBeVisible();
  await runProjectsAction(page, 'Abrir projeto');
  await forgetButton(cases, 'sem-instrucoes').click();
  await confirmation(page, 'sem-instrucoes')
    .getByRole('button', { name: 'Remover projeto' })
    .click();
  await expect(confirmation(page, 'sem-instrucoes')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(cases).toHaveCount(0);
  await expect(page.locator(`.scope-pane[data-scope="${paths.sem}"]`)).toHaveCount(0);
  await expect(changes).toBeVisible();
  await expect(changes).not.toContainText('sem-instrucoes');
  await expect(changes).not.toContainText(paths.loja);
  await page.getByRole('button', { name: 'Início', exact: true }).click();
  await forgetButton(row(page, paths.outro), 'outro').click();
  await confirmation(page, 'outro').getByRole('button', { name: 'Remover projeto' }).click();
  await expect(page.locator('.welcome-actions button.primary')).toHaveText('Adicionar pasta');
  await expect(homeList(page)).toHaveCount(0);
  await expect(page.locator('.error-banner')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('switch to another project and back, read again, forget it from Home: the view goes with its project', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const paths = fixture();
  const call = await only(page, [paths.loja, paths.outro]);
  await page.goto('/');
  await row(page, paths.loja).click();
  const pane = (path: string) => page.locator(`.map-workspace > .scope-pane[data-scope="${path}"]`);
  await page.getByRole('button', { name: 'Ir para o projeto outro', exact: true }).click();
  await expect(pane(paths.outro)).toBeVisible();
  await page.getByRole('button', { name: 'Reler projetos' }).click();
  await expect(page.getByRole('button', { name: 'Reler projetos' })).toBeEnabled();
  await expect(pane(paths.outro)).toBeVisible();
  expect((await state(call)).roots).toEqual([paths.loja, paths.outro]);
  await expectSummaryProjects(page, 2);
  await page.getByRole('button', { name: 'Ir para o projeto loja', exact: true }).click();
  await expect(pane(paths.loja)).toBeVisible();
  await page.getByRole('button', { name: 'Início', exact: true }).click();
  await forgetButton(row(page, paths.outro), 'outro').click();
  await confirmation(page, 'outro').getByRole('button', { name: 'Remover projeto' }).click();
  await expect(row(page, paths.outro)).toHaveCount(0);
  await page.getByRole('button', { name: 'Voltar seleção' }).click();
  await expect(pane(paths.loja)).toBeVisible();
  await expect(page.locator(`[data-root-header="${paths.outro}"]`)).toHaveCount(0);
  await expect(pane(paths.outro)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('a note draft not saved: the dialog says it is discarded, and it is', async ({ page }) => {
  const paths = fixture();
  const call = await only(page, [paths.loja, paths.outro]);
  await call('note', { node: join(paths.loja, 'docs/guia.md'), body: 'nota salva' });
  await page.goto('/');
  await row(page, paths.loja).click();
  await page
    .getByRole('region', { name: 'Estrutura de loja' })
    .locator('.structure-open', { hasText: 'AGENTS.md' })
    .click();
  await page.getByRole('tab', { name: 'Anotações' }).click();
  await page.getByLabel('Anotação do arquivo').fill('rascunho que não foi salvo');
  await expect(page.locator('.save-status')).toHaveText('Alterações não salvas');
  await page.getByRole('button', { name: 'Início', exact: true }).click();
  await forgetButton(row(page, paths.loja), 'loja').click();
  const dialog = confirmation(page, 'loja');
  await expect(dialog.locator('.confirm-body > p').last()).toHaveText(
    '1 rascunho de anotação deste projeto não foi salvo e é descartado.',
  );
  await expect(
    dialog.getByRole('checkbox', { name: 'Apagar também a 1 anotação deste projeto' }),
  ).not.toBeChecked();
  await dialog.getByRole('button', { name: 'Remover projeto' }).click();
  await expect(row(page, paths.loja)).toHaveCount(0);
  await runProjectsAction(page, 'Adicionar pasta');
  await page.getByRole('textbox', { name: 'Caminho da pasta' }).fill(paths.loja);
  await page.getByRole('button', { name: 'Abrir esta pasta' }).click();
  await page
    .getByRole('region', { name: 'Estrutura de loja' })
    .locator('.structure-open', { hasText: 'AGENTS.md' })
    .click();
  await page.getByRole('tab', { name: 'Anotações' }).click();
  await expect(page.getByLabel('Anotação do arquivo')).toHaveValue('');
  await expect(page.locator('.save-status')).toHaveText('');
  expect((await call('workspace')).notes[join(paths.loja, 'docs/guia.md')]).toBe('nota salva');
});

async function startServer(state: string) {
  const child = spawn('python3', ['server/main.py', '--port', '0', '--state-dir', state], {
    cwd: process.cwd(),
    env: ownServerEnv(state),
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  const url = await new Promise<string>((resolve, reject) => {
    let output = '';
    const timer = setTimeout(() => reject(new Error(`O servidor não iniciou: ${output}`)), 20000);
    child.stdout!.on('data', (chunk) => {
      output += chunk;
      const match = output.match(/http:\/\/127\.0\.0\.1:\d+/);
      if (match) {
        clearTimeout(timer);
        resolve(match[0]);
      }
    });
    child.once('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`O servidor terminou (${code}): ${output}`));
    });
  });
  return { child, url };
}
async function stopServer(child: ChildProcess) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const exited = new Promise((resolve) => child.once('exit', resolve));
  child.kill('SIGTERM');
  await exited;
}

test('after forgetting, a restart of the server does not bring the project back; the notes stay or go as chosen', async ({
  page,
}) => {
  const paths = fixture();
  const stateDir = join(paths.base, 'state');
  mkdirSync(stateDir);
  await page.addInitScript(() => {
    localStorage.setItem('aae-lang', 'pt');
    localStorage.setItem('aae-tour', 'seen');
  });
  let server = await startServer(stateDir);
  try {
    let call = await api(page, server.url);
    for (const path of [paths.loja, paths.outro]) await call('open', { path });
    await call('note', { node: join(paths.loja, 'AGENTS.md'), body: 'fica' });
    await call('note', { node: join(paths.outro, 'CLAUDE.md'), body: 'vai' });
    await page.goto(server.url);
    await forgetButton(row(page, paths.loja), 'loja').click();
    await confirmation(page, 'loja').getByRole('button', { name: 'Remover projeto' }).click();
    await expect(row(page, paths.loja)).toHaveCount(0);
    await forgetButton(row(page, paths.outro), 'outro').click();
    await confirmation(page, 'outro').getByRole('checkbox').check();
    await confirmation(page, 'outro').getByRole('button', { name: 'Remover projeto' }).click();
    await expect(page.locator('.welcome-actions button.primary')).toBeVisible();
    await stopServer(server.child);
    server = await startServer(stateDir);
    call = await api(page, server.url);
    const restarted = await call('workspace');
    expect(restarted.roots).toEqual([]);
    expect(restarted.savedCases).toEqual([]);
    expect(restarted.notes).toEqual({ [join(paths.loja, 'AGENTS.md')]: 'fica' });
    await page.goto(server.url);
    await expect(page.locator('.welcome-actions button.primary')).toHaveText('Adicionar pasta');
    await expect(homeList(page)).toHaveCount(0);
  } finally {
    await stopServer(server.child);
  }
});

test('30 projects: the list scrolls under its header, rows keep their height and the × is never cut, in both windows and themes', async ({
  page,
}) => {
  test.setTimeout(120000);
  const base = mkdtempSync(join(tmpdir(), 'aae-home-many-'));
  const many = Array.from({ length: 30 }, (_, index) => {
    const path = join(base, `projeto-com-um-nome-longo-${String(index + 1).padStart(2, '0')}`);
    writeTree(path, { 'AGENTS.md': `# Projeto ${index + 1}\n` });
    return path;
  });
  await only(page, many.slice(0, 12), many.slice(12));
  for (const [width, height] of [
    [1536, 960],
    [749, 396],
  ]) {
    await page.setViewportSize({ width, height });
    for (const theme of ['dark', 'light']) {
      await page.goto('/');
      await page.evaluate((value) => localStorage.setItem('aae-theme', value), theme);
      await page.reload();
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      const list = homeList(page);
      await expect(page.locator('.home-row')).toHaveCount(30);
      const geometry = await list.evaluate((element) => ({
        scrolls: element.scrollHeight > element.clientHeight,
        wide: element.scrollWidth - element.clientWidth,
        heights: [...element.querySelectorAll('.home-row')].map(
          (row) => row.getBoundingClientRect().height,
        ),
      }));
      expect(geometry.scrolls, `${width}×${height} ${theme}: the list scrolls`).toBe(true);
      expect(geometry.wide, 'no horizontal scroll').toBeLessThanOrEqual(0);
      expect(new Set(geometry.heights).size, 'one row height').toBe(1);
      expect(geometry.heights[0]).toBe(height <= 550 ? 24 : 30);
      for (const index of [0, 11, 12, 29]) {
        const target = page.locator('.home-row').nth(index);
        await target.scrollIntoViewIfNeeded();
        const [r, x, l] = [
          await box(target),
          await box(target.locator('.forget-button')),
          await box(list),
        ];
        expect(x.x + x.width, `× of row ${index + 1} inside its row`).toBeLessThanOrEqual(
          r.x + r.width,
        );
        expect(x.x + x.width, `× of row ${index + 1} inside the list`).toBeLessThanOrEqual(
          l.x + l.width,
        );
        expect(x.width).toBeGreaterThanOrEqual(24);
        const header = await box(list.locator('.structure-columns'));
        expect(header.y).toBeGreaterThanOrEqual(l.y - 1);
      }
      await page.screenshot({ path: test.info().outputPath(`home-30-${width}-${theme}.png`) });
    }
  }
});

test('the new text is English in the code, with the Portuguese of the pack', async ({ page }) => {
  const paths = fixture();
  const call = await only(page, [paths.loja], [paths.fechado]);
  await call('note', { node: join(paths.loja, 'AGENTS.md'), body: 'note' });
  await page.addInitScript(() => localStorage.setItem('aae-lang', 'en'));
  await page.goto('/');
  await expect(page.locator('.breadcrumbs')).toHaveText('Home');
  await expect(
    page.getByRole('region', { name: 'Projects' }).locator('.structure-grid'),
  ).toHaveText(/^\s*Folder\s*Files\s*Instructions\s*Observations\s*$/);
  await expect(page.locator('.home-group')).toHaveText('Saved and closed');
  await page.getByRole('button', { name: 'Forget project loja…', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Forget loja?', exact: true });
  await expect(dialog).toContainText(
    'Its saved scan, its marks of “expected” and its editing permission are erased. The folder and the files on disk are not touched.',
  );
  await expect(
    dialog.getByRole('checkbox', { name: 'Also erase the 1 note of this project' }),
  ).not.toBeChecked();
  await expect(dialog.getByRole('button', { name: 'Forget project' })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await page.keyboard.press('Escape');
  await runMenuAction(page, 'More', 'Português');
  await expect(page.locator('.breadcrumbs')).toHaveText('Início');
  await expect(page.locator('.home-group')).toHaveText('Salvos e fechados');
});
