import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { enterProject, openOnly, readable, writeTree } from './helpers';
import { runMoreAction } from './more-menu';

function loja() {
  const root = join(mkdtempSync(join(tmpdir(), 'aae-map-loose-')), 'loja');
  writeTree(root, {
    'AGENTS.md': '# Loja\nRead [the architecture](docs/architecture.md).\n',
    'CLAUDE.md': '# Loja\n[Agents](AGENTS.md)\n[Style](docs/style.md)\n[Naming](docs/naming.md)\n',
    'CLAUDE.local.md': '# Local\n',
    'GEMINI.md': '# Gemini\n',
    '.cursorrules': 'Legacy rules.\n',
    '.windsurfrules': 'Old rules.\n',
    '.mcp.json': '{}\n',
    'docs/architecture.md': '# Architecture\n',
    'docs/style.md': '# Style\n',
    'docs/naming.md': '# Naming\n',
    'web/AGENTS.md': '# Web\n[Components](components.md)\n[Frontend](../docs/frontend.md)\n',
    'web/components.md': '# Components\n',
    'docs/frontend.md': '# Frontend\n',
    'api/AGENTS.md': '# Api\n',
    '.agent/rules.md': '# Rules\n',
    '.agents/skills/a/SKILL.md': '# A\n',
    '.claude/README.md': '# Claude\n[Testing](rules/testing.md)\n',
    '.claude/rules/testing.md': '# Testing\n',
    '.claude/agents/reviewer.md': '# Reviewer\n',
    '.claude/commands/release.md': '# Release\n',
    '.codex/config.md': '# Codex\n',
    '.cursor/rules/always.md': '# Always\n',
    '.github/copilot-instructions.md': '# Copilot\n',
  });
  return root;
}

function atlas() {
  const root = join(mkdtempSync(join(tmpdir(), 'aae-map-loose-')), 'atlas');
  const skill = (i: number) => `skill-${String(i).padStart(2, '0')}`;
  const files: Record<string, string> = {
    'AGENTS.md': '# Atlas\n[Skills](skills/README.md)\n',
    'skills/README.md': '# Skills\n[Deploy](deploy/SKILL.md)\n',
    'skills/deploy/SKILL.md': `# Deploy\n[Next](../${skill(1)}/SKILL.md)\n`,
  };
  for (let i = 1; i <= 34; i++)
    files[`skills/${skill(i)}/SKILL.md`] =
      `# ${skill(i)}\n` + (i < 12 ? `[Next](../${skill(i + 1)}/SKILL.md)\n` : '');
  writeTree(root, files);
  return root;
}

const LOOSE = [
  '.cursorrules',
  'CLAUDE.local.md',
  'GEMINI.md',
  '.agent',
  '.agents',
  '.claude',
  '.codex',
  '.cursor',
  '.github',
  'api',
  '.mcp.json',
  '.windsurfrules',
];

async function mapOf(page: Page, root: string, folder = root) {
  await openOnly(page, [root]);
  await page.goto('/');
  return showMap(page, root, folder);
}
async function showMap(page: Page, root: string, folder = root) {
  const name = root.split('/').at(-1)!;
  await enterProject(page, name);
  if (folder !== root)
    await page
      .locator('.structure-row .structure-open', {
        hasText: new RegExp(`^${folder.split('/').at(-1)}$`),
      })
      .first()
      .click();
  await page.getByRole('button', { name: `Mapa de ${name}`, exact: true }).click();
  const map = page.locator(`.scope-pane[data-scope="${root}"] .folder-map`);
  await expect(map.locator('.react-flow__node-file').first()).toBeVisible();
  await framed(map);
  return map;
}

async function framed(map: Locator) {
  let last = '';
  await expect
    .poll(async () => {
      const now = await viewport(map);
      const still = now === last;
      last = now;
      return still;
    })
    .toBe(true);
  return last;
}
const viewport = (map: Locator) =>
  map
    .locator('.react-flow__viewport')
    .evaluate((element) => (element as HTMLElement).style.transform);

