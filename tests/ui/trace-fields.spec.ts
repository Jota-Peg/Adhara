import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sessionHeaders, setAs, writeTree } from './helpers';
import { runMoreAction } from './more-menu';

function fixture() {
  const base = mkdtempSync(join(tmpdir(), 'aae-trace-fields-'));
  const tree: Record<string, string> = {
    'loja/CLAUDE.md': '# Loja\nAntes de mexer, leia @docs/arquitetura.md.\n',
    'loja/docs/arquitetura.md': '# Arquitetura\n',
    'loja/memory/decisoes.md': '# Decisões\n',
    'playground/CLAUDE.md': '# Playground\n',
  };
  writeTree(base, tree);
  return { loja: join(base, 'loja'), playground: join(base, 'playground') };
}

async function session(page: Page) {
  const headers = await sessionHeaders(page);
  return {
    close: async () => {
      for (const old of (await (await page.request.get('/api/workspace', { headers })).json())
        .roots)
        await page.request.post('/api/close', { headers, data: { path: old.path } });
    },
    open: async (path: string) =>
      expect((await page.request.post('/api/open', { headers, data: { path } })).status()).toBe(
        200,
      ),
  };
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem('aae-layout'))
      localStorage.setItem(
        'aae-layout',
        JSON.stringify({ inspector: false, bottom: false, bottomHeight: 300 }),
      );
  });
});

test('trace fields: relative paths, candidates and errors next to the field, Enter traces, no global banner', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const { loja, playground } = fixture();
  const api = await session(page);
  await api.close();
  await api.open(loja);
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.getByRole('button', { name: 'Caminho', exact: true }).click();
  const a = page.getByLabel('Arquivo de origem A'),
    b = page.getByLabel('Arquivo de destino B');
  const summary = page.locator('.trace-summary');
  await expect(page.locator('.bottom-content')).toBeEmpty();

  await a.fill('loja/CLAUDE.md');
  await b.fill('docs/arquitetura.md');
  await b.press('Enter');
  await expect(summary).toHaveText('1 passo');
  await a.fill('CLAUDE.md');
  await expect(summary).toHaveCount(0);
  await a.press('Enter');
  await expect(summary).toContainText('1 passo');
  await a.fill(join(loja, 'CLAUDE.md'));
  await page.getByRole('button', { name: 'Traçar', exact: true }).click();
  await expect(summary).toContainText('1 passo');

  await expect(summary.locator('span')).toHaveCount(0);
  await b.fill('nada/decisoes.md');
  await b.press('Enter');
  await expect(page.locator('#trace-end-message span')).toHaveText('Nenhum arquivo neste caminho.');
  await expect(page.locator('#trace-end-message').getByRole('button')).toHaveCount(0);
  await b.fill('decisoes.md');
  await b.press('Enter');
  const message = page.locator('#trace-end-message');
  await expect(message.locator('span')).toHaveText('Nenhum arquivo neste caminho. Com esse final:');
  await expect(b).toHaveAttribute('aria-invalid', 'true');
  await expect(b).toHaveAttribute('aria-describedby', 'trace-end-message');
  await expect(message.getByRole('button')).toHaveText(['loja/memory/decisoes.md']);
  await expect(page.locator('#trace-start-message')).toHaveCount(0);
  await expect(page.locator('.error-banner')).toHaveCount(0);
  await expect(summary).toHaveCount(0);
  await page
    .locator('.tool-panel')
    .screenshot({ path: test.info().outputPath('trace-not-found-dark.png') });
  await b.press('End');
  await b.pressSequentially(' ');
  await expect(message).toHaveCount(0);
  await expect(b).not.toHaveAttribute('aria-invalid', /.*/);
  await b.press('Enter');
  await message.getByRole('button', { name: 'loja/memory/decisoes.md' }).click();
  await expect(b).toHaveValue('loja/memory/decisoes.md');
  await expect(message).toHaveCount(0);
  await b.press('Enter');
  await expect(page.locator('.bottom-content')).toHaveText('Nenhum caminho seguindo as setas.');

  await api.open(playground);
  await page.reload();
  await expect(page.locator('.explorer .root-section')).toHaveCount(2);
  if (!(await page.locator('.tool-trace').isVisible()))
    await page.getByRole('button', { name: 'Caminho', exact: true }).click();
  await a.fill('CLAUDE.md');
  await b.fill('docs/arquitetura.md');
  await page.getByRole('button', { name: 'Traçar', exact: true }).click();
  const choices = page.locator('#trace-start-message');
  await expect(choices).not.toContainText('Escolha');
  await expect(choices.getByRole('button')).toHaveText(['loja/CLAUDE.md', 'playground/CLAUDE.md']);
  await expect(page.locator('.error-banner')).toHaveCount(0);
  for (const [theme, next] of [
    ['dark', 'claro'],
    ['light', 'escuro'],
  ]) {
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await page
      .locator('.tool-panel')
      .screenshot({ path: test.info().outputPath(`trace-candidates-${theme}.png`) });
    await runMoreAction(page, `Ativar tema ${next}`);
  }
  await a.fill('playground/CLAUDE.md');
  await a.press('Enter');
  await expect(page.locator('.bottom-content')).toHaveText('Nenhum caminho seguindo as setas.');
  await expect(page.locator('#trace-start-message')).toHaveCount(0);
  await a.fill('CLAUDE.md');
  await a.press('Enter');
  await choices.getByRole('button', { name: 'loja/CLAUDE.md' }).click();
  await expect(a).toHaveValue('loja/CLAUDE.md');
  await expect(a).toBeFocused();
  await a.press('Enter');
  await expect(summary).toContainText('1 passo');

  await page.route('**/api/trace', (route) =>
    route.fulfill({ status: 400, json: { error: 'Selecione dois arquivos do workspace.' } }),
  );
  await b.press('Enter');
  await expect(page.locator('.trace-error')).toHaveText('Selecione dois arquivos do workspace.');
  await expect(page.locator('.error-banner')).toHaveCount(0);
  await b.fill('docs/arquitetura.md ');
  await expect(page.locator('.trace-error')).toHaveCount(0);
  expect(errors).toEqual([]);
  await api.close();
});

