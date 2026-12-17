import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { enterProject, openOnly, scanDone, sessionHeaders, writeTree } from './helpers';
import { runProjectsAction } from './more-menu';

test.use({ actionTimeout: 10000 });

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem('aae-layout'))
      localStorage.setItem('aae-layout', JSON.stringify({ inspector: false, bottom: false }));
  });
});

function fixture() {
  const base = mkdtempSync(join(tmpdir(), 'aae-views-'));
  const alfa = join(base, 'alfa');
  const beta = join(alfa, 'equipes', 'beta');
  const delta = join(alfa, 'node_modules', 'delta-pkg');
  const gama = join(base, 'gama');
  writeTree(alfa, {
    'AGENTS.md': '# Alfa\n[Guia](docs/guia.md)\n[Beta](equipes/beta/notas.md)\n',
    'docs/guia.md': '# Guia\n',
  });
  writeTree(beta, { 'CLAUDE.md': '# Beta\n[Notas](notas.md)\n', 'notas.md': '# Notas\n' });
  writeTree(delta, { 'AGENTS.md': '# Pacote\n[Leia](leia.md)\n', 'leia.md': '# Leia\n' });
  writeTree(gama, { 'AGENTS.md': '# Gama\n[Plano](plano.md)\n', 'plano.md': '# Plano\n' });
  return { alfa, beta, delta, gama };
}
const nameOf = (path: string) => path.split('/').at(-1)!;

async function openedRoots(page: Page) {
  const headers = await sessionHeaders(page);
  const model = await (await page.request.get('/api/workspace', { headers })).json();
  return (model.roots as { path: string }[]).map((root) => root.path).sort();
}

async function shown(page: Page) {
  const view = page.locator('.map-workspace > .scope-pane');
  return (await view.count()) ? ((await view.getAttribute('data-scope')) ?? '') : '';
}