const measure = (map: Locator) =>
  map.evaluate((root) => {
    const name = (element: Element) =>
      element.querySelector('.tile-name strong')?.textContent ?? element.getAttribute('data-id')!;
    const boxes = [
      ...root.querySelectorAll(
        '.react-flow__node-file, .react-flow__node-outside, .react-flow__node-inbound',
      ),
    ].map((element) => ({
      id: element.getAttribute('data-id')!,
      name: name(element),
      loose: element.classList.contains('folder-loose'),
      file: element.classList.contains('react-flow__node-file'),
      rect: element.getBoundingClientRect().toJSON() as DOMRect,
    }));
    const rule = root.querySelector('.react-flow__node-rule')?.getBoundingClientRect().toJSON() as
      | DOMRect
      | undefined;
    const area = root.querySelector('.map-area')!.getBoundingClientRect().toJSON() as DOMRect;
    const across = rule && rule.height > rule.width;
    const problems = new Set<string>();
    for (const group of root.querySelectorAll<SVGGElement>('g.folder-arrow')) {
      const { source, target } = group.dataset;
      const path = group.querySelector<SVGPathElement>('path.react-flow__edge-path')!;
      const length = path.getTotalLength(),
        matrix = path.getScreenCTM()!;
      for (let k = 0; k <= 80; k++) {
        const point = path.getPointAtLength((length * k) / 80);
        const { x, y } = new DOMPoint(point.x, point.y).matrixTransform(matrix);
        if (rule && (across ? x > rule.left : y > rule.top))
          problems.add(`${source} → ${target} past the line`);
        for (const box of boxes)
          if (
            box.id !== source &&
            box.id !== target &&
            x > box.rect.left + 1 &&
            x < box.rect.right - 1 &&
            y > box.rect.top + 1 &&
            y < box.rect.bottom - 1
          )
            problems.add(`${source} → ${target} crosses ${box.name}`);
      }
    }
    return {
      drawing: boxes.filter((box) => !box.loose),
      block: boxes.filter((box) => box.loose),
      rule,
      area,
      problems: [...problems],
    };
  });

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem('aae-layout'))
      localStorage.setItem('aae-layout', JSON.stringify({ inspector: false, bottom: false }));
  });
});

test('a root with four items linked and twelve without, at 1512 × 671: the twelve in a block at the right, apart, no arrow behind a card', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1512, height: 671 });
  const root = loja();
  const map = await mapOf(page, root);
  await expect(map.locator('.react-flow__node-file')).toHaveCount(16);
  const found = await measure(map);
  const order = [...found.block].sort(
    (a, b) => a.rect.left - b.rect.left || a.rect.top - b.rect.top,
  );
  expect(order.map((box) => box.name)).toEqual(LOOSE);
  expect(order.map((box) => Math.round(box.rect.left))).toEqual([
    ...Array(6).fill(Math.round(order[0].rect.left)),
    ...Array(6).fill(Math.round(order[6].rect.left)),
  ]);
  expect(found.block.find((box) => box.name === 'CLAUDE.local.md')).toBeTruthy();
  const rule = found.rule!;
  expect(rule.height).toBeGreaterThan(rule.width);
  const graphRight = Math.max(...found.drawing.map((box) => box.rect.right));
  const graphTop = Math.min(...found.drawing.filter((box) => box.file).map((box) => box.rect.top));
  expect(rule.left).toBeGreaterThan(graphRight);
  for (const box of found.block) expect(box.rect.left).toBeGreaterThan(rule.right);
  expect(Math.min(...found.block.map((box) => box.rect.top))).toBeCloseTo(graphTop, 0);
  expect(order[0].rect.left - rule.left).toBeGreaterThan(0);
  expect(order[0].rect.left - graphRight).toBeLessThanOrEqual(61);
  for (const box of [...found.drawing, ...found.block]) {
    expect(box.rect.left, box.name).toBeGreaterThanOrEqual(found.area.left);
    expect(box.rect.right, box.name).toBeLessThanOrEqual(found.area.right);
  }
  expect(found.problems).toEqual([]);
  for (const name of ['CLAUDE.md', 'docs']) {
    await map.locator('.react-flow__node-file', { hasText: name }).first().hover();
    expect((await measure(map)).problems, name).toEqual([]);
  }
  await page.mouse.move(2, 2);
  for (const name of LOOSE)
    await expect(map.locator(`g.folder-arrow[data-source$="/${name}"]`)).toHaveCount(0);
  await expect(
    map
      .locator('.react-flow__node-file.folder-loose', { hasText: 'GEMINI.md' })
      .locator('.tile-foot'),
  ).toContainText('↙ 0');
  await page.screenshot({ path: test.info().outputPath('loja-1512.png') });

  await map.locator('.react-flow__node-file').first().focus();
  const reached: string[] = [];
  for (let i = 0; i < 40 && reached.length < 16; i++) {
    const id = await page.evaluate(() =>
      document.activeElement?.classList.contains('react-flow__node-file')
        ? document.activeElement.getAttribute('data-id')
        : null,
    );
    if (id && !reached.includes(id)) reached.push(id);
    await page.keyboard.press('Tab');
  }
  const loose = new Set(found.block.map((box) => box.id));
  expect(reached).toHaveLength(16);
  expect(reached.slice(0, 4).every((id) => !loose.has(id))).toBe(true);
  expect(reached.slice(4).every((id) => loose.has(id))).toBe(true);
});