test('trace fields show the end of a long path: the project-relative path, the absolute one in the tooltip', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const segment = (name: string) => `${name}-${'com-um-nome-bem-comprido-'.repeat(2)}fim`;
  const loja = join(
    mkdtempSync(join(tmpdir(), 'aae-trace-long-')),
    segment('primeira'),
    segment('segunda'),
    segment('terceira'),
    'loja',
  );
  const record = join(loja, 'docs/decisoes-de-arquitetura/registro-de-decisoes.md');
  mkdirSync(join(record, '..'), { recursive: true });
  writeFileSync(
    join(loja, 'CLAUDE.md'),
    '# Loja\nLeia @docs/decisoes-de-arquitetura/registro-de-decisoes.md.\n',
  );
  writeFileSync(record, '# Registro\n');
  const api = await session(page);
  await api.close();
  await api.open(loja);
  await page.goto('/');
  const a = page.getByLabel('Arquivo de origem A'),
    b = page.getByLabel('Arquivo de destino B');
  const showsEnd = (field: typeof a) =>
    field.evaluate(
      (input: HTMLInputElement) => input.scrollLeft + input.clientWidth >= input.scrollWidth - 1,
    );
  const tooltip = (path: string) => new RegExp(`^${path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`);

  const claude = page.locator('.explorer').getByRole('button', { name: 'CLAUDE.md', exact: true });
  await page.getByRole('button', { name: 'Explorador', exact: true }).click();
  await claude.click();
  await expect(claude).toHaveAttribute('aria-current', 'true');
  await claude.click();
  await setAs(page, 'A');
  await expect.poll(() => showsEnd(a)).toBe(true);
  await expect(a).toHaveValue('loja/CLAUDE.md');
  await expect(a).toHaveAttribute('title', tooltip(join(loja, 'CLAUDE.md')));

  await b.fill(record);
  expect(await b.evaluate((input: HTMLInputElement) => input.scrollWidth > input.clientWidth)).toBe(
    true,
  );
  await a.focus();
  await expect.poll(() => showsEnd(b)).toBe(true);
  await expect(b).toHaveAttribute('title', tooltip(record));
  await b.press('Enter');
  await expect(page.locator('.trace-summary')).toHaveText('1 passo');
  expect(errors).toEqual([]);
  await api.close();
});

