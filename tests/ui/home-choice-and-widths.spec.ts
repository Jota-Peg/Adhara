import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expectSummaryProjects, sessionHeaders, writeTree } from './helpers';
import { runMoreAction, runProjectsAction } from './more-menu';

function fixture() {
  const base = mkdtempSync(join(tmpdir(), 'aae-choice-'));
  const files: Record<string, string> = {};
  for (const name of ['alfa', 'beta', 'gama', 'delta']) {
    files[`${name}/AGENTS.md`] = `# ${name}\n[Guia](docs/guia.md)\n`;
    files[`${name}/docs/guia.md`] = '# Guia\n';
  }
  const note = (i: number) => `notas/n-${String(i).padStart(3, '0')}.md`;
  files['alfa/modulo/AGENTS.md'] =
    '# Módulo\n' + Array.from({ length: 113 }, (_, i) => `- [n](../${note(i)})\n`).join('');
  files['alfa/modulo/CLAUDE.md'] = '# Módulo\n[agents](AGENTS.md)\n';
  for (let i = 0; i < 113; i++) files[`alfa/${note(i)}`] = '# N\n';
  files['alfa/uma-pasta-com-um-nome-bem-comprido-que-nao-cabe/a.md'] = '# A\n';
  files['alfa/uma-pasta-com-um-nome-bem-comprido-que-nao-cabe/b.md'] = '# B\n';
  files['alfa/docs/longo.md'] =
    '# Longo\n\n' + 'Uma frase comprida de instruções. '.repeat(80) + '\n';
  writeTree(base, files);
  const at = (name: string) => join(base, name);
  return { base, alfa: at('alfa'), beta: at('beta'), gama: at('gama'), delta: at('delta') };
}

async function only(page: Page, open: string[], closed: string[] = []) {
  const headers = await sessionHeaders(page);
  const call = async (operation: string, data: object) =>
    expect((await page.request.post(`/api/${operation}`, { headers, data })).ok()).toBe(true);
  const workspace = await (await page.request.get('/api/workspace', { headers })).json();
  for (const root of workspace.roots) await call('close', { path: root.path });
  for (const item of workspace.savedCases)
    if (![...open, ...closed].includes(item.path)) await call('forget', { path: item.path });
  for (const path of closed) {
    await call('open', { path });
    await call('close', { path });
  }
  for (const path of open) await call('open', { path });
}

const row = (page: Page, path: string) =>
  page.locator(`.home-row[data-project="${path}"] .structure-open`);
const pane = (page: Page, path: string) =>
  page.locator(`.map-workspace > .scope-pane[data-scope="${path}"]`);
const home = (page: Page) => page.getByRole('button', { name: 'Início', exact: true });
const shown = (page: Page) =>
  page.locator('.map-workspace').evaluate((centre) => ({
    view: centre.querySelector<HTMLElement>('.scope-pane')?.dataset.scope?.split('/').at(-1),
    panes: centre.children.length,
  }));
const fromTree = (page: Page, name: string) =>
  page.getByRole('button', { name: `Ir para o projeto ${name}`, exact: true }).click();

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('layout-seeded')) {
      sessionStorage.setItem('layout-seeded', '1');
      localStorage.setItem(
        'aae-layout',
        JSON.stringify({ explorer: true, inspector: false, bottom: false }),
      );
    }
  });
});

