import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  enterProject,
  folderSummary,
  newProfile,
  openOnly,
  partialStatus,
  readable,
  sessionHeaders,
  writeTree,
} from './helpers';
import { menuButton, runMoreAction } from './more-menu';

function laboratory() {
  const { lab } = JSON.parse(
    execFileSync(
      'python3',
      [
        'tests/create_audit_lab.py',
        '--destination',
        join(mkdtempSync(join(tmpdir(), 'aae-folder-map-')), 'lab'),
      ],
      { encoding: 'utf8' },
    ),
  );
  return lab as string;
}

const pane = (page: Page, scope: string) => page.locator(`.scope-pane[data-scope="${scope}"]`);
const card = (scope: Locator, path: string) =>
  scope.locator('.react-flow__node-file', { has: scope.page().locator(`strong[title="${path}"]`) });
const arrow = (scope: Locator, source: string, target: string) =>
  scope.locator(`g.folder-arrow[data-source="${source}"][data-target="${target}"]`);
const fromTree = (page: Page, path: string) => page.locator(`.tree-item[title="${path}"]`).click();

async function mapOf(page: Page, roots: string[], folder = roots[0]) {
  await openOnly(page, roots);
  await page.goto('/');
  const name = roots[0].split('/').at(-1)!;
  await enterProject(page, name);
  if (folder !== roots[0]) {
    await page
      .locator('.structure-row .structure-open', {
        hasText: new RegExp(`^${folder.split('/').at(-1)}$`),
      })
      .first()
      .click();
    await expect(page.locator('.breadcrumbs [aria-current="location"]')).toHaveText(
      folder.split('/').at(-1)!,
    );
  }
  await page.getByRole('button', { name: `Mapa de ${name}`, exact: true }).click();
  const view = pane(page, roots[0]);
  await expect(view.locator('.folder-map')).toBeVisible();
  return view;
}

async function routeProblems(scope: Locator) {
  return scope.evaluate((root) => {
    const boxes = [
      ...root.querySelectorAll(
        '.react-flow__node-file, .react-flow__node-outside, .react-flow__node-inbound',
      ),
    ].map((element) => ({
      id: element.getAttribute('data-id')!,
      rect: element.getBoundingClientRect(),
    }));
    const problems = new Set<string>();
    const arrows = [...root.querySelectorAll<SVGGElement>('g.folder-arrow')];
    for (const group of arrows) {
      const source = group.dataset.source!,
        target = group.dataset.target!;
      const from = boxes.find((box) => box.id === source)!.rect,
        to = boxes.find((box) => box.id === target)!.rect;
      if (to.left < from.left - 1) problems.add(`${source} → ${target} goes left`);
      const path = group.querySelector<SVGPathElement>('path.react-flow__edge-path')!;
      const length = path.getTotalLength();
      const matrix = path.getScreenCTM()!;
      for (let k = 0; k <= 80; k++) {
        const point = path.getPointAtLength((length * k) / 80);
        const { x, y } = new DOMPoint(point.x, point.y).matrixTransform(matrix);
        for (const box of boxes)
          if (
            box.id !== source &&
            box.id !== target &&
            x > box.rect.left + 1 &&
            x < box.rect.right - 1 &&
            y > box.rect.top + 1 &&
            y < box.rect.bottom - 1
          )
            problems.add(`${source} → ${target} crosses ${box.id}`);
      }
    }
    return { problems: [...problems], arrows: arrows.length, cards: boxes.length };
  });
}

const inFolder = (name: string) => `Na pasta ${name}`;

async function internalOnCards(scope: Locator) {
  const facts = await scope.locator('.item-tile .item-facts').allTextContents();
  return facts.reduce((sum, text) => sum + Number(/(\d+) dentro/.exec(text)?.[1] ?? 0), 0);
}

async function outsideTotal(scope: Locator) {
  const kinds = await scope.locator('.outside-group .outside-kind').allTextContents();
  return kinds.reduce((sum, text) => sum + Number(text.split('· ').at(-1)), 0);
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem('aae-layout'))
      localStorage.setItem('aae-layout', JSON.stringify({ inspector: false, bottom: false }));
  });
});