async function views(page: Page) {
  const home = !!(await page.locator('.home-list').count());
  const offered = (
    await page
      .locator(home ? '.home-row.is-folder' : '[data-root-header]')
      .evaluateAll(
        (rows, home) =>
          rows.map((row) =>
            home ? (row as HTMLElement).dataset.project! : (row as HTMLElement).dataset.rootHeader!,
          ),
        home,
      )
  ).sort();
  if (home || !offered.length) return offered;
  const panes = await page.locator('.map-workspace > *').count();
  const view = await shown(page);
  return panes === 1 && offered.includes(view) ? offered : [...offered, `${panes} panes, ${view}`];
}
async function settled(page: Page) {
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await scanDone(page);
}
async function expectOneViewPerProject(page: Page, context: string) {
  await settled(page);
  const roots = await openedRoots(page);
  await expect
    .poll(async () => await views(page), { message: context, timeout: 5000 })
    .toEqual(roots);
  return roots;
}
async function addDirectory(page: Page, path: string) {
  await runProjectsAction(page, 'Adicionar pasta');
  await page.getByLabel('Caminho da pasta').fill(path);
  await page.getByRole('button', { name: 'Abrir esta pasta' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(
    page.getByRole('region', { name: `Painel da pasta ${path.split('/').at(-1)}`, exact: true }),
  ).toBeVisible();
}
async function removeFromTree(page: Page, path: string) {
  await expect(page.locator('.home-list, .map-workspace').first()).toBeVisible();
  if (await page.locator('.home-list').count()) await enterProject(page);
  await page.getByRole('button', { name: `Fechar ${nameOf(path)}`, exact: true }).click();
  await expect(page.getByText(`${nameOf(path)} fechado`)).toBeVisible();
}

async function forgetFromOpenProject(page: Page, path: string) {
  await runProjectsAction(page, 'Abrir projeto');
  const cases = page.getByRole('dialog', { name: 'Abrir projeto' });
  await cases
    .locator('.saved-case', { hasText: path })
    .getByRole('button', { name: `Remover o projeto ${nameOf(path)} do aplicativo…`, exact: true })
    .click();
  const confirmation = page.getByRole('dialog', {
    name: `Remover ${nameOf(path)} do aplicativo?`,
    exact: true,
  });
  await confirmation.getByRole('button', { name: 'Remover projeto', exact: true }).click();
  await expect(confirmation).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
}

test('opening a project after Home keeps a view for the project already open', async ({ page }) => {
  const { alfa, gama } = fixture();
  const close = await openOnly(page, [alfa]);
  await page.goto('/');
  await expect(page.locator('.breadcrumbs')).toHaveText('Início');
  expect(await expectOneViewPerProject(page, 'restored')).toEqual([alfa]);
  await addDirectory(page, gama);
  expect(await expectOneViewPerProject(page, 'gama after a restore')).toEqual([alfa, gama]);
  await removeFromTree(page, gama);
  await expectOneViewPerProject(page, 'gama removed');
  await page.getByRole('button', { name: 'Início', exact: true }).click();
  await expect(page.locator('.breadcrumbs')).toHaveText('Início');
  await addDirectory(page, gama);
  expect(await expectOneViewPerProject(page, 'gama after Home')).toEqual([alfa, gama]);
  expect(await shown(page)).toBe(gama);
  await page
    .getByRole('button', { name: `Ir para o projeto ${nameOf(alfa)}`, exact: true })
    .click();
  await expect.poll(() => shown(page)).toBe(alfa);
  await page
    .getByRole('button', { name: `Ir para o projeto ${nameOf(gama)}`, exact: true })
    .click();
  await expect.poll(() => shown(page)).toBe(gama);
  await expect(
    page.locator('.map-workspace').getByRole('button', { name: /^Remover o projeto / }),
  ).toHaveCount(0);
  await close();
});

test('removing a project that is a folder of another open project does not bring its view back', async ({
  page,
}) => {
  const { alfa, beta } = fixture();
  const close = await openOnly(page, []);
  await page.goto('/');
  await addDirectory(page, alfa);
  await addDirectory(page, beta);
  expect(await expectOneViewPerProject(page, 'alfa and beta')).toEqual([alfa, beta]);
  const betaPane = page.getByRole('region', {
    name: `Painel da pasta ${beta.split('/').at(-1)}`,
    exact: true,
  });
  await betaPane.locator('.structure-open', { hasText: 'notas.md' }).click();
  await expect(page.locator('.breadcrumbs [aria-current="location"]')).toHaveText('notas.md');
  await forgetFromOpenProject(page, beta);
  expect(await expectOneViewPerProject(page, 'beta removed')).toEqual([alfa]);
  await expect(betaPane).toHaveCount(0);
  await page.getByRole('button', { name: 'Reler projetos' }).click();
  expect(await expectOneViewPerProject(page, 'reread')).toEqual([alfa]);
  for (let step = 0; step < 4; step++) {
    const back = page.getByRole('button', { name: 'Voltar seleção' });
    if (await back.isDisabled()) break;
    await back.click();
    expect(await expectOneViewPerProject(page, `back ${step + 1}`)).toEqual([alfa]);
  }
  await page.reload();
  await expectOneViewPerProject(page, 'reload');
  await addDirectory(page, beta);
  expect(await expectOneViewPerProject(page, 'beta reopened')).toEqual([alfa, beta]);
  await removeFromTree(page, beta);
  expect(await expectOneViewPerProject(page, 'beta removed from the tree')).toEqual([alfa]);
  await addDirectory(page, beta);
  await removeFromTree(page, alfa);
  expect(await expectOneViewPerProject(page, 'alfa removed')).toEqual([beta]);
  await close();
});

test('random sequences of open, remove, switch, reread and reload keep every project reachable', async ({
  page,
}) => {
  test.setTimeout(600000);
  const { alfa, beta, delta, gama } = fixture();
  const all = [alfa, beta, delta, gama];
  let seed = 20261114;
  const random = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let value = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
  const pick = <T>(items: T[]) => items[Math.floor(random() * items.length)];
  const close = await openOnly(page, []);
  await page.goto('/');
  for (let sequence = 0; sequence < 30; sequence++) {
    await openOnly(page, []);
    await page.reload();
    const log: string[] = [];
    for (let step = 0; step < 6; step++) {
      const open = await openedRoots(page);
      const closed = all.filter((path) => !open.includes(path));
      const actions = [
        ...(closed.length ? ['open', 'open'] : []),
        ...(open.length ? ['remove', 'remove'] : []),
        ...(open.length > 1 ? ['switch'] : []),
        ...(open.length ? ['reread'] : []),
        'reload',
      ];
      const action = pick(actions);
      const context = () => `sequence ${sequence}: ${[...log].join(' → ')}`;
      if (action === 'open') {
        const path = pick(closed);
        log.push(`open ${nameOf(path)}`);
        await addDirectory(page, path);
      } else if (action === 'remove') {
        const path = pick(open);
        const usePane = random() < 0.5 && (await shown(page)) === path;
        log.push(`remove ${nameOf(path)}${usePane ? ' (Abrir projeto)' : ''}`);
        if (usePane) await forgetFromOpenProject(page, path);
        else await removeFromTree(page, path);
      } else if (action === 'switch') {
        const path = pick(open);
        log.push(`switch to ${nameOf(path)}`);
        await settled(page);
        if (await page.locator('.home-list').count())
          await page.locator(`.home-row[data-project="${path}"] .structure-open`).click();
        else
          await page
            .locator(`[data-root-header="${path}"]`)
            .getByRole('button', { name: `Ir para o projeto ${nameOf(path)}`, exact: true })
            .click();
        await expect.poll(() => shown(page), { message: context() }).toBe(path);
      } else if (action === 'reread') {
        log.push('reread');
        await page.getByRole('button', { name: 'Reler projetos' }).click();
      } else {
        log.push('reload');
        await page.reload();
      }
      const before = await openedRoots(page);
      const roots = await expectOneViewPerProject(page, context());
      expect(roots, context()).toEqual(before);
    }
  }
  await close();
});

test('an arrangement of views saved by an earlier version loads without an error and is ignored', async ({
  page,
}) => {
  const { alfa, gama } = fixture();
  await page.addInitScript(
    ([alfa, gama]) => {
      if (sessionStorage.getItem('arrangement-seeded')) return;
      sessionStorage.setItem('arrangement-seeded', '1');
      const arrangement = {
        order: [`scope:${gama}`, `scope:${alfa}`],
        minimized: [`scope:${alfa}`],
        orientation: 'rows',
      };
      localStorage.setItem(
        'aae-layout',
        JSON.stringify({ inspector: false, bottom: false, ...arrangement, views: arrangement }),
      );
    },
    [alfa, gama],
  );
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const close = await openOnly(page, [alfa, gama]);
  await page.goto('/');
  await enterProject(page, 'alfa');
  await expect(page.locator('.map-workspace > .scope-pane')).toHaveAttribute('data-scope', alfa);
  await expect(page.locator('.map-workspace > *')).toHaveCount(1);
  await expect(page.locator('.workspace-view-strip')).toHaveCount(0);
  await page
    .getByRole('button', { name: `Ir para o projeto ${nameOf(gama)}`, exact: true })
    .click();
  await expect(page.locator('.map-workspace > .scope-pane')).toHaveAttribute('data-scope', gama);
  await page.getByRole('button', { name: 'Explorador', exact: true }).click();
  await expect
    .poll(() => page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('aae-layout')!))))
    .not.toContain('minimized');
  expect(errors).toEqual([]);
  await close();
});