test('Home: a click on a project shows its view; the others stay open, and the tree switches to them', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.setViewportSize({ width: 1512, height: 694 });
  const paths = fixture();
  await only(page, [paths.alfa, paths.beta]);
  await page.goto('/');
  await row(page, paths.beta).click();
  await expect(pane(page, paths.beta)).toBeVisible();
  expect(await shown(page)).toEqual({ view: 'beta', panes: 1 });
  await expectSummaryProjects(page, 2);
  await expect(page.locator('[data-root-header]')).toHaveCount(2);
  await expect(page.locator('.workspace-view-strip')).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath('home-choice-two.png') });
  await only(page, [paths.alfa, paths.beta, paths.gama]);
  await page.reload();
  await row(page, paths.gama).click();
  await expect(pane(page, paths.gama)).toBeVisible();
  expect(await shown(page)).toEqual({ view: 'gama', panes: 1 });
  await home(page).click();
  await row(page, paths.alfa).click();
  await expect(pane(page, paths.alfa)).toBeVisible();
  expect(await shown(page)).toEqual({ view: 'alfa', panes: 1 });
  await home(page).click();
  await row(page, paths.alfa).click();
  expect(await shown(page)).toEqual({ view: 'alfa', panes: 1 });
  await page
    .getByRole('region', { name: 'Estrutura de alfa' })
    .locator('.structure-open', { hasText: 'docs' })
    .click();
  await fromTree(page, 'gama');
  await expect(pane(page, paths.gama)).toBeVisible();
  expect(await shown(page)).toEqual({ view: 'gama', panes: 1 });
  await page.getByRole('button', { name: 'Voltar seleção', exact: true }).click();
  await expect(pane(page, paths.alfa)).toBeVisible();
  await expect(page.locator('.breadcrumbs [aria-current="location"]')).toHaveText('docs');
  await only(page, [paths.alfa, paths.beta], [paths.delta]);
  await page.reload();
  await row(page, paths.delta).click();
  await expect(pane(page, paths.delta)).toBeVisible();
  await expect(page.locator('.breadcrumbs [aria-current="location"]')).toHaveText('delta');
  expect(await shown(page)).toEqual({ view: 'delta', panes: 1 });
  await page.screenshot({ path: test.info().outputPath('home-choice-closed.png') });
  expect(errors).toEqual([]);
});

test('the view of a project has no ×; a filter opened as a view keeps its ×, which forgets nothing and gives the view back', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1512, height: 694 });
  const paths = fixture();
  const filter = {
    id: 'choice-filter',
    name: 'Guia de beta',
    files: [join(paths.beta, 'docs/guia.md')],
    kind: 'connections',
    direction: 'both',
    conventions: false,
  };
  await page.addInitScript((saved) => {
    if (!sessionStorage.getItem('filter-set')) {
      sessionStorage.setItem('filter-set', '1');
      localStorage.setItem('aae-map-filters', JSON.stringify([saved]));
    }
  }, filter);
  await only(page, [paths.alfa, paths.beta]);
  await page.goto('/');
  await row(page, paths.alfa).click();
  await page
    .getByRole('region', { name: 'Estrutura de alfa' })
    .locator('.structure-open', { hasText: 'modulo' })
    .click();
  await expect(pane(page, paths.alfa)).toBeVisible();
  expect(await shown(page)).toEqual({ view: 'alfa', panes: 1 });
  await expect(
    pane(page, paths.alfa).getByRole('button', {
      name: /Remover|Excluir|Esquecer|Forget|Close|Fechar/,
    }),
  ).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: /^(Minimizar|Restaurar|Fechar) vista/ }),
  ).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath('project-view-no-close.png') });
  await page.getByRole('button', { name: 'Filtros do mapa' }).click();
  await page
    .getByRole('dialog', { name: 'Filtros do mapa' })
    .getByRole('button', { name: 'Abrir vista', exact: true })
    .click();
  const box = page.getByRole('region', { name: 'Vista do filtro Guia de beta', exact: true });
  await expect(box).toBeVisible();
  expect((await shown(page)).panes).toBe(1);
  await box.getByRole('button', { name: 'Fechar vista Guia de beta', exact: true }).click();
  await expect(box).toHaveCount(0);
  await expect(pane(page, paths.alfa)).toBeVisible();
  await expect(page.locator('.breadcrumbs [aria-current="location"]')).toHaveText('modulo');
  await expectSummaryProjects(page, 2);
  await runProjectsAction(page, 'Abrir projeto');
  await expect(
    page
      .getByRole('dialog', { name: 'Abrir projeto' })
      .getByRole('button', { name: 'Remover o projeto beta do aplicativo…', exact: true }),
  ).toBeVisible();
  await page.keyboard.press('Escape');
  await home(page).click();
  await expect(
    page
      .locator(`.home-row[data-project="${paths.beta}"]`)
      .getByRole('button', { name: 'Remover o projeto beta do aplicativo…', exact: true }),
  ).toBeVisible();
});

const widths = (page: Page) =>
  page.evaluate(() => {
    const width = (selector: string) =>
      Math.round(document.querySelector(selector)?.getBoundingClientRect().width ?? 0);
    return {
      inspector: width('.inspector'),
      center: width('.main-pane'),
      explorer: width('.explorer:not([hidden])'),
      sideways: document.documentElement.scrollWidth > innerWidth,
    };
  });
