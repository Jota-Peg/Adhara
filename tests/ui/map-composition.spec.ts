import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { enterProject, openOnly, partialStatus, writeTree } from './helpers';
import { runMoreAction } from './more-menu';

const SIZES = [
  { width: 1536, height: 960 },
  { width: 749, height: 396 },
] as const;
const THEMES = ['dark', 'light'] as const;

function project(name = 'exemplo') {
  const root = join(mkdtempSync(join(tmpdir(), 'aae-map-composition-')), name);
  const notes = Array.from({ length: 8 }, (_, index) => `docs/nota-${index + 1}.md`);
  writeTree(root, {
    'AGENTS.md': `# ${name}\n${notes.map((note) => `[${note}](${note})`).join('\n')}\n[Guia](guia.md)\n[Ausente](ausente.md)\n[Memória](memory/MEMORY.md)\n`,
    'guia.md': '# Guia\n[Volta](AGENTS.md)\n[Nota](docs/nota-1.md)\n',
    'memory/MEMORY.md': '# Memória\n',
    ...Object.fromEntries(notes.map((note) => [note, `# ${note}\n`])),
  });
  return root;
}

const tile = (scope: Page | Locator, path: string) =>
  scope.locator('.react-flow__node-file', { has: scope.locator(`strong[title="${path}"]`) });
const corners = (scope: Page | Locator) => scope.locator('.map-corners');
const BAND = 32;
const location = (page: Page) => page.locator('.breadcrumbs [aria-current="location"]');

async function open(
  page: Page,
  roots: string[],
  size: { width: number; height: number },
  theme: 'dark' | 'light' = 'dark',
  inspector = false,
) {
  await page.setViewportSize(size);
  await page.addInitScript(
    ({ theme, inspector }) => {
      localStorage.setItem('aae-theme', theme);
      if (!localStorage.getItem('aae-layout'))
        localStorage.setItem('aae-layout', JSON.stringify({ inspector, bottom: false }));
    },
    { theme, inspector },
  );
  await openOnly(page, roots);
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
}

async function explorer(page: Page, shown: boolean) {
  const button = page.getByRole('button', { name: 'Explorador', exact: true });
  await expect(async () => {
    if ((await button.getAttribute('aria-pressed')) !== String(shown)) await button.click();
    await expect(button).toHaveAttribute('aria-pressed', String(shown), { timeout: 1000 });
  }).toPass();
  if (shown)
    await expect.poll(async () => (await page.locator('.explorer').boundingBox())?.x).toBe(0);
  else await expect(page.locator('.explorer')).toBeHidden();
}

async function fileMap(page: Page, file: string) {
  const before = await page.locator('.explorer').isVisible();
  await explorer(page, true);
  await page.locator(`.tree-item[title="${file}"]`).click();
  await expect(location(page)).toHaveText(file.split('/').at(-1)!);
  await expect(page.locator('.file-tile.focused strong')).toHaveAttribute('title', file);
  await explorer(page, before && page.viewportSize()!.width > 1023);
}

async function folderMap(page: Page, root: string) {
  const name = root.split('/').at(-1)!;
  const before = await page.locator('.explorer').isVisible();
  await explorer(page, true);
  await page.getByRole('button', { name: `Ir para o projeto ${name}`, exact: true }).click();
  await explorer(page, before && page.viewportSize()!.width > 1023);
  await page.getByRole('button', { name: `Mapa de ${name}`, exact: true }).click();
  await expect(page.locator('.folder-map')).toBeVisible();
}