test('trace fields: a chosen file keeps designating it, or leaves the field, when the opened projects change', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const segment = (name: string) => `${name}-${'com-um-nome-bem-comprido-'.repeat(2)}fim`;
  const base = join(mkdtempSync(join(tmpdir(), 'aae-trace-chosen-')), segment('base'));
  const v1 = join(base, segment('v1'), 'loja'),
    v2 = join(base, segment('v2'), 'loja'),
    mono = join(base, 'mono');
  for (const root of [v1, v2, join(mono, 'loja')]) {
    mkdirSync(join(root, 'docs'), { recursive: true });
    writeFileSync(join(root, 'CLAUDE.md'), '# Loja\n[Decisões](docs/d.md)\n');
    writeFileSync(join(root, 'docs/d.md'), '# D\n');
  }
  writeFileSync(join(mono, 'AGENTS.md'), '# Mono\n');
  const call = async (operation: string, path: string) => {
    const response = await page.request.post(`/api/${operation}`, {
      headers: await sessionHeaders(page),
      data: { path },
    });
    expect(response.ok(), await response.text()).toBeTruthy();
  };
  const api = await session(page);
  await api.close();
  await api.open(v1);
  await page.goto('/');
  const tree = page.locator('.explorer');
  const showTree = async () => {
    await expect(page.locator('.home-list, .map-workspace').first()).toBeVisible();
    if (await page.locator('.home-list').count())
      await page.getByRole('button', { name: 'Explorador', exact: true }).click();
    await expect(tree).toBeVisible();
  };
  const a = page.getByLabel('Arquivo de origem A'),
    b = page.getByLabel('Arquivo de destino B');
  const reread = async () => {
    await page.getByRole('button', { name: 'Reler projetos', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Reler projetos', exact: true })).toBeEnabled();
  };
  const showsEnd = () =>
    a.evaluate(
      (input: HTMLInputElement) =>
        input.scrollWidth > input.clientWidth &&
        input.scrollLeft + input.clientWidth >= input.scrollWidth - 1,
    );
  const claude = tree.getByTitle(join(v1, 'CLAUDE.md'), { exact: true });
  await showTree();
  await claude.click();
  await expect(claude).toHaveAttribute('aria-current', 'true');
  await claude.click();
  await setAs(page, 'A');
  await expect(a).toHaveValue('loja/CLAUDE.md');

  await call('open', mono);
  await call('close', v1);
  await reread();
  await expect(tree.locator('.root-overview strong')).toHaveText(['mono']);
  await expect(a).toHaveValue('');

  await call('open', v1);
  await reread();
  await showTree();
  await tree.getByTitle(join(v1, 'CLAUDE.md'), { exact: true }).click();
  await setAs(page, 'A');
  await expect(a).toHaveValue(join(v1, 'CLAUDE.md'));
  await expect.poll(showsEnd).toBe(true);

  await call('close', mono);
  await reread();
  await expect(a).toHaveValue('loja/CLAUDE.md');
  await call('open', v2);
  await reread();
  await expect(tree.locator('.root-overview strong')).toHaveText(['loja', 'loja']);
  await expect(a).toHaveValue(join(v1, 'CLAUDE.md'));
  await expect(a).toHaveAttribute('title', join(v1, 'CLAUDE.md'));
  await b.fill(join(v1, 'docs/d.md'));
  await b.press('Enter');
  await expect(page.locator('#trace-start-message')).toHaveCount(0);
  await expect(page.locator('.trace-summary')).toHaveText('1 passo');
  expect(errors).toEqual([]);
  await api.close();
});

test('trace: suggestions and steps written relative to their project, after its name, with the absolute path in the tooltip; one line per step; a long trace opens readable', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const base = mkdtempSync(join(tmpdir(), 'aae-trace-relative-'));
  const chain = ['CLAUDE.md', ...'abcdefgh'.split('').map((letter) => `docs/${letter}.md`)];
  const tree: Record<string, string> = {};
  chain.forEach((file, index) => {
    const next = chain[index + 1];
    tree[`cadeia/${file}`] = next
      ? `# ${file}\n[Next](${index ? next.slice(5) : next})\n`
      : `# ${file}\n`;
  });
  writeTree(base, tree);
  const root = join(base, 'cadeia');
  const api = await session(page);
  await api.close();
  await api.open(root);
  await page.setViewportSize({ width: 1512, height: 694 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Caminho', exact: true }).click();
  const a = page.getByLabel('Arquivo de origem A'),
    b = page.getByLabel('Arquivo de destino B');
  await a.fill('docs/b');
  const options = page.locator('#start-files option');
  await expect(options).toHaveCount(1);
  expect(await options.first().getAttribute('value')).toBe('cadeia/docs/b.md');
  await a.fill('CLAUDE');
  expect(
    await options.evaluateAll((list) => list.map((o) => (o as HTMLOptionElement).value)),
  ).toEqual(['cadeia/CLAUDE.md']);
  await a.fill(`${root}/docs/c`);
  await expect(options).toHaveCount(1);
  expect(await options.first().getAttribute('value')).toBe('cadeia/docs/c.md');
  await a.fill('cadeia/CLAUDE.md');
  await b.fill('cadeia/docs/h.md');
  await page.getByRole('button', { name: 'Traçar', exact: true }).click();
  await expect(page.locator('.trace-summary')).toContainText('8 passos');
  const steps = page.locator('.trace-step > button:not(.step-evidence)');
  await expect(steps).toHaveCount(9);
  await expect(steps.first()).toHaveText('cadeia/CLAUDE.md');
  await expect(steps.first()).toHaveAttribute('title', join(root, 'CLAUDE.md'));
  await expect(steps.last()).toHaveText('cadeia/docs/h.md');
  for (const step of await steps.all()) {
    const box = (await step.boundingBox())!;
    expect(box.height).toBeLessThan(24);
  }
  const map = page.locator('.react-flow__viewport').last();
  await expect(page.locator('.react-flow__node-file').first()).toBeVisible();
  await page.waitForTimeout(800);
  const zoom = await map.evaluate(
    (element) => new DOMMatrix(getComputedStyle(element).transform).a,
  );
  const scale = await page.evaluate(() => window.devicePixelRatio || 1);
  expect(zoom * scale).toBeGreaterThanOrEqual(0.99);
  expect(errors).toEqual([]);
  await api.close();
});