const saved = (page: Page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem('aae-layout') || '{}').inspectorWidth);
async function openLongFile(page: Page) {
  const structure = page.getByRole('region', { name: /^Estrutura de / });
  if (!(await structure.locator('.structure-open', { hasText: 'longo.md' }).count()))
    await structure.locator('.structure-open', { hasText: 'docs' }).first().click();
  await structure.locator('.structure-open', { hasText: 'longo.md' }).click();
  await expect(page.locator('.inspector h2')).toHaveText('longo.md');
  await expect
    .poll(() => page.locator('.inspector').evaluate((element) => element.getAnimations().length))
    .toBe(0);
}

test('inspector: the divider passes 640 px and stops where the centre keeps 320 px; keyboard and ARIA follow the window', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1512, height: 694 });
  const paths = fixture();
  await only(page, [paths.alfa]);
  await page.goto('/');
  await row(page, paths.alfa).click();
  await openLongFile(page);
  const separator = page.getByRole('separator', { name: 'Largura do inspetor' });
  const before = await widths(page);
  expect(before.inspector).toBe(580);
  const max = 1512 - before.explorer - 320 - 2;
  await expect(separator).toHaveAttribute('aria-valuemax', String(max));
  const handle = (await separator.boundingBox())!;
  await page.mouse.move(handle.x + 1, handle.y + 120);
  await page.mouse.down();
  await page.mouse.move(5, handle.y + 120, { steps: 15 });
  await page.mouse.up();
  const dragged = await widths(page);
  expect(dragged.inspector, 'beyond the old 640 px').toBeGreaterThan(640);
  expect(dragged.inspector).toBe(max);
  expect(dragged.center, 'the centre keeps its minimum').toBeGreaterThanOrEqual(320);
  expect(dragged.center).toBeLessThan(330);
  expect(dragged.sideways).toBe(false);
  await expect(separator).toHaveAttribute('aria-valuenow', String(max));
  expect(await saved(page)).toBe(max);
  await page.screenshot({ path: test.info().outputPath('inspector-widest.png') });
  await separator.focus();
  await page.keyboard.press('Home');
  await expect(separator).toHaveAttribute('aria-valuenow', '260');
  await page.keyboard.press('ArrowLeft');
  await expect(separator).toHaveAttribute('aria-valuenow', '280');
  await page.keyboard.press('End');
  await expect(separator).toHaveAttribute('aria-valuenow', String(max));
  await page.keyboard.press('Control+b');
  await expect(page.locator('.explorer')).toBeHidden();
  await expect(separator).toHaveAttribute('aria-valuemax', String(1512 - 320 - 2));
  await separator.focus();
  await page.keyboard.press('End');
  await expect.poll(async () => (await widths(page)).inspector).toBe(1512 - 320 - 2);
  expect((await widths(page)).center).toBeGreaterThanOrEqual(320);
  const actions = await page.locator('.inspector .inspector-head').evaluate((line) => ({
    right: line.querySelector('.inspector-close')!.getBoundingClientRect().right,
    inspector: line.closest('.inspector')!.getBoundingClientRect().right,
  }));
  expect(actions.right).toBeLessThanOrEqual(actions.inspector);
});