const overMaps = (page: Page) =>
  page.evaluate(() => {
    const seen = (element: Element) => {
      let rect = element.getBoundingClientRect();
      for (let parent = element.parentElement; parent; parent = parent.parentElement) {
        const style = getComputedStyle(parent);
        if (style.overflowX === 'visible' && style.overflowY === 'visible') continue;
        const clip = parent.getBoundingClientRect();
        const left = style.overflowX === 'visible' ? rect.left : Math.max(rect.left, clip.left),
          right = style.overflowX === 'visible' ? rect.right : Math.min(rect.right, clip.right),
          top = style.overflowY === 'visible' ? rect.top : Math.max(rect.top, clip.top),
          bottom = style.overflowY === 'visible' ? rect.bottom : Math.min(rect.bottom, clip.bottom);
        rect = DOMRect.fromRect({
          x: left,
          y: top,
          width: Math.max(0, right - left),
          height: Math.max(0, bottom - top),
        });
      }
      return rect;
    };
    const painted = (element: Element) => {
      const rect = seen(element);
      const style = getComputedStyle(element);
      return (
        rect.width > 1 &&
        rect.height > 1 &&
        style.visibility !== 'hidden' &&
        style.display !== 'none' &&
        Number(style.opacity) > 0 &&
        !element.closest('details:not([open]) > :not(summary)') &&
        !element.closest('[hidden]')
      );
    };
    const meaningful = (element: Element) =>
      element.matches('button, summary, a[href], input, select, textarea, [role=button]') ||
      [...element.childNodes].some(
        (node) => node.nodeType === Node.TEXT_NODE && node.textContent!.trim(),
      );
    const overlap = (a: DOMRect, b: DOMRect) =>
      Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) *
      Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
    const found: string[] = [];
    const elements = [...document.querySelectorAll('body *')];
    for (const map of document.querySelectorAll('.react-flow')) {
      if (!painted(map)) continue;
      const area = map.getBoundingClientRect();
      const cards = [...map.querySelectorAll('.react-flow__node')]
        .map((card) => card.getBoundingClientRect())
        .filter(
          (rect) =>
            rect.left >= area.left - 1 &&
            rect.right <= area.right + 1 &&
            rect.top >= area.top - 1 &&
            rect.bottom <= area.bottom + 1,
        );
      for (const element of elements) {
        if (
          element.closest(
            '.react-flow__node, .react-flow__edges, .react-flow__edge, .react-flow__edgelabel-renderer, .react-flow__attribution',
          ) ||
          !meaningful(element) ||
          !painted(element)
        )
          continue;
        const rect = seen(element);
        const onMap = overlap(rect, area),
          onCards = cards.reduce((sum, card) => sum + overlap(rect, card), 0);
        if (onCards > 0 || (onMap > 0 && !element.closest('.map-corners')))
          found.push(
            `${(element.getAttribute('aria-label') || element.textContent || element.tagName).trim().slice(0, 50)}: ${Math.round(onMap)} px² over the map, ${Math.round(onCards)} over cards`,
          );
      }
    }
    return found;
  });

const cornerProblems = (page: Page) =>
  page.evaluate((band) => {
    const problems: string[] = [];
    for (const corner of document.querySelectorAll<HTMLElement>('.map-corners')) {
      const area = corner.closest('.map-area')!.getBoundingClientRect();
      const controls = corner.querySelector<HTMLElement>('.map-controls');
      const notes = corner.querySelector<HTMLElement>('.map-notes');
      const focus = corner.querySelector<HTMLElement>('.map-file-focus');
      if (focus) {
        const back = focus.querySelector('button')!.getBoundingClientRect();
        if (notes && notes.getBoundingClientRect().right > back.left)
          problems.push('notes under the folder button');
        if (controls && back.right > controls.getBoundingClientRect().left)
          problems.push('folder button under the controls');
      }
      for (const part of [controls, notes, focus]) {
        if (!part) continue;
        const box = part.getBoundingClientRect();
        if (box.top < area.top || box.bottom > area.top + band)
          problems.push(`${part.className} out of the band`);
        if (box.left < area.left || box.right > area.right)
          problems.push(`${part.className} out of the map`);
      }
      if (controls) {
        const box = controls.getBoundingClientRect();
        if (Math.abs(area.right - box.right - 8) > 1) problems.push('controls not at the right');
        for (const control of controls.querySelectorAll('button, summary'))
          if (!control.getAttribute('aria-label')) problems.push('a control without a name');
      }
      if (notes) {
        const box = notes.getBoundingClientRect();
        if (Math.abs(box.left - area.left - 8) > 1) problems.push('notes not at the left');
        if (controls && box.right > controls.getBoundingClientRect().left)
          problems.push('notes under the controls');
        for (const note of notes.querySelectorAll<HTMLElement>(':scope > span'))
          if (
            note.scrollWidth > note.clientWidth + 1 &&
            (getComputedStyle(note).textOverflow !== 'ellipsis' ||
              !(note.title || '').startsWith(note.textContent!))
          )
            problems.push(`cut: ${note.textContent}`);
      }
    }
    return problems;
  }, BAND);