test('"Todos | Com vínculo": hides the items without arrows without moving the map, Enquadrar takes what is shown, and the choice is kept across folders and sessions', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1512, height: 671 });
  const root = loja();
  const map = await mapOf(page, root);
  const controls = map.locator('.map-controls');
  const all = controls.getByRole('button', { name: 'Todos · 16 cartões', exact: true });
  const linked = controls.getByRole('button', { name: 'Com vínculo · 4', exact: true });
  await expect(controls.locator(':scope > *').first()).toHaveClass('map-items');
  await expect(all).toHaveAttribute('aria-pressed', 'true');
  await expect(linked).toHaveAttribute('aria-pressed', 'false');
  const at = await viewport(map);

  await linked.click();
  await expect(linked).toHaveAttribute('aria-pressed', 'true');
  await expect(map.locator('.react-flow__node-file')).toHaveCount(4);
  await expect(map.locator('.react-flow__node-rule')).toHaveCount(0);
  expect(await framed(map)).toBe(at);
  await expect(map.locator('.map-notes')).toHaveCount(0);
  await map.getByRole('button', { name: 'Enquadrar mapa' }).click();
  await framed(map);
  await all.click();
  await expect(map.locator('.react-flow__node-file')).toHaveCount(16);
  const fitted = await framed(map);
  await map.getByRole('button', { name: 'Enquadrar mapa' }).click();
  expect(await framed(map)).not.toBe(fitted);
  const whole = await measure(map);
  for (const box of [...whole.drawing, ...whole.block]) {
    expect(box.rect.left, box.name).toBeGreaterThanOrEqual(whole.area.left);
    expect(box.rect.right, box.name).toBeLessThanOrEqual(whole.area.right);
    expect(box.rect.bottom, box.name).toBeLessThanOrEqual(whole.area.bottom);
  }

  await linked.click();
  await page.locator(`.tree-item[title="${join(root, '.claude')}"]`).click();
  await expect(page.locator('.breadcrumbs [aria-current="location"]')).toHaveText('.claude');
  const inClaude = controls.getByRole('button', { name: 'Com vínculo · 2', exact: true });
  await expect(inClaude).toHaveAttribute('aria-pressed', 'true');
  await expect(map.locator('.react-flow__node-file')).toHaveCount(2);
  await page.reload();
  const again = await showMap(page, root);
  await expect(again.getByRole('button', { name: 'Com vínculo · 4', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(again.locator('.react-flow__node-file')).toHaveCount(4);
  await again.getByRole('button', { name: 'Todos · 16 cartões', exact: true }).click();
  await page.reload();
  const back = await showMap(page, root);
  await expect(
    back.getByRole('button', { name: 'Todos · 16 cartões', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  await expect(back.locator('.react-flow__node-file')).toHaveCount(16);

  for (const [folder, cards] of [
    ['web', 2],
    ['docs', 4],
  ] as const) {
    await page.locator(`.tree-item[title="${join(root, folder)}"]`).click();
    await expect(page.locator('.breadcrumbs [aria-current="location"]')).toHaveText(folder);
    await expect(back.locator('.react-flow__node-file')).toHaveCount(cards);
    await expect(back.locator('.map-items')).toHaveCount(0);
    await expect(back.locator('.react-flow__node-file.folder-loose')).toHaveCount(0);
  }
  await expect(back.locator('.folder-lane')).toHaveText('Sem links entre os itens.');
});

test('with "Com vínculo" chosen when the folder opens, "Todos" frames the map again when a card of the block would be out of the view, and moves nothing when the block is in view', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1512, height: 671 });
  const root = loja();
  await openOnly(page, [root]);
  await page.goto('/');
  await page.evaluate(() => localStorage.setItem('aae-map-items', 'linked'));
  await page.reload();
  const map = await showMap(page, root);
  const all = map.getByRole('button', { name: 'Todos · 16 cartões', exact: true });
  const linked = map.getByRole('button', { name: 'Com vínculo · 4', exact: true });
  await expect(linked).toHaveAttribute('aria-pressed', 'true');
  await expect(map.locator('.react-flow__node-file')).toHaveCount(4);
  await all.click();
  await expect(map.locator('.react-flow__node-file')).toHaveCount(16);
  await framed(map);
  const shown = await measure(map);
  for (const box of [...shown.drawing, ...shown.block]) {
    expect(box.rect.left, box.name).toBeGreaterThanOrEqual(shown.area.left);
    expect(box.rect.right, box.name).toBeLessThanOrEqual(shown.area.right);
    expect(box.rect.bottom, box.name).toBeLessThanOrEqual(shown.area.bottom);
  }
  await page.screenshot({ path: test.info().outputPath('loja-todos-depois-de-com-vinculo.png') });
  const at = await viewport(map);
  await linked.click();
  await expect(map.locator('.react-flow__node-file')).toHaveCount(4);
  expect(await framed(map)).toBe(at);
  await all.click();
  await expect(map.locator('.react-flow__node-file')).toHaveCount(16);
  expect(await framed(map)).toBe(at);
  await linked.click();
  await page.locator(`.tree-item[title="${join(root, '.claude')}"]`).click();
  await expect(page.locator('.breadcrumbs [aria-current="location"]')).toHaveText('.claude');
  await expect(map.locator('.react-flow__node-file')).toHaveCount(2);
  const before = await framed(map);
  await map.getByRole('button', { name: 'Todos · 4 cartões', exact: true }).click();
  await expect(map.locator('.react-flow__node-file')).toHaveCount(4);
  expect(await framed(map)).toBe(before);
  const small = await measure(map);
  for (const box of small.block)
    expect(box.rect.right, box.name).toBeLessThanOrEqual(small.area.right);
});

test('a drawing wider than the view: the block under it, from its first column, and the corner counts every item over the limit', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1512, height: 671 });
  const root = atlas();
  const map = await mapOf(page, root, join(root, 'skills'));
  await expect(map.locator('.react-flow__node-file')).toHaveCount(24);
  await expect(map.locator('.react-flow__node-file.folder-loose')).toHaveCount(10);
  await expect(map.locator('.map-notes')).toHaveText('12 itens além do limite de 24 cartões');
  await expect(
    map.getByRole('button', { name: 'Todos · 37 cartões', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  const found = await measure(map);
  const rule = found.rule!;
  expect(rule.width).toBeGreaterThan(rule.height);
  const graphBottom = Math.max(...found.drawing.map((box) => box.rect.bottom));
  const firstLeft = Math.min(
    ...found.drawing.filter((box) => box.file).map((box) => box.rect.left),
  );
  expect(rule.top).toBeGreaterThan(graphBottom);
  for (const box of found.block) expect(box.rect.top).toBeGreaterThan(rule.bottom);
  expect(Math.min(...found.block.map((box) => box.rect.left))).toBeCloseTo(firstLeft, 0);
  expect(found.problems).toEqual([]);
  await page.screenshot({ path: test.info().outputPath('atlas-skills.png') });
  await map.getByRole('button', { name: 'Com vínculo · 15', exact: true }).click();
  await expect(map.locator('.map-notes')).toHaveCount(0);
  await expect(map.locator('.react-flow__node-file')).toHaveCount(14);
  await map.getByRole('button', { name: 'Todos · 37 cartões', exact: true }).click();
});

test('a window of 749 × 396 and the light theme: the block under the drawing, the selector readable', async ({
  page,
}) => {
  await page.setViewportSize({ width: 749, height: 396 });
  const root = loja();
  const map = await mapOf(page, root);
  await expect(map.locator('.react-flow__node-file')).toHaveCount(16);
  let found = await measure(map);
  expect(found.rule!.width).toBeGreaterThan(found.rule!.height);
  const graphBottom = Math.max(...found.drawing.map((box) => box.rect.bottom));
  for (const box of found.block) expect(box.rect.top).toBeGreaterThan(graphBottom);
  expect(found.problems).toEqual([]);
  const line = await map.locator('.map-controls').boundingBox();
  expect(line!.x).toBeGreaterThanOrEqual(found.area.left);
  expect(line!.height).toBeLessThanOrEqual(26);
  await page.screenshot({ path: test.info().outputPath('loja-749.png') });
  await map.getByRole('button', { name: 'Enquadrar mapa' }).click();
  await framed(map);
  found = await measure(map);
  for (const box of [...found.drawing, ...found.block]) {
    expect(box.rect.top, box.name).toBeGreaterThanOrEqual(found.area.top);
    expect(box.rect.bottom, box.name).toBeLessThanOrEqual(found.area.bottom);
  }
  await page.setViewportSize({ width: 1512, height: 671 });
  await page.goto('/');
  const wide = await showMap(page, root);
  for (const [theme, next] of [
    ['dark', 'claro'],
    ['light', 'escuro'],
  ]) {
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await page.mouse.move(2, 2);
    await framed(wide);
    for (const button of await wide.locator('.map-items button').all())
      expect(
        await readable(button),
        `${await button.textContent()} (${theme})`,
      ).toBeGreaterThanOrEqual(4.5);
    const colors = await wide.evaluate((root) => ({
      rule: getComputedStyle(root.querySelector('.folder-loose-rule')!).backgroundColor,
      map: getComputedStyle(root.querySelector('.react-flow')!).backgroundColor,
    }));
    expect(colors.rule).not.toBe(colors.map);
    expect(colors.rule).not.toMatch(/rgba\(.*, 0\)$|transparent/);
    await page.screenshot({ path: test.info().outputPath(`loja-${theme}.png`) });
    await runMoreAction(page, `Ativar tema ${next}`);
  }
});