test('inspector: a saved width larger than the window is drawn within it, never written down, and comes back in a wider one', async ({
  page,
}) => {
  const paths = fixture();
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('wide-seeded')) {
      sessionStorage.setItem('wide-seeded', '1');
      localStorage.setItem(
        'aae-layout',
        JSON.stringify({ explorer: true, inspector: true, bottom: false, inspectorWidth: 3000 }),
      );
    }
  });
  await page.setViewportSize({ width: 1512, height: 694 });
  await only(page, [paths.alfa]);
  await page.goto('/');
  await row(page, paths.alfa).click();
  await openLongFile(page);
  const separator = page.getByRole('separator', { name: 'Largura do inspetor' });
  for (const [width, height] of [
    [1512, 694],
    [1100, 700],
    [1920, 1080],
  ]) {
    await page.setViewportSize({ width, height });
    await expect
      .poll(async () => Math.floor((await widths(page)).center / 10), `${width}: the centre`)
      .toBe(32);
    const now = await widths(page);
    expect(now.center).toBeGreaterThanOrEqual(320);
    expect(now.sideways, `${width}: no sideways scroll`).toBe(false);
    await expect(separator).toHaveAttribute('aria-valuenow', String(now.inspector));
    await expect(separator).toHaveAttribute('aria-valuemax', String(now.inspector));
    expect(await saved(page), `${width}: the preference stays`).toBe(3000);
  }
  await page.setViewportSize({ width: 749, height: 396 });
  await expect(page.locator('.inspector h2')).toHaveText('longo.md');
  await expect(page.locator('.explorer')).toBeHidden();
  const compact = await widths(page);
  expect(compact.inspector).toBe(Math.round(749 * 0.44));
  expect(compact.center).toBeGreaterThanOrEqual(418);
  expect(Number(await separator.getAttribute('aria-valuemax'))).toBeCloseTo(749 * 0.44, 1);
  expect(compact.sideways).toBe(false);
  expect(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight)).toBe(
    true,
  );
  await expect(page.getByRole('button', { name: 'Início', exact: true })).toBeInViewport();
  await page.screenshot({ path: test.info().outputPath('inspector-compact.png') });
  expect(await saved(page)).toBe(3000);
  await page.reload();
  expect(await saved(page)).toBe(3000);
});

async function overlaps(line: Locator) {
  return line.evaluate((row) => {
    const cells = [...row.children].filter((cell) => getComputedStyle(cell).display !== 'none');
    const extent = (cell: Element) => {
      let { left, right, top, bottom } = cell.getBoundingClientRect();
      for (const item of cell.querySelectorAll('*')) {
        const box = item.getBoundingClientRect();
        if (!box.width) continue;
        left = Math.min(left, box.left);
        right = Math.max(right, box.right);
        top = Math.min(top, box.top);
        bottom = Math.max(bottom, box.bottom);
      }
      return { left, right, top, bottom };
    };
    const found: string[] = [];
    // The class can wrap below the name. Check every pair in both dimensions.
    const boxes = cells.map(extent);
    for (const [i, a] of boxes.entries()) {
      for (const [j, b] of boxes.entries()) {
        if (j <= i) continue;
        const width = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const height = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (width > 0.5 && height > 0.5)
          found.push(`${cells[i].className} × ${cells[j].className}: ${width} × ${height}`);
      }
    }
    return found;
  });
}