const framedUnderTheBand = (page: Page) =>
  page.evaluate((band) => {
    const area = document.querySelector('.map-area')!.getBoundingClientRect();
    return [...document.querySelectorAll('.map-area .react-flow__node-file')]
      .map((card) => card.getBoundingClientRect())
      .every(
        (rect) =>
          rect.top >= area.top + band - 1 &&
          rect.bottom <= area.bottom + 1 &&
          rect.left >= area.left - 1 &&
          rect.right <= area.right + 1,
      );
  }, BAND);

const settled = (panel: Locator) =>
  expect.poll(() => panel.evaluate((element) => element.getAnimations().length)).toBe(0);

test('nothing with text or a button lies over a card or over the map out of its corners, and the corners hold in its top band', async ({
  page,
}) => {
  const root = project();
  for (const size of SIZES)
    for (const theme of THEMES) {
      await test.step(`${size.width}×${size.height} ${theme}`, async () => {
        await open(page, [root], size, theme);
        await fileMap(page, join(root, 'AGENTS.md'));
        await expect.poll(() => overMaps(page)).toEqual([]);
        await expect.poll(() => cornerProblems(page)).toEqual([]);
        await tile(page, join(root, 'AGENTS.md')).click();
        await expect(page.locator('.inspector h2')).toHaveText('AGENTS.md');
        await settled(page.locator('.inspector'));
        await expect.poll(() => overMaps(page)).toEqual([]);
        await expect.poll(() => cornerProblems(page)).toEqual([]);
        await page.getByRole('button', { name: 'Fechar inspetor' }).click();
        await expect(page.locator('.inspector')).toHaveCount(0);
        await folderMap(page, root);
        await expect.poll(() => overMaps(page)).toEqual([]);
        await expect.poll(() => cornerProblems(page)).toEqual([]);
        await page.getByRole('button', { name: 'Caminho', exact: true }).click();
        await page.getByLabel('Arquivo de origem A').fill(join(root, 'guia.md'));
        await page.getByLabel('Arquivo de destino B').fill(join(root, 'docs/nota-2.md'));
        await page.getByRole('button', { name: 'Traçar', exact: true }).click();
        await expect(page.locator('.trace-summary')).toHaveText(/^\d+ passos?$/);
        await expect(page.locator('.trace-pane .map-controls')).toBeVisible();
        await expect.poll(() => overMaps(page)).toEqual([]);
        await expect.poll(() => cornerProblems(page)).toEqual([]);
        await page.getByRole('button', { name: 'Limpar caminho', exact: true }).click();
        await page.getByRole('button', { name: 'Caminho', exact: true }).click();
        await page.screenshot({
          path: test.info().outputPath(`folder-map-${size.width}-${theme}.png`),
        });
      });
    }
});

test('the map has no line of its own: it takes the region of the Estrutura whole, its corners over its top band', async ({
  page,
}) => {
  const root = project();
  const name = root.split('/').at(-1)!;
  const region = async (mode: 'Estrutura' | 'Mapa') => {
    await page.getByRole('button', { name: `${mode} de ${name}`, exact: true }).click();
    const selector = mode === 'Estrutura' ? '.structure-view' : '.canvas-wrap';
    await expect(page.locator(selector)).toBeVisible();
    return (await page.locator(selector).boundingBox())!;
  };
  for (const size of SIZES)
    for (const theme of THEMES) {
      await test.step(`${size.width}×${size.height} ${theme}`, async () => {
        await open(page, [root], size, theme);
        await folderMap(page, root);
        for (const file of [null, join(root, 'guia.md')]) {
          if (file) await fileMap(page, file);
          const structure = await region('Estrutura');
          const map = await region('Mapa');
          for (const key of ['x', 'y', 'width', 'height'] as const)
            expect(Math.abs(map[key] - structure[key]), `region ${key}`).toBeLessThanOrEqual(0.5);
          const area = (await page.locator('.map-area').boundingBox())!;
          for (const key of ['x', 'y', 'width', 'height'] as const)
            expect(Math.abs(area[key] - map[key]), `area ${key}`).toBeLessThanOrEqual(0.5);
          await expect(page.locator('.map-head')).toHaveCount(0);
          await expect.poll(() => cornerProblems(page)).toEqual([]);
          await expect.poll(() => framedUnderTheBand(page)).toBe(true);
        }
      });
    }
});