test('the root of aurora shows its items, the 42 references summed and placed, and no arrow behind a card', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const lab = laboratory();
  const root = join(lab, 'aurora');
  const view = await mapOf(page, [root, join(lab, 'compartilhado'), join(lab, 'sem-entrada')]);
  const at = (relative: string) => join(root, relative);

  const model = await (
    await page.request.get('/api/workspace', { headers: await sessionHeaders(page) })
  ).json();
  const written = model.edges.filter(
    (edge: { source: string; kind: string }) =>
      edge.source.startsWith(root + '/') && edge.kind !== 'scope',
  ).length;
  expect(written).toBe(42);
  await expect(view.locator('.map-notes')).toHaveCount(0);
  expect(await folderSummary(page)).toMatchObject({
    title: 'Na pasta raiz de aurora',
    items: '18',
    written: '42',
    between: '33',
    leave: '3',
    inside: '6',
    arrive: '0',
  });
  const drawn = (await view
    .locator('g.folder-arrow')
    .evaluateAll((groups) =>
      groups.map((group) => Number(group.getAttribute('data-count'))),
    )) as number[];
  const outside = await outsideTotal(view);
  expect(drawn.reduce((a, b) => a + b, 0) + outside + (await internalOnCards(view))).toBe(written);

  const expected: [string, string, number][] = [
    ['AGENTS.md', 'atalho.md', 1],
    ['AGENTS.md', 'ciclos', 1],
    ['AGENTS.md', 'convencao', 1],
    ['AGENTS.md', 'documentos', 1],
    ['AGENTS.md', 'equipes', 1],
    ['AGENTS.md', 'fluxos', 2],
    ['AGENTS.md', 'hostil.md', 1],
    ['AGENTS.md', 'hub.md', 1],
    ['AGENTS.md', 'skills', 1],
    ['agent-architecture.json', 'fluxos', 4],
    ['fluxos', 'memory', 1],
    ['hub.md', 'hub', 12],
    ['links.md', 'documentos', 3],
    ['links.md', 'skills', 3],
  ];
  await expect(view.locator('g.folder-arrow')).toHaveCount(expected.length);
  for (const [source, target, count] of expected)
    await expect(arrow(view, at(source), at(target))).toHaveAttribute('data-count', String(count));
  await expect(view.locator('.react-flow__node-file')).toHaveCount(18);
  await expect(view.locator('.react-flow__node-file.folder-loose')).toHaveCount(4);

  await expect(view.locator('.folder-lane')).toHaveCount(0);
  for (const title of ['Instruções desta pasta', 'Citados diretamente', 'Outros que citam'])
    await expect(view.getByText(title, { exact: true })).toHaveCount(0);
  const left = async (relative: string) => (await card(view, at(relative)).boundingBox())!.x;
  const first = await left('AGENTS.md');
  expect(await left('agent-architecture.json')).toBeCloseTo(first, 0);
  expect(await left('links.md')).toBeCloseTo(first, 0);
  for (const cited of ['hub.md', 'fluxos', 'documentos', 'atalho.md'])
    expect(await left(cited)).toBeGreaterThan(first + 100);
  for (const twoSteps of ['hub', 'memory'])
    expect(await left(twoSteps)).toBeGreaterThan((await left('hub.md')) + 100);

  const geometry = await routeProblems(view);
  expect(geometry.problems).toEqual([]);
  expect(geometry.arrows).toBe(14);
  expect(geometry.cards).toBe(18 + 1);
  console.log(
    `aurora: crossings between columns ${await view.locator('.folder-map').getAttribute('data-crossings')}`,
  );

  const hub = arrow(view, at('hub.md'), at('hub'));
  await expect(hub.locator('title')).toHaveText(
    '12 referências escritas de hub.md para arquivos de hub',
  );
  await expect(
    arrow(view, at('agent-architecture.json'), at('fluxos')).locator('title'),
  ).toHaveText('4 referências escritas de agent-architecture.json para arquivos de fluxos');
  await expect(arrow(view, at('AGENTS.md'), at('hostil.md')).locator('title')).toHaveText(
    '1 referência escrita de AGENTS.md para hostil.md',
  );
  await expect(view.locator('.folder-arrow-count')).toHaveCount(5);
  expect((await view.locator('.folder-arrow-count').allTextContents()).sort()).toEqual([
    '12',
    '2',
    '3',
    '3',
    '4',
  ]);
  await view
    .getByRole('button', { name: '12 referências escritas de hub.md para arquivos de hub' })
    .click();
  const list = view.getByRole('region', { name: 'Referências da seta' });
  await expect(list.locator('> div > button')).toHaveCount(12);
  await expect(list.locator(':scope > p')).toHaveCount(0);
  await expect(list.locator('> div > button strong').first()).toHaveText('linha 2');
  await expect(list.locator('> div > button').first()).toContainText(
    '[Destino 0](hub/destino-00.md)',
  );
  await list.locator('> div > button').nth(3).click();
  await expect(page.locator('.inspector')).toBeVisible();
  await expect(page.locator('.inspector')).toContainText('[Destino 3](hub/destino-03.md)');
  await runMoreAction(page, 'Recolher inspetor');
  await page.getByRole('button', { name: 'Voltar seleção' }).click();
  await expect(page.locator('.breadcrumbs [aria-current="location"]')).toHaveText('aurora');

  await expect(view.locator('.folder-strip')).toHaveCount(0);
  for (const name of ['invalido', 'limites', 'politicas', 'atalho-pasta']) {
    await expect(card(view, at(name))).toHaveClass(/folder-loose/);
    await expect(view.locator(`g.folder-arrow[data-source="${at(name)}"]`)).toHaveCount(0);
    await expect(view.locator(`g.folder-arrow[data-target="${at(name)}"]`)).toHaveCount(0);
  }
  expect(
    await view
      .locator('.folder-map .map-area')
      .evaluate((area) => area.nextElementSibling === null),
  ).toBe(true);

  const box = view.locator('.react-flow__node-outside');
  await expect(box.locator('.outside-group')).toHaveCount(3);
  await expect(box.locator('.outside-group[data-kind="other-project"]')).toHaveText(
    'Outro projeto aberto: compartilhado · 1compartilhado/contrato.mdde AGENTS.md',
  );
  await expect(box.locator('.outside-group[data-kind="unread"]')).toHaveText(
    'Em pasta não lida · 1aurora/node_modules/ignorado.mdde AGENTS.md',
  );
  await expect(box.locator('.outside-group[data-kind="missing"]')).toHaveText(
    'Ausente · 1aurora/ausente.mdde AGENTS.md',
  );
  await expect(view.locator('g.folder-arrow[data-target="outside"]')).toHaveCount(0);

  const facts = (relative: string) => card(view, at(relative)).locator('.item-facts');
  await expect(facts('fluxos')).toHaveText('2 arquivos · 2 dentro');
  await expect(facts('convencao')).toHaveText('2 arquivos · instruções próprias');
  await expect(card(view, at('convencao')).locator('.item-tile')).toHaveAttribute(
    'title',
    `Abrir pasta convencao\n${at('convencao')}`,
  );
  await expect(facts('equipes')).toHaveText('2 arquivos · 1 dentro');
  await expect(facts('hub')).toHaveText('12 arquivos');
  await expect(facts('AGENTS.md')).toHaveText('Instruções');
  await expect(card(view, at('fluxos')).locator('.tile-foot > span:last-child')).toHaveText(
    '↙ 2 ↗ 1',
  );
  await expect(card(view, at('AGENTS.md')).locator('.tile-foot > span:last-child')).toHaveText(
    '↙ 0 ↗ 11 · 1 ausente',
    { useInnerText: true },
  );
  expect(await internalOnCards(view)).toBe(6);

  for (const [theme, next] of [
    ['dark', 'claro'],
    ['light', 'escuro'],
  ]) {
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    for (const selector of [
      '.item-tile .tile-name strong',
      '.item-tile .item-facts',
      '.outside-group .outside-kind',
    ])
      expect(
        await readable(view.locator(selector).first()),
        `${selector} (${theme})`,
      ).toBeGreaterThanOrEqual(4.5);
    await page.screenshot({ path: test.info().outputPath(`aurora-${theme}.png`) });
    await runMoreAction(page, `Ativar tema ${next}`);
  }

  await card(view, at('fluxos')).click();
  await expect(page.locator('.breadcrumbs [aria-current="location"]')).toHaveText('fluxos');
  await expect(page.getByRole('button', { name: 'Mapa de aurora', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  expect((await folderSummary(page)).title).toBe(inFolder('fluxos'));
  await expect(arrow(view, at('fluxos/inicio.md'), at('fluxos/revisao.md'))).toHaveAttribute(
    'data-count',
    '2',
  );
  await expect(view.locator('.outside-group[data-kind="project"]')).toContainText(
    'aurora/memory/decisoes.md',
  );
  await card(view, at('fluxos/inicio.md')).click();
  await expect(view.locator('.file-tile.focused strong')).toHaveAttribute(
    'title',
    at('fluxos/inicio.md'),
  );
  await expect(page.locator('.inspector')).toHaveCount(0);
  await page.getByRole('button', { name: 'Voltar seleção' }).click();
  await expect(view.locator('.folder-map')).toBeVisible();
  await card(view, at('fluxos/revisao.md')).dblclick();
  await expect(page.locator('.inspector h2')).toHaveText('revisao.md');
  expect(errors).toEqual([]);
});

test('skips, cycles, loops, self-references, the folder itself, long names and folders without references', async ({
  page,
}) => {
  const base = mkdtempSync(join(tmpdir(), 'aae-folder-cases-'));
  const root = join(base, 'casa');
  const long = 'Relatório de avaliação contínua com um nome muito, muito comprido e acentuação.md';
  const control = 'controle\u0001nome.md';
  writeTree(root, {
    'AGENTS.md':
      '# Casa\n[A](a.md)\n[Y](y.md)\n[Z](z.md)\n[L](<' +
      long +
      '>)\n[Pasta](.)\n[Si](si.md)\n[Sub](sub/s.md)\n',
    'a.md': '# A\n[B](b.md)\n',
    'b.md': '# B\n[A](a.md)\n',
    'y.md': '# Y\n[W](w.md)\n',
    'w.md': '# W\n[Z](z.md)\n',
    'z.md': '# Z\n',
    [long]: '# Longo\n',
    'si.md': '# Si\n[Eu](si.md)\n',
    'interna/x.md': '# X\n[Y](y2.md)\n',
    'interna/y2.md': '# Y2\n',
    'sub/s.md': '# S\n[Aqui](.)\n[Mãe](../AGENTS.md)\n[T](t.md)\n',
    'sub/t.md': '# T\n',
    'solta/p.md': '# P\n',
    'solta/q.md': '# Q\n',
    'sem-instrucoes/p.md': '# P\n[Q](q.md)\n',
    'sem-instrucoes/q.md': '# Q\n',
    'ciclo/a.md': '# A\n[B](b.md)\n',
    'ciclo/b.md': '# B\n[A](a.md)\n[C](c.md)\n',
    'ciclo/c.md': '# C\n',
  });
  writeFileSync(join(root, control), '# Controle\n[Casa](AGENTS.md)\n');
  const view = await mapOf(page, [root]);
  const at = (relative: string) => join(root, relative);

  expect((await routeProblems(view)).problems).toEqual([]);
  await expect(arrow(view, at('AGENTS.md'), at('z.md'))).toHaveAttribute('data-shape', 'skip');

  const ab = arrow(view, at('a.md'), at('b.md')),
    ba = arrow(view, at('b.md'), at('a.md'));
  await expect(ab).toHaveAttribute('data-shape', 'same');
  await expect(ba).toHaveAttribute('data-shape', 'same');
  expect((await card(view, at('a.md')).boundingBox())!.x).toBeCloseTo(
    (await card(view, at('b.md')).boundingBox())!.x,
    0,
  );
  const [one, two] = [
    (await ab.locator('path.react-flow__edge-path').boundingBox())!,
    (await ba.locator('path.react-flow__edge-path').boundingBox())!,
  ];
  expect(Math.abs(one.x + one.width - (two.x + two.width))).toBeGreaterThan(4);

  await expect(view.locator(`g.folder-arrow[data-source="${at('si.md')}"]`)).toHaveCount(0);
  await expect(card(view, at('si.md')).locator('.item-facts')).toHaveText('1 para si mesmo');
  await expect(card(view, at('interna'))).toHaveClass(/folder-loose/);
  await expect(card(view, at('interna')).locator('.item-facts')).toHaveText(
    '2 arquivos · 1 dentro',
  );
  const own = await (
    await page.request.get('/api/workspace', { headers: await sessionHeaders(page) })
  ).json();
  const itemOf = (path: string) => path.slice(root.length + 1).split('/')[0];
  const insideAnItem = own.edges.filter(
    (edge: { source: string; target: string; kind: string }) =>
      edge.kind !== 'scope' &&
      edge.source.startsWith(root + '/') &&
      edge.target.startsWith(root + '/') &&
      itemOf(edge.source) === itemOf(edge.target),
  );
  expect(insideAnItem.some((edge: { source: string }) => edge.source === at('si.md'))).toBe(true);
  expect((await folderSummary(page)).inside).toBe(String(insideAnItem.length));

  await expect(view.locator('.outside-group[data-kind="self"]')).toHaveText(
    'Esta pasta (.) · 1de AGENTS.md',
  );

  for (const name of [long, control]) {
    const strong = card(view, at(name)).locator('.tile-name strong');
    await expect(strong).toHaveAttribute('title', at(name));
    expect(await strong.evaluate((element) => element.scrollWidth >= element.clientWidth)).toBe(
      true,
    );
    expect((await card(view, at(name)).boundingBox())!.height).toBeLessThan(62);
  }
  expect(
    await card(view, at(long))
      .locator('.tile-name strong')
      .evaluate((element) => [
        element.scrollWidth > element.clientWidth,
        getComputedStyle(element).textOverflow,
      ]),
  ).toEqual([true, 'ellipsis']);

  await card(view, at('sub')).click();
  await expect(view.locator('.outside-group[data-kind="self"]')).toContainText('Esta pasta (.)');
  await expect(view.locator('.outside-group[data-kind="project"]')).toHaveText(
    'Em outro lugar deste projeto · 1AGENTS.mdde s.md',
  );

  await page.getByRole('button', { name: 'Voltar seleção' }).click();
  await fromTree(page, at('solta'));
  await expect(view.locator('.folder-lane')).toHaveText('Sem links entre os itens.');
  await expect(view.locator('.folder-map-empty')).toHaveCount(0);
  await expect(view.locator('.map-notes')).toHaveCount(0);
  expect(await folderSummary(page)).toMatchObject({ items: '2', written: '0', arrive: '0' });
  await expect(view.locator('.react-flow__node-file')).toHaveCount(2);
  await expect(view.locator('.folder-strip')).toHaveCount(0);
  const plain = card(view, at('solta/p.md'));
  const foot = plain.locator('.tile-foot');
  await expect(foot).toHaveText('↙ 0 ↗ 0');
  await expect(foot).toBeVisible();
  const titleBox = (await plain.locator('.tile-name strong').boundingBox())!;
  const countsBox = (await foot.boundingBox())!;
  expect(titleBox.y + titleBox.height).toBeLessThanOrEqual(countsBox.y);
  expect(countsBox.height).toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Voltar seleção' }).click();
  await fromTree(page, at('sem-instrucoes'));
  await expect(page.locator('.breadcrumbs [aria-current="location"]')).toHaveText('sem-instrucoes');
  await expect(view.locator('g.folder-arrow')).not.toHaveCount(0);
  await expect(view.locator('.folder-lane')).toHaveCount(0);
  await page.getByRole('button', { name: 'Voltar seleção' }).click();
  await fromTree(page, at('ciclo'));
  await expect(page.locator('.breadcrumbs [aria-current="location"]')).toHaveText('ciclo');
  await expect(view.locator('.folder-lane')).toHaveCount(0);
  for (const name of ['a.md', 'b.md'])
    await expect(
      card(view, at(`ciclo/${name}`)).locator('.tile-foot > span:last-child'),
    ).toHaveText(/^↙ 1/);
});

test('sixty folders that all reference each other, the limit of cards and a long list of references', async ({
  page,
}) => {
  const root = join(mkdtempSync(join(tmpdir(), 'aae-folder-dense-')), 'denso');
  const folders = Array.from({ length: 60 }, (_, i) => `d${String(i).padStart(2, '0')}`);
  const files: Record<string, string> = {
    'AGENTS.md': '# Denso\n[D0](d00/x.md)\n[D1](d01/x.md)\n[D2](d02/x.md)\n',
    'lista/muitas.md':
      '# Muitas\n' + Array.from({ length: 60 }, (_, i) => `[Linha ${i}](alvo.md)\n`).join(''),
    'lista/alvo.md': '# Alvo\n',
  };
  for (const folder of folders)
    files[`${folder}/x.md`] =
      `# ${folder}\n` +
      folders
        .filter((other) => other !== folder)
        .map((other) => `[${other}](../${other}/x.md)\n`)
        .join('');
  writeTree(root, files);
  const view = await mapOf(page, [root]);
  const model = await (
    await page.request.get('/api/workspace', { headers: await sessionHeaders(page) })
  ).json();
  const written = model.edges.filter(
    (edge: { source: string; kind: string }) =>
      edge.source.startsWith(root + '/') && edge.kind !== 'scope',
  ).length;
  expect(written).toBe(3 + 60 + 60 * 59);

  await expect(view.locator('.react-flow__node-file')).toHaveCount(24);
  await expect(view.locator('.map-notes')).toHaveText('38 itens além do limite de 24 cartões');
  await view.locator('.canvas-legend summary').click();
  await expect(view.locator('.canvas-legend > div > small')).toContainText([
    'Algumas setas só aparecem com o ponteiro ou o foco num cartão',
  ]);
  await page.keyboard.press('Escape');
  expect((await folderSummary(page)).items).toBe('62');
  await expect(view.locator('.map-notes > span')).toHaveAttribute(
    'title',
    '38 itens além do limite de 24 cartões',
  );
  await view.getByRole('button', { name: 'Com vínculo · 61', exact: true }).click();
  await expect(view.locator('.map-notes')).toHaveText('37 itens além do limite de 24 cartões');
  await expect(view.locator('.react-flow__node-file')).toHaveCount(24);
  await view.getByRole('button', { name: 'Todos · 62 cartões', exact: true }).click();
  await expect(view.locator('.map-notes')).toHaveText('38 itens além do limite de 24 cartões');
  const hidden = Number(await view.locator('.folder-map').getAttribute('data-hidden'));
  expect(hidden).toBeGreaterThan(0);
  const drawn = (await view
    .locator('g.folder-arrow')
    .evaluateAll((groups) =>
      groups.map((group) => Number(group.getAttribute('data-count'))),
    )) as number[];
  expect(drawn.reduce((a, b) => a + b, 0) + 490 + hidden + 60).toBe(written);
  await expect(view.locator('.folder-strip')).toHaveCount(0);

  const geometry = await routeProblems(view);
  expect(geometry.problems).toEqual([]);
  const rects = await view
    .locator('.react-flow__node-file')
    .evaluateAll((elements) => elements.map((element) => element.getBoundingClientRect().toJSON()));
  for (let a = 0; a < rects.length; a++)
    for (let b = a + 1; b < rects.length; b++)
      expect(
        rects[a].right <= rects[b].left ||
          rects[b].right <= rects[a].left ||
          rects[a].bottom <= rects[b].top ||
          rects[b].bottom <= rects[a].top,
      ).toBe(true);
  console.log(
    `${geometry.cards} cards, ${geometry.arrows} arrows, crossings between columns ${await view.locator('.folder-map').getAttribute('data-crossings')}`,
  );
  await page.screenshot({ path: test.info().outputPath('dense.png') });

  await fromTree(page, join(root, 'lista'));
  await expect(page.locator('.breadcrumbs [aria-current="location"]')).toHaveText('lista');
  await view
    .getByRole('button', { name: '60 referências escritas de muitas.md para alvo.md' })
    .click();
  const list = view.getByRole('region', { name: 'Referências da seta' });
  await expect(list.locator('> div > button:not(.load-more)')).toHaveCount(50);
  await list.getByRole('button', { name: 'Mostrar mais 10 · faltam 10' }).click();
  await expect(list.locator('> div > button:not(.load-more)')).toHaveCount(60);
  await expect(list.locator('.load-more')).toHaveCount(0);
});

test('no conventions; a filter and a trace take the place of the folder map; the Estrutura sums folders; nested projects count once', async ({
  page,
}) => {
  const lab = laboratory();
  const root = join(lab, 'aurora');
  const at = (relative: string) => join(root, relative);
  const view = await mapOf(page, [root, at('equipes/pesquisa')]);
  expect(await folderSummary(page)).toMatchObject({
    items: '18',
    written: '42',
    between: '33',
    leave: '3',
    inside: '6',
  });
  await expect(card(view, at('equipes')).locator('.item-facts')).toHaveText(
    '2 arquivos · 1 dentro',
  );

  const summed = async () =>
    (
      (await view
        .locator('g.folder-arrow')
        .evaluateAll((groups) =>
          groups.map((group) => Number(group.getAttribute('data-count'))),
        )) as number[]
    ).reduce((a, b) => a + b, 0) +
    (await outsideTotal(view)) +
    (await internalOnCards(view));
  await expect(page.getByRole('checkbox', { name: 'Convenções' })).toHaveCount(0);
  await expect(page.locator('.convention-toggle')).toHaveCount(0);
  await expect.poll(summed).toBe(42);
  await expect(view.locator('[style*="dasharray"]')).toHaveCount(0);
  await expect(view.locator('.canvas-legend')).not.toContainText('Convenção');
  expect((await routeProblems(view)).problems).toEqual([]);

  await page.getByRole('button', { name: 'Caminho', exact: true }).click();
  await page.getByLabel('Arquivo de origem A').fill(at('AGENTS.md'));
  await page.getByLabel('Arquivo de destino B').fill(at('memory/decisoes.md'));
  await page.getByRole('button', { name: 'Traçar', exact: true }).click();
  await expect(page.locator('.trace-summary')).toHaveText(/^\d+ passos?$/);
  await expect(page.locator('.trace-summary > svg')).toHaveCount(0);
  await page.getByLabel('Arquivo de destino B').fill(at('equipes/pesquisa/nota.md'));
  await page.getByRole('button', { name: 'Traçar', exact: true }).click();
  await expect(page.locator('.trace-summary')).toHaveText(/^\d+ passos?$/);
  await expect(page.locator('.trace-pane .root-title')).toHaveText(['aurora', 'pesquisa']);
  expect(
    await page
      .locator('.trace-pane .root-title strong')
      .evaluateAll((names) => names.map((name) => name.getAttribute('title'))),
  ).toEqual([root, at('equipes/pesquisa')]);
  expect((await page.locator('.trace-pane .root-tile').allTextContents()).join(' ')).not.toContain(
    root,
  );
  await page.getByRole('button', { name: 'Limpar caminho', exact: true }).click();
  await expect(view.locator('.folder-map')).toBeVisible();
  await page.getByRole('button', { name: 'Caminho', exact: true }).click();

  await page.getByRole('button', { name: /^Filtros do mapa(?: · \d+)?$/ }).click();
  await page.getByLabel('Nome do filtro', { exact: true }).fill('Entrada');
  await page.getByLabel('Buscar arquivo para filtro').fill('AGENTS.md');
  await page.locator(`.filter-candidates button[title="${at('AGENTS.md')}"]`).click();
  await page.getByRole('button', { name: 'Salvar e destacar', exact: true }).click();
  await expect(page.locator('.map-workspace > .filter-pane')).toBeVisible();
  await expect(view).toHaveCount(0);
  await page.getByRole('button', { name: 'Fechar destaque Entrada' }).click();
  await expect(view.locator('.folder-map')).toBeVisible();

  await page.getByRole('button', { name: 'Estrutura de aurora', exact: true }).click();
  const structure = view.getByRole('region', { name: 'Estrutura de aurora' });
  const counts = async (name: string) =>
    (
      await structure
        .locator('.structure-row.is-folder', {
          has: page.locator('.structure-open', { hasText: new RegExp(`^${name}$`) }),
        })
        .locator('.structure-count > span[aria-hidden="true"]')
        .allTextContents()
    ).join(' ');
  const expected: Record<string, string> = {
    ciclos: '0 1',
    convencao: '0 1',
    documentos: '0 2',
    equipes: '0 1',
    fluxos: '1 2',
    hub: '0 1',
    invalido: '0 0',
    limites: '0 0',
    memory: '0 1',
    politicas: '0 0',
    skills: '0 2',
  };
  for (const [name, value] of Object.entries(expected))
    expect(await counts(name), name).toBe(value.replace(/[1-9]+/g, '$& de fora'));
  await expect(
    structure
      .locator('.structure-row.is-folder', {
        has: page.locator('.structure-open', { hasText: /^fluxos$/ }),
      })
      .locator('.structure-count .visually-hidden'),
  ).toHaveText(['aponta para 1 arquivo fora da pasta', 'citado por 2 arquivos fora da pasta']);
});

test('both windows and themes, inspector open and closed: the cards fit under the corners, or Enquadrar shows them all', async ({
  page,
}) => {
  const lab = laboratory();
  const root = join(lab, 'aurora');
  const view = await mapOf(page, [root]);
  for (const size of [
    { width: 1536, height: 960 },
    { width: 749, height: 396 },
  ])
    for (const inspector of [false, true])
      for (const theme of ['dark', 'light']) {
        await page.setViewportSize(size);
        await menuButton(page, 'Mais').click();
        const menu = page.getByRole('menu', { name: 'Mais' });
        const item = menu.getByRole('menuitem', {
          name: inspector ? 'Mostrar inspetor' : 'Recolher inspetor',
          exact: true,
        });
        if (await item.count()) await item.click();
        else await page.keyboard.press('Escape');
        await expect(menu).toHaveCount(0);
        if ((await page.locator('html').getAttribute('data-theme')) !== theme)
          await runMoreAction(page, theme === 'light' ? 'Ativar tema claro' : 'Ativar tema escuro');
        await expect(view.locator('.folder-map')).toBeVisible();
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
          size.width,
        );
        const area = (await view.locator('.folder-map-area').boundingBox())!;
        const rects = () =>
          view
            .locator('.react-flow__node-file, .react-flow__node-outside')
            .evaluateAll((elements) =>
              elements.map((element) => element.getBoundingClientRect().toJSON()),
            );
        await expect
          .poll(async () => (await rects()).every((rect) => rect.top >= area.y + 32 - 1))
          .toBe(true);
        await expect(page.getByText('Parte do mapa fora da vista')).toHaveCount(0);
        const outside = (await rects()).some(
          (rect) =>
            rect.left < area.x - 2 ||
            rect.right > area.x + area.width + 2 ||
            rect.bottom > area.y + area.height + 2,
        );
        await page.screenshot({
          path: test
            .info()
            .outputPath(
              `aurora-${size.width}x${size.height}-${theme}-${inspector ? 'inspector' : 'closed'}.png`,
            ),
        });
        if (outside) {
          await view.getByRole('button', { name: 'Enquadrar mapa', exact: true }).click();
          await expect
            .poll(async () =>
              (
                await view
                  .locator('.react-flow__node-file, .react-flow__node-outside')
                  .evaluateAll((elements) =>
                    elements.map((element) => element.getBoundingClientRect().toJSON()),
                  )
              ).every(
                (rect) =>
                  rect.left >= area.x - 2 &&
                  rect.top >= area.y - 2 &&
                  rect.right <= area.x + area.width + 2 &&
                  rect.bottom <= area.y + area.height + 2,
              ),
            )
            .toBe(true);
          await page.getByRole('button', { name: 'Estrutura de aurora', exact: true }).click();
          await page.getByRole('button', { name: 'Mapa de aurora', exact: true }).click();
        }
      }
});

test('an empty folder, a folder whose files are not read, and a partial reading', async ({
  page,
}) => {
  const root = join(mkdtempSync(join(tmpdir(), 'aae-folder-empty-')), 'vazios');
  writeTree(root, {
    'AGENTS.md': '# Vazios\n[Img](imagens/a.png)\n',
    'imagens/a.png': 'png',
    'imagens/b.py': 'print(1)\n',
  });
  mkdirSync(join(root, 'nada'));
  const view = await mapOf(page, [root]);
  await expect(card(view, join(root, 'nada'))).toHaveClass(/folder-loose/);
  await fromTree(page, join(root, 'nada'));
  await expect(view.locator('.folder-map-empty')).toHaveText(
    'Esta pasta não tem itens nesta leitura.',
  );
  await page.getByRole('button', { name: 'Voltar seleção' }).click();
  await card(view, join(root, 'imagens')).click();
  await expect(view.locator('.folder-lane')).toHaveText('Sem links entre os itens.');
  await expect(view.locator('.react-flow__node-file .item-facts')).toHaveText([
    'outro tipo',
    'outro tipo',
  ]);
  await expect(view.locator('.folder-strip')).toHaveCount(0);
  await expect(view.locator('.inbound-group[data-kind="project"]')).toHaveText(
    'Em outro lugar deste projeto · 1AGENTS.mdpara a.png',
  );
  await expect(view.locator('.map-notes')).toHaveCount(0);
  expect(await folderSummary(page)).toMatchObject({ items: '2', written: '0', arrive: '1' });

  const fixture = '/tmp/aae-folder-partial-fixture';
  const node = (relative: string, kind: string, extra: Record<string, unknown> = {}) => ({
    id: `${fixture}${relative ? `/${relative}` : ''}`,
    path: `${fixture}${relative ? `/${relative}` : ''}`,
    name: relative.split('/').at(-1) || 'parcial',
    relative: relative || '.',
    kind,
    status: 'resolved',
    root: fixture,
    roots: [fixture],
    ...extra,
  });
  const edge = (id: string, source: string, target: string) => ({
    id,
    source: `${fixture}/${source}`,
    target: `${fixture}/${target}`,
    kind: 'markdown',
    line: 2,
    evidence: `[x](${target})`,
    raw: target,
    origin: `${fixture}/${source}`,
    confidence: 'deterministic',
    resolvedBy: 'file',
  });
  const model = {
    savedCases: [{ path: fixture, name: 'parcial', available: true }],
    roots: [
      { path: fixture, name: 'parcial', parent: null, level: 0, entries: [`${fixture}/AGENTS.md`] },
    ],
    nodes: [
      node('', 'directory', { listing: 'complete' }),
      node('AGENTS.md', 'entry', { analysis: 'parsed', lines: 3 }),
      node('lida', 'directory', { listing: 'partial', omitted: 4 }),
      node('lida/a.md', 'file', { analysis: 'parsed', lines: 1 }),
      node('cortada', 'directory', { listing: 'unread', omitted: 2 }),
      { ...node('cortada/b.md', 'unresolved'), status: 'unscanned' },
    ],
    edges: [edge('e1', 'AGENTS.md', 'lida/a.md'), edge('e2', 'AGENTS.md', 'cortada/b.md')],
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
      edges: 2,
      entries: 1,
      inventory: {
        complete: false,
        lookupComplete: true,
        omitted: 6,
        omittedFiles: 6,
        byTopLevel: [],
      },
    },
    policy: { excluded: [], maxNodes: 4, maxFileBytes: 1048576, maxTextBytes: 33554432, ai: false },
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
  await enterProject(page, 'parcial');
  await page
    .getByRole('button', { name: 'Mapa de aae-folder-partial-fixture', exact: true })
    .click();
  const partial = pane(page, fixture);
  await expect(partialStatus(page)).toHaveText('Leitura parcial');
  await expect(partial.locator('.map-notes')).toHaveCount(0);
  await expect(card(partial, `${fixture}/lida`).locator('.item-facts')).toHaveText(
    'lida em parte · 4 itens fora · 1 arquivo',
  );
  await expect(partial.locator('.outside-group[data-kind="unread"]')).toContainText('cortada/b.md');
  await expect(card(partial, `${fixture}/cortada`)).toHaveClass(/folder-loose/);
  await expect(partial.locator('.folder-strip')).toHaveCount(0);
});

test('a file whose text failed to be read says ↗ – on its card, as the Structure does, not ↗ 0', async ({
  page,
}) => {
  const root = join(mkdtempSync(join(tmpdir(), 'aae-folder-failed-')), 'falhas');
  writeTree(root, { 'AGENTS.md': '# Falhas\n[B](b.md)\n' });
  writeFileSync(join(root, 'b.md'), Buffer.from([0x23, 0x20, 0xff, 0xfe, 0x0a]));
  const view = await mapOf(page, [root]);
  const failed = card(view, join(root, 'b.md'));
  await expect(failed.locator('.item-facts')).toContainText('falha de leitura');
  const counts = failed.locator('.tile-foot > span[aria-label]');
  await expect(counts).toHaveText(/^↙ 1\s+↗ –$/);
  await expect(counts).toHaveAttribute('aria-label', /aponta para: falha de leitura$/);
  await expect(counts).toHaveAttribute(
    'title',
    'citado por 1 arquivo · aponta para: falha de leitura',
  );
  await expect(
    card(view, join(root, 'AGENTS.md')).locator('.tile-foot > span[aria-label]'),
  ).toHaveText(/^↙ 0\s+↗ 1$/);
});

test('the name of a card is at the same height with and without a class, under its top border of either width', async ({
  page,
}) => {
  const root = join(mkdtempSync(join(tmpdir(), 'aae-folder-names-')), 'nomes');
  writeTree(root, {
    'AGENTS.md': '# Nomes\n[Nota](nota.md)\n[Docs](docs/guia.md)\n',
    'nota.md': '# Nota\n',
    '.mcp.json': '{}\n',
    'docs/guia.md': '# Guia\n',
  });
  const view = await mapOf(page, [root]);
  const offset = (path: string) =>
    card(view, path)
      .locator('.file-tile')
      .evaluate((tile) => {
        const name = tile.querySelector('.tile-name strong')!.getBoundingClientRect();
        return name.top - tile.getBoundingClientRect().top;
      });
  const offsets = await Promise.all(
    ['AGENTS.md', '.mcp.json', 'nota.md', 'docs'].map((name) => offset(join(root, name))),
  );
  for (const each of offsets) expect(Math.abs(each - offsets[0])).toBeLessThanOrEqual(0.5);
});

test('the list of an arrow: Esc closes it and gives the focus back; each excerpt starts at its first character', async ({
  page,
}) => {
  const root = join(mkdtempSync(join(tmpdir(), 'aae-folder-excerpts-')), 'trechos');
  const rows = Array.from(
    { length: 40 },
    (_, i) => `| ${i} | [Fonte ${i}](b.md) | ${'texto longo da linha '.repeat(20)}|\n`,
  );
  writeTree(root, { 'a.md': `# A\n${rows.join('')}`, 'b.md': '# B\n' });
  const view = await mapOf(page, [root]);
  const name = '40 referências escritas de a.md para b.md';
  const number = view.getByRole('button', { name, exact: true });
  await number.click();
  const list = view.getByRole('region', { name: 'Referências da seta' });
  await expect(list.locator('> div > button')).toHaveCount(40);
  const geometry = await list.evaluate((section) => {
    const paths = [...section.querySelectorAll(':scope > p')].map(
      (p) => p.getBoundingClientRect().height,
    );
    const span = section.querySelector<HTMLElement>('.evidence-excerpt')!;
    const box = span.getBoundingClientRect();
    const button = span.parentElement!.getBoundingClientRect();
    const text = span.firstChild!;
    const at = text.textContent!.indexOf('[Fonte 0](b.md)');
    const range = document.createRange();
    range.setStart(text, at);
    range.setEnd(text, at + '[Fonte 0](b.md)'.length);
    const link = range.getBoundingClientRect();
    return {
      paths,
      start: span.textContent!.slice(0, 5),
      title: span.title === span.textContent,
      left: box.left - button.left,
      wide: span.scrollWidth - span.clientWidth,
      lines: Math.round(box.height / parseFloat(getComputedStyle(span).lineHeight)),
      linkInside:
        link.left >= box.left - 0.5 &&
        link.right <= box.right + 0.5 &&
        link.bottom <= box.bottom + 0.5,
    };
  });
  for (const height of geometry.paths) expect(height).toBeGreaterThan(12);
  expect(geometry.start).toBe('| 0 |');
  expect(geometry.left).toBeLessThan(8);
  expect(geometry.wide).toBeLessThanOrEqual(0);
  expect(geometry.lines).toBeLessThanOrEqual(3);
  expect(geometry.linkInside).toBe(true);
  expect(geometry.title).toBe(true);
  await page.keyboard.press('Escape');
  await expect(list).toHaveCount(0);
  await expect(number).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(list).toBeVisible();
  await list.getByRole('button', { name: 'Fechar as referências da seta' }).click();
  await expect(list).toHaveCount(0);
  await expect(number).toBeFocused();
});

test.describe('in English', () => {
  test.use({ storageState: newProfile });
  test('the folder map speaks of references, never of loading, calling or depending', async ({
    page,
  }) => {
    const lab = laboratory();
    const root = join(lab, 'aurora');
    await openOnly(page, [root]);
    await page.goto('/');
    await enterProject(page, 'aurora');
    await page.getByRole('button', { name: 'Map of aurora', exact: true }).click();
    const view = pane(page, root);
    expect(await folderSummary(page)).toMatchObject({
      title: 'In the root folder of aurora',
      items: '18',
      written: '42',
      between: '33',
      leave: '3',
      inside: '6',
    });
    await expect(view.getByRole('button', { name: 'All · 19 cards', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(view.getByRole('button', { name: 'Linked · 15', exact: true })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    await expect(view.locator('.folder-lane')).toHaveCount(0);
    await expect(view.locator('.folder-strip')).toHaveCount(0);
    await expect(arrow(view, join(root, 'hub.md'), join(root, 'hub')).locator('title')).toHaveText(
      '12 written references from hub.md to files of hub',
    );
    const text = (await view.locator('.folder-map').textContent()) ?? '';
    const titles = (await view.locator('g.folder-arrow title').allTextContents()).join(' ');
    for (const word of [/depend/i, /\bload/i, /\bcall/i]) {
      expect(text).not.toMatch(word);
      expect(titles).not.toMatch(word);
    }
    await card(view, join(root, 'ciclos')).click();
    expect((await folderSummary(page)).title).toBe('In the folder ciclos');
    await expect(view.locator('.folder-lane')).toHaveCount(0);
    await view.locator('.canvas-legend summary').click();
    await expect(view.locator('.canvas-legend > div > small')).toContainText([
      'Arrow without a number: 1 reference',
    ]);
  });
});