test('Structure: a long class is cut inside its column, whole in its tooltip, and no cell runs over its neighbour at any width of the view', async ({
  page,
}) => {
  const paths = fixture();
  await only(page, [paths.alfa, paths.beta, paths.gama]);
  await page.setViewportSize({ width: 1512, height: 694 });
  await page.goto('/');
  await row(page, paths.alfa).click();
  await page.setViewportSize({ width: 1100, height: 694 });
  await runMoreAction(page, 'Mostrar inspetor');
  const separator = page.getByRole('separator', { name: 'Largura do inspetor' });
  await separator.focus();
  await page.keyboard.press('End');
  await page.setViewportSize({ width: 1512, height: 694 });
  const line = pane(page, paths.alfa).locator('.structure-row', { hasText: 'modulo' });
  await expect(line.locator('.structure-own-entry')).toHaveText('instruções próprias');
  await expect(line.locator('.structure-count').first()).toHaveText(/113/);
  expect(await overlaps(line)).toEqual([]);
  await line.screenshot({ path: test.info().outputPath('structure-class-beside-inspector.png') });
  const label = line.locator('.structure-own-entry');
  const labelCut = () =>
    label.evaluate((element) => [
      element.scrollWidth > element.clientWidth &&
        element.clientWidth > 24 &&
        element.checkVisibility({ visibilityProperty: true, opacityProperty: true }),
      getComputedStyle(element).textOverflow,
    ]);
  expect(await labelCut()).toEqual([false, 'ellipsis']);
  await label.hover();
  await expect(label).toHaveAttribute(
    'title',
    'Pasta com instruções próprias: AGENTS.md e CLAUDE.md',
  );
  const labelCuts: string[] = [];
  const kind = pane(page, paths.alfa).locator('.structure-kind');
  await expect(kind).toHaveText('Instruções');
  await kind.hover();
  await expect(kind).not.toHaveAttribute('title');
  const folderRow = pane(page, paths.alfa).locator('.structure-row', { hasText: 'uma-pasta-com' });
  const items = folderRow.locator('.structure-items');
  await expect(folderRow.locator('.structure-open')).toHaveAttribute('title', / · 2 itens$/);
  const cuts: string[] = [];
  for (const views of ['inspector', 'alone']) {
    if (views === 'alone') await runMoreAction(page, 'Recolher inspetor');
    for (const width of [1000, 1100, 1200, 1300, 1400, 1512, 1700, 1920]) {
      if (views === 'inspector' && width < 1024) continue;
      await page.setViewportSize({ width, height: 694 });
      await expect(page.locator('.inspector')).toHaveCount(views === 'inspector' ? 1 : 0);
      expect(await overlaps(line), `${views} views, ${width} px`).toEqual([]);
      if ((await labelCut())[0]) {
        await label.dispatchEvent('mouseover');
        await expect(label, `${views} views, ${width} px`).toHaveAttribute(
          'title',
          'instruções próprias\nPasta com instruções próprias: AGENTS.md e CLAUDE.md',
        );
        labelCuts.push(`${views}×${width}`);
      }
      const room = await items.evaluate((element) => [element.clientWidth, element.scrollWidth]);
      if (room[0] > 0 && room[0] < room[1]) {
        await items.hover();
        await expect(items, `${views} views, ${width} px`).toHaveAttribute('title', '2 itens');
        cuts.push(`${views}×${width}`);
      } else if (room[0] >= room[1]) {
        await items.hover();
        await expect(items, `${views} views, ${width} px`).not.toHaveAttribute('title');
      }
    }
  }
  expect(labelCuts.length, 'widths that cut the class').toBeGreaterThan(0);
  test
    .info()
    .annotations.push({ type: 'count cut in part', description: cuts.join(', ') || 'none' });
  await page.setViewportSize({ width: 749, height: 396 });
  expect(await overlaps(line), 'compact window').toEqual([]);
  await pane(page, paths.alfa)
    .locator('.structure-view')
    .screenshot({ path: test.info().outputPath('structure-compact.png') });
  await page.setViewportSize({ width: 1512, height: 694 });
  expect(
    await overlaps(pane(page, paths.alfa).locator('.structure-columns .structure-grid')),
  ).toEqual([]);
});

async function centreOverflow(page: Page) {
  return page.evaluate(() => {
    const centre = document.querySelector('.map-workspace')!;
    const found: string[] = [];
    if (centre.scrollWidth > centre.clientWidth + 0.5)
      found.push(`centre ${centre.clientWidth}/${centre.scrollWidth}`);
    const box = centre.getBoundingClientRect();
    for (const control of centre.querySelectorAll(':is(button, summary)')) {
      const own = control.getBoundingClientRect();
      if (!own.width || control.closest('.react-flow__node')) continue;
      if (own.left < box.left - 0.5 || own.right > box.right + 0.5)
        found.push(
          `${control.getAttribute('aria-label') || control.textContent} outside the centre`,
        );
    }
    return found;
  });
}
const separatorOf = (page: Page) => page.getByRole('separator', { name: 'Largura do inspetor' });
const aria = async (page: Page) => Number(await separatorOf(page).getAttribute('aria-valuenow'));