test('legend, zoom, Enquadrar and Focar seleção are in the corner, named, work, and are reached by Tab in their order', async ({
  page,
}) => {
  const root = project();
  await open(page, [root], SIZES[0]);
  await fileMap(page, join(root, 'AGENTS.md'));
  const line = corners(page);
  await expect(line.getByRole('group', { name: 'Controles do mapa', exact: true })).toBeVisible();
  const percent = async () =>
    parseInt(
      /(\d+)%/.exec(
        (await line
          .getByRole('button', { name: 'Afastar mapa', exact: true })
          .getAttribute('title'))!,
      )![1],
    );
  const viewport = () =>
    page
      .locator('.react-flow__viewport')
      .evaluate((element) =>
        Math.round(new DOMMatrix(getComputedStyle(element).transform).a * 100),
      );
  await expect.poll(async () => (await percent()) === (await viewport())).toBe(true);
  const names: string[] = [];
  await line.locator('.canvas-legend summary').focus();
  for (let index = 0; index < 5; index++) {
    names.push(
      await page.evaluate(() => {
        const element = document.activeElement!;
        return (element.getAttribute('aria-label') || element.textContent || '').trim();
      }),
    );
    await page.keyboard.press('Tab');
  }
  expect(names).toEqual([
    'Legenda do mapa',
    'Afastar mapa',
    'Aproximar mapa',
    'Enquadrar mapa',
    'Focar seleção',
  ]);
  const order = await line
    .locator('summary, button:visible')
    .evaluateAll((elements) => elements.map((element) => element.getBoundingClientRect().x));
  expect(order).toEqual([...order].sort((a, b) => a - b));
  await line.locator('.canvas-legend summary').focus();
  await page.keyboard.press('Enter');
  await expect(line.locator('.canvas-legend > div')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(line.locator('.canvas-legend > div')).toBeHidden();
  await expect(line.locator('.canvas-legend summary')).toBeFocused();
  await line.locator('.canvas-legend summary').click();
  await expect(line.locator('.canvas-legend > div > span')).toContainText([
    'Instruções',
    'Memória',
    'Skill',
    'Manifesto',
    '→ Direção da referência',
  ]);
  await line.locator('.canvas-legend summary').click();
  await expect(line.locator('.canvas-legend > div')).toBeHidden();
  const start = await percent();
  await line.getByRole('button', { name: 'Aproximar mapa', exact: true }).click();
  await expect.poll(percent).toBeGreaterThan(start);
  await expect.poll(async () => (await percent()) === (await viewport())).toBe(true);
  const closer = await percent();
  await line.getByRole('button', { name: 'Afastar mapa', exact: true }).click();
  await expect.poll(percent).toBeLessThan(closer);
  for (let index = 0; index < 3; index++)
    await line.getByRole('button', { name: 'Aproximar mapa', exact: true }).click();
  await expect.poll(() => framedUnderTheBand(page)).toBe(false);
  await expect(page.getByText('Parte do mapa fora da vista')).toHaveCount(0);
  await line.getByRole('button', { name: 'Enquadrar mapa', exact: true }).click();
  await expect.poll(() => framedUnderTheBand(page)).toBe(true);
  await expect.poll(() => overMaps(page)).toEqual([]);
  const fitted = await percent();
  await line.getByRole('button', { name: 'Focar seleção', exact: true }).click();
  await expect.poll(percent).toBeGreaterThan(fitted);
  await expect(tile(page, join(root, 'AGENTS.md'))).toBeInViewport({ ratio: 1 });
});

test('"Abrir inspetor" is a link inside the footer of the selected card, nothing hangs out of the card', async ({
  page,
}) => {
  const root = project();
  for (const size of SIZES)
    for (const theme of THEMES) {
      await test.step(`${size.width}×${size.height} ${theme}`, async () => {
        await open(page, [root], size, theme);
        await fileMap(page, join(root, 'AGENTS.md'));
        const card = tile(page, join(root, 'AGENTS.md'));
        const link = card.locator('.tile-inspect');
        await expect(link).toHaveAccessibleName('Abrir inspetor');
        await expect(link.locator('svg')).toBeVisible();
        await expect(page.locator('.tile-inspect')).toHaveCount(1);
        const geometry = () =>
          card.evaluate((node) => {
            const box = node.querySelector('.file-tile')!.getBoundingClientRect();
            const foot = node.querySelector('.tile-foot')!.getBoundingClientRect();
            const link = node.querySelector('.tile-inspect')!.getBoundingClientRect();
            const zoom = box.width / (node.querySelector('.file-tile') as HTMLElement).offsetWidth;
            const outside = [...node.querySelectorAll('.file-tile *')]
              .filter((element) => !element.closest('.react-flow__handle'))
              .filter((element) => {
                const rect = element.getBoundingClientRect();
                return (
                  rect.width > 0 &&
                  (rect.left < box.left - 0.5 ||
                    rect.right > box.right + 0.5 ||
                    rect.top < box.top - 0.5 ||
                    rect.bottom > box.bottom + 0.5)
                );
              }).length;
            return {
              outside,
              inFoot:
                link.left >= foot.left - 0.5 &&
                link.right <= foot.right + 0.5 &&
                link.top >= foot.top - 0.5 &&
                link.bottom <= foot.bottom + 0.5,
              height: link.height,
              zoom,
              leftOfCounts:
                link.right <=
                node.querySelector('.tile-foot > span:last-child')!.getBoundingClientRect().left,
            };
          });
        await expect.poll(async () => (await geometry()).zoom).toBeCloseTo(1, 2);
        const measured = await geometry();
        expect(measured.outside, 'elements out of the card').toBe(0);
        expect(measured.inFoot, 'inside the footer').toBe(true);
        expect(measured.leftOfCounts, 'left of the counts').toBe(true);
        expect(measured.height, 'target height').toBeGreaterThanOrEqual(24);
        const look = await link.evaluate((element) => {
          const style = getComputedStyle(element);
          return [
            style.textDecorationLine,
            style.backgroundColor,
            style.borderTopWidth,
            style.boxShadow,
          ];
        });
        expect(look).toEqual(['underline', 'rgba(0, 0, 0, 0)', '0px', 'none']);
        await link.click();
        await expect(page.locator('.inspector h2')).toHaveText('AGENTS.md');
        await expect(page.locator('.tile-inspect')).toHaveCount(0);
        await page.getByRole('button', { name: 'Fechar inspetor' }).click();
        await expect(link).toBeVisible();
        await page
          .locator('.react-flow__node-file')
          .getByRole('button', { name: 'AGENTS.md', exact: true })
          .focus();
        await page.keyboard.press('Enter');
        await expect(page.locator('.inspector h2')).toHaveText('AGENTS.md');
        await page.getByRole('button', { name: 'Fechar inspetor' }).click();
        await expect(page.locator('.inspector')).toHaveCount(0);
      });
    }
});

test('the explorer button of the top bar hides and shows the explorer; the centre gains its width', async ({
  page,
}) => {
  const root = project();
  for (const size of SIZES) {
    await test.step(`${size.width}×${size.height}`, async () => {
      await open(page, [root], size);
      await fileMap(page, join(root, 'AGENTS.md'));
      const button = page
        .locator('.app-header')
        .getByRole('button', { name: 'Explorador', exact: true });
      await expect(button).toBeInViewport({ ratio: 1 });
      const [own, back] = await Promise.all([
        button.boundingBox(),
        page.getByRole('button', { name: 'Voltar seleção', exact: true }).boundingBox(),
      ]);
      expect(own!.x + own!.width).toBeLessThanOrEqual(back!.x + 0.5);
      expect(await button.getAttribute('class')).toContain('icon-button');
      await explorer(page, true);
      await expect(button).toHaveAttribute(
        'data-action-hint',
        'Explorador aberto · Ctrl+B recolhe',
      );
      await expect(button).toHaveAttribute('aria-keyshortcuts', 'Control+B');
      const panel = (await page.locator('.explorer').boundingBox())!;
      const centre = (await page.locator('.main-pane').boundingBox())!;
      expect(
        await page
          .locator('.explorer')
          .evaluate((element) => [
            getComputedStyle(element).animationName,
            getComputedStyle(element).animationDuration,
          ]),
      ).toEqual(['explorer-in', '0.18s']);
      await button.click();
      await expect(button).toHaveAttribute('aria-pressed', 'false');
      await expect(button).toHaveAttribute(
        'data-action-hint',
        'Explorador recolhido · Ctrl+B mostra',
      );
      await expect(page.locator('.explorer')).toBeHidden();
      await expect
        .poll(async () => (await page.locator('.main-pane').boundingBox())!.width)
        .toBeCloseTo(centre.width + panel.width, 0);
      await expect(tile(page, join(root, 'AGENTS.md'))).toBeInViewport({ ratio: 0.9 });
      await expect.poll(() => overMaps(page)).toEqual([]);
      await button.click();
      await expect(page.locator('.explorer')).toBeVisible();
      await expect
        .poll(async () => (await page.locator('.main-pane').boundingBox())!.width)
        .toBeCloseTo(centre.width, 0);
      await page.keyboard.press('Control+b');
      await expect(button).toHaveAttribute('aria-pressed', 'false');
      await page.keyboard.press('Control+b');
      await expect(button).toHaveAttribute('aria-pressed', 'true');
      if (size.width > 1023) {
        await button.click();
        await expect
          .poll(() =>
            page.evaluate(() => JSON.parse(localStorage.getItem('aae-layout') || '{}').explorer),
          )
          .toBe(false);
        await page.reload();
        await expect(page.locator('.explorer')).toBeHidden();
        await expect(button).toHaveAttribute('aria-pressed', 'false');
        await button.click();
        await expect(page.locator('.explorer')).toBeVisible();
      }
    });
  }
});

test('negative: a folder map with a partial reading leaves it to the bottom bar, with nothing in its corner', async ({
  page,
}) => {
  const fixture = '/tmp/aae-map-composition-partial';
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
    ],
    edges: [
      {
        id: 'e1',
        source: `${fixture}/AGENTS.md`,
        target: `${fixture}/lida/a.md`,
        kind: 'markdown',
        line: 2,
        evidence: '[x](lida/a.md)',
        raw: 'lida/a.md',
        origin: `${fixture}/AGENTS.md`,
        confidence: 'deterministic',
        resolvedBy: 'file',
      },
    ],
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
      edges: 1,
      entries: 1,
      inventory: {
        complete: false,
        lookupComplete: true,
        omitted: 4,
        omittedFiles: 4,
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
  for (const size of SIZES) {
    await page.setViewportSize(size);
    await page.goto('/');
    await explorer(page, true);
    await page.getByRole('button', { name: 'Ir para o projeto parcial', exact: true }).click();
    if (size.width <= 1023) await explorer(page, false);
    await page
      .getByRole('button', { name: 'Mapa de aae-map-composition-partial', exact: true })
      .click();
    await expect(partialStatus(page)).toHaveText('Leitura parcial');
    await expect(partialStatus(page)).toBeInViewport({ ratio: 1 });
    await expect(corners(page).locator('.map-notes')).toHaveCount(0);
    await expect(corners(page).locator('.map-controls')).toBeVisible();
    await expect.poll(() => cornerProblems(page)).toEqual([]);
    await expect.poll(() => overMaps(page)).toEqual([]);
  }
});

test('a folder map over the card limit says how many items it leaves out and the limit in its corner, as text, whole beside the inspector in a 749 px window; the arrows that wait are in the legend', async ({
  page,
}) => {
  const root = join(mkdtempSync(join(tmpdir(), 'aae-map-composition-')), 'denso');
  const hubs = Array.from({ length: 8 }, (_, i) => `hub${i}.md`);
  const leaves = Array.from({ length: 30 }, (_, i) => `folha${String(i).padStart(2, '0')}.md`);
  writeTree(root, {
    'AGENTS.md': `# Denso\n${hubs.map((hub) => `[${hub}](${hub}) [${hub}](${hub})`).join('\n')}\n`,
    ...Object.fromEntries(
      hubs.map((hub, i) => [
        hub,
        `# ${hub}\n${hubs
          .filter((other) => other !== hub)
          .concat(leaves.filter((_, j) => j % 8 === i))
          .map((other) => `[${other}](${other})`)
          .join('\n')}\n`,
      ]),
    ),
    ...Object.fromEntries(leaves.map((leaf) => [leaf, `# ${leaf}\n`])),
  });
  await page.addInitScript(() =>
    localStorage.setItem(
      'aae-layout',
      JSON.stringify({ inspector: false, bottom: false, inspectorWidth: 4000 }),
    ),
  );
  await open(page, [root], { width: 749, height: 396 });
  await folderMap(page, root);
  const note = corners(page).locator('.map-notes > span');
  await expect(note).toHaveText('15 itens além do limite de 24 cartões');
  await expect(note).toHaveAttribute('title', '15 itens além do limite de 24 cartões');
  await expect(corners(page).locator('.map-notes')).toHaveCSS('border-top-width', '0px');
  expect(await note.evaluate((element) => element.tabIndex)).toBe(-1);
  const cut = () => note.evaluate((element) => element.scrollWidth > element.clientWidth + 1);
  expect(await cut()).toBe(false);
  await expect.poll(() => cornerProblems(page)).toEqual([]);
  await expect(page.getByText(/setas? não desenhadas?/)).toHaveCount(0);
  await corners(page).locator('.canvas-legend summary').click();
  await expect(corners(page).locator('.canvas-legend > div > small')).toContainText([
    'Algumas setas só aparecem com o ponteiro ou o foco num cartão',
  ]);
  await page.keyboard.press('Escape');
  await runMoreAction(page, 'Mostrar inspetor');
  await settled(page.locator('.inspector'));
  await expect(corners(page).locator('.map-controls')).toBeVisible();
  expect(await cut()).toBe(false);
  expect(
    await note.evaluate((element) => {
      const style = getComputedStyle(element);
      return [style.textOverflow, style.overflow, style.minWidth];
    }),
  ).toEqual(['ellipsis', 'hidden', '0px']);
  expect(
    await corners(page)
      .locator('.map-controls')
      .evaluate((element) => getComputedStyle(element).flexShrink),
  ).toBe('0');
  await expect.poll(() => cornerProblems(page)).toEqual([]);
  await page.screenshot({ path: test.info().outputPath('card-limit-cut-749.png') });
});

test('negative: a filter in front, then two projects one after the other', async ({ page }) => {
  const alfa = project('alfa');
  const beta = project('beta');
  await open(page, [alfa, beta], SIZES[0]);
  await explorer(page, true);
  await page.locator(`.tree-item[title="${join(alfa, 'AGENTS.md')}"]`).click();
  await expect(page.getByRole('checkbox', { name: 'Convenções' })).toHaveCount(0);
  await page.getByRole('button', { name: /^Filtros do mapa(?: · \d+)?$/ }).click();
  await page.getByLabel('Nome do filtro', { exact: true }).fill('Entrada');
  await expect(page.getByLabel('Incluir convenções de escopo')).toHaveCount(0);
  await page.getByRole('button', { name: 'Salvar e destacar', exact: true }).click();
  const filter = page.locator('.map-workspace > .filter-pane');
  await expect(filter.locator('header')).toContainText('Entrada');
  await expect(filter.locator('header')).not.toContainText('Destaque');
  await expect(filter.locator('.map-controls')).toBeVisible();
  await filter.locator('.canvas-legend summary').click();
  await expect(filter.locator('.canvas-legend > div')).toContainText('Direção da referência');
  await expect(filter.locator('.canvas-legend > div')).not.toContainText('Convenção');
  await filter.locator('.canvas-legend summary').click();
  await expect.poll(() => overMaps(page)).toEqual([]);
  await expect.poll(() => cornerProblems(page)).toEqual([]);
  await page.getByRole('button', { name: 'Fechar destaque Entrada' }).click();

  for (const size of SIZES) {
    await page.setViewportSize(size);
    for (const name of ['alfa', 'beta']) {
      await page.getByRole('button', { name: 'Início', exact: true }).click();
      await enterProject(page, name);
      await page.getByRole('button', { name: `Mapa de ${name}`, exact: true }).click();
      const views = page.locator('.map-workspace > .scope-pane');
      await expect(views).toHaveCount(1);
      const view = views.first();
      const [line, own] = [
        (await corners(view).locator('.map-controls').boundingBox())!,
        (await view.boundingBox())!,
      ];
      expect(line.x).toBeGreaterThanOrEqual(own.x - 0.5);
      expect(line.x + line.width).toBeLessThanOrEqual(own.x + own.width + 0.5);
      await expect.poll(() => overMaps(page)).toEqual([]);
      await expect.poll(() => cornerProblems(page)).toEqual([]);
    }
  }
});

test('negative: a manual zoom, then another selection: the map frames the new one and the tooltip of − says its zoom', async ({
  page,
}) => {
  const root = project();
  for (const size of SIZES) {
    await open(page, [root], size);
    await fileMap(page, join(root, 'AGENTS.md'));
    const line = corners(page);
    const percent = async () =>
      parseInt(
        /(\d+)%/.exec(
          (await line
            .getByRole('button', { name: 'Afastar mapa', exact: true })
            .getAttribute('title'))!,
        )![1],
      );
    const viewport = () =>
      page
        .locator('.react-flow__viewport')
        .evaluate((element) =>
          Math.round(new DOMMatrix(getComputedStyle(element).transform).a * 100),
        );
    const framed = await percent();
    await line.getByRole('button', { name: 'Aproximar mapa', exact: true }).click();
    await line.getByRole('button', { name: 'Aproximar mapa', exact: true }).click();
    await expect.poll(percent).toBeGreaterThan(framed);
    await fileMap(page, join(root, 'guia.md'));
    await expect(tile(page, join(root, 'guia.md'))).toBeInViewport({ ratio: 0.9 });
    await expect.poll(async () => (await percent()) === (await viewport())).toBe(true);
    await expect.poll(() => overMaps(page)).toEqual([]);
    await expect(page.locator('.tile-inspect')).toHaveCount(1);
  }
});

const halfCards = (page: Page, bottom = true) =>
  page.evaluate(
    ([band, bottom]) => {
      const area = document.querySelector('.map-area')!.getBoundingClientRect();
      return [
        ...document.querySelectorAll(
          '.map-area :is(.react-flow__node-file, .react-flow__node-outside, .react-flow__node-inbound)',
        ),
      ]
        .map((card) => ({
          name: card.querySelector('strong')?.textContent ?? '',
          rect: card.getBoundingClientRect(),
        }))
        .filter(
          ({ rect }) =>
            rect.right > area.left + 1 &&
            rect.left < area.right - 1 &&
            rect.bottom > area.top + 1 &&
            rect.top < area.bottom - 1 &&
            (rect.top < area.top + band - 1 ||
              (bottom && rect.bottom > area.bottom + 1) ||
              rect.left < area.left - 1 ||
              rect.right > area.right + 1),
        )
        .map(({ name }) => name);
    },
    [BAND, bottom] as const,
  );

function crowded() {
  const root = join(mkdtempSync(join(tmpdir(), 'aae-map-composition-')), 'grande');
  const notes = Array.from({ length: 40 }, (_, index) => `notes/n${index + 1}.md`);
  writeTree(root, {
    'CLAUDE.md': `# Grande\n${notes.map((note) => `- [${note}](${note})`).join('\n')}\n`,
    'AGENTS.md': `# Agentes\n[Claude](CLAUDE.md)\n${notes
      .slice(0, 30)
      .map((note) => `- [${note}](${note})`)
      .join('\n')}\n`,
    ...Object.fromEntries(notes.map((note) => [note, `# ${note}\n`])),
  });
  return root;
}

test('the first framing of a map leaves no card half under the corners or across a side: a file with 40 neighbours, the inspector closed and open', async ({
  page,
}) => {
  const root = crowded();
  for (const size of [
    { width: 1512, height: 694 },
    { width: 1100, height: 600 },
  ])
    await test.step(`${size.width}×${size.height}`, async () => {
      await open(page, [root], size);
      await explorer(page, true);
      await fileMap(page, join(root, 'CLAUDE.md'));
      await expect(tile(page, join(root, 'CLAUDE.md'))).toBeVisible();
      await expect.poll(() => halfCards(page, false)).toEqual([]);
      await expect(tile(page, join(root, 'CLAUDE.md'))).toBeInViewport({ ratio: 0.99 });
      await expect.poll(() => cornerProblems(page)).toEqual([]);
      await page.screenshot({ path: test.info().outputPath(`crowded-${size.width}.png`) });
      await tile(page, join(root, 'CLAUDE.md')).click();
      await expect(page.locator('.inspector h2')).toHaveText('CLAUDE.md');
      await settled(page.locator('.inspector'));
      await expect.poll(() => halfCards(page, false)).toEqual([]);
      await expect(tile(page, join(root, 'CLAUDE.md'))).toBeInViewport({ ratio: 0.99 });
      await page.screenshot({
        path: test.info().outputPath(`crowded-${size.width}-inspector.png`),
      });
    });
});

test.describe('a screen scaled to 125%', () => {
  test.use({ deviceScaleFactor: 1.25 });

  test('in a 749 × 396 window the map of the root opens with no card across the bottom bar', async ({
    page,
  }) => {
    const root = project();
    await open(page, [root], { width: 749, height: 396 });
    await folderMap(page, root);
    await expect(page.locator('.folder-map .react-flow__node-file').first()).toBeVisible();
    await expect.poll(() => halfCards(page)).toEqual([]);
    await expect.poll(() => cornerProblems(page)).toEqual([]);
    await page.screenshot({ path: test.info().outputPath('root-749-125.png') });
  });
});