test.describe('1512×671 at 125%', () => {
  test.use({ viewport: { width: 1512, height: 671 }, deviceScaleFactor: 1.25 });

  test('inspector at its widest: the centre never scrolls sideways and every control of the view stays in it, also with a tool below and in the compact window; the preference does not change', async ({
    page,
  }) => {
    const paths = fixture();
    await only(page, [paths.alfa, paths.beta, paths.gama]);
    await page.goto('/');
    await row(page, paths.alfa).click();
    await openLongFile(page);
    const explorer = (await widths(page)).explorer;
    await separatorOf(page).focus();
    await page.keyboard.press('End');
    const single = 1512 - explorer - 320 - 2;
    await expect(separatorOf(page)).toHaveAttribute('aria-valuenow', String(single));
    expect(await saved(page)).toBe(single);
    expect(await centreOverflow(page)).toEqual([]);
    await fromTree(page, 'beta');
    await expect(pane(page, paths.beta)).toBeVisible();
    await expect(page.locator('.inspector')).toHaveCount(0);
    await runMoreAction(page, 'Mostrar inspetor');
    expect(await aria(page)).toBe(single);
    expect(await centreOverflow(page)).toEqual([]);
    await page
      .locator('.dock-tools')
      .getByRole('button', { name: 'Auditoria', exact: true })
      .click();
    await expect(page.locator('.bottom-panel')).toBeVisible();
    expect(await centreOverflow(page)).toEqual([]);
    await page.screenshot({ path: test.info().outputPath('widest-audit.png') });
    await page
      .locator('.dock-tools')
      .getByRole('button', { name: 'Auditoria', exact: true })
      .click();
    await fromTree(page, 'alfa');
    await expect(page.locator('.inspector')).toHaveCount(0);
    await runMoreAction(page, 'Mostrar inspetor');
    await page.setViewportSize({ width: 1024, height: 700 });
    await expect.poll(async () => (await widths(page)).center).toBeGreaterThanOrEqual(320);
    expect(await centreOverflow(page)).toEqual([]);
    await page.setViewportSize({ width: 749, height: 396 });
    await expect(page.locator('.inspector')).toHaveCount(0);
    expect(await centreOverflow(page)).toEqual([]);
    await openLongFile(page);
    expect(Number(await separatorOf(page).getAttribute('aria-valuemax'))).toBeCloseTo(
      749 * 0.44,
      1,
    );
    expect(await centreOverflow(page)).toEqual([]);
    await page.screenshot({ path: test.info().outputPath('compact-inspector.png') });
    expect(await saved(page)).toBe(single);
  });
});

test('a choice on Home still being read gives way to what the user does meanwhile; without it, it applies', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1512, height: 694 });
  const paths = fixture();
  await only(page, [paths.alfa, paths.beta], [paths.delta]);
  let held = 0;
  await page.route('**/api/open', async (route) => {
    if (held) await new Promise((resolve) => setTimeout(resolve, held));
    await route.continue();
  });
  await page.goto('/');
  held = 4000;
  await row(page, paths.delta).click();
  await page.keyboard.press('Control+k');
  await page.getByLabel('Buscar arquivos').fill('docs/longo.md');
  await page.locator('.search-results button', { hasText: 'longo.md' }).first().click();
  await expect(pane(page, paths.alfa)).toBeVisible();
  await expect(page.locator(`[data-root-header="${paths.delta}"]`)).toHaveCount(1, {
    timeout: 15000,
  });
  await page.waitForTimeout(300);
  expect(await shown(page)).toEqual({ view: 'alfa', panes: 1 });
  await expect(page.locator('.breadcrumbs [aria-current="location"]')).toHaveText('longo.md');
  await only(page, [paths.alfa, paths.beta], [paths.delta]);
  held = 0;
  await page.reload();
  held = 2000;
  await row(page, paths.delta).click();
  await expect(pane(page, paths.delta)).toBeVisible({ timeout: 15000 });
  expect(await shown(page)).toEqual({ view: 'delta', panes: 1 });
});

test('Voltar, Avançar and Alt+← from Home show the view as it was left', async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 694 });
  const paths = fixture();
  await only(page, [paths.alfa, paths.beta]);
  await page.goto('/');
  await row(page, paths.beta).click();
  expect(await shown(page)).toEqual({ view: 'beta', panes: 1 });
  const back = page.getByRole('button', { name: 'Voltar seleção', exact: true });
  const forward = page.getByRole('button', { name: 'Avançar seleção', exact: true });
  await home(page).click();
  await back.click();
  await expect(pane(page, paths.beta)).toBeVisible();
  expect(await shown(page)).toEqual({ view: 'beta', panes: 1 });
  await back.click();
  await expect(page.locator('.breadcrumbs')).toHaveText('Início');
  await forward.click();
  await expect(pane(page, paths.beta)).toBeVisible();
  expect(await shown(page)).toEqual({ view: 'beta', panes: 1 });
  await home(page).click();
  await page.keyboard.press('Alt+ArrowLeft');
  await expect(pane(page, paths.beta)).toBeVisible();
  await page.getByRole('button', { name: 'Mapa de beta', exact: true }).click();
  await home(page).click();
  await back.click();
  await expect(pane(page, paths.beta)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Mapa de beta', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});
