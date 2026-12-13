import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { enterProject, folderSummary, newProfile, openOnly, writeTree } from './helpers';
import { runMenuAction } from './more-menu';

test.use({ storageState: newProfile });

function fixture() {
  const root = join(mkdtempSync(join(tmpdir(), 'aae-folder-outside-')), 'project');
  writeTree(root, {
    'AGENTS.md': '# Project\n[Run](tools/run.py)\n',
    'docs/plan.md': '# Plan\n[Run](../tools/run.py)\n[Run again](../tools/run.py)\n',
    'tools/run.py': 'print(1)\n',
    '.agents/skills/alpha/SKILL.md': '---\nname: alpha\n---\n[Beta](../beta/SKILL.md)\n',
    '.agents/skills/beta/SKILL.md': '---\nname: beta\n---\n[Alpha](../alpha/SKILL.md)\n',
  });
  return root;
}

async function mapOfFolder(page: Page, root: string, name: string) {
  await page.goto('/');
  await enterProject(page, 'project');
  await page
    .locator('.structure-row .structure-open', {
      hasText: new RegExp(`^${name.replace('.', '\\.')}$`),
    })
    .first()
    .click();
  await expect(page.locator('.breadcrumbs [aria-current="location"]')).toHaveText(name);
  await page.getByRole('button', { name: 'Map of project', exact: true }).click();
  const view = page.locator(`.scope-pane[data-scope="${root}"]`);
  await expect(view.locator('.folder-map')).toBeVisible();
  return view;
}
const card = (view: Locator, path: string) =>
  view.locator('.react-flow__node-file', { has: view.page().locator(`strong[title="${path}"]`) });

test('a folder whose single child holds every reference shows that child as a card, not an empty map', async ({
  page,
}) => {
  const root = fixture();
  const close = await openOnly(page, [root]);
  const view = await mapOfFolder(page, root, '.agents');
  await expect(view.locator('.folder-map-empty')).toHaveCount(0);
  await expect(view.locator('.react-flow__node-file')).toHaveCount(1);
  const skills = card(view, join(root, '.agents/skills'));
  await expect(skills.locator('.item-facts')).toHaveText('2 files · 2 inside');
  await expect(skills.locator('.tile-foot')).not.toContainText('↙');
  await expect(view.locator('.folder-lane')).toHaveText(
    'No references between the items of this folder.',
  );
  await expect(view.locator('.folder-strip')).toHaveCount(0);
  await expect(view.locator('.react-flow__node-inbound')).toHaveCount(0);
  await expect(view.locator('.map-notes')).toHaveCount(0);
  expect(await folderSummary(page)).toMatchObject({
    items: '1',
    written: '2',
    between: '0',
    leave: '0',
    inside: '2',
  });
  await close();
});

test('a folder with one unread file referenced from outside: the box from outside lists who writes and what it reaches, and opens the references', async ({
  page,
}) => {
  const root = fixture();
  const close = await openOnly(page, [root]);
  const view = await mapOfFolder(page, root, 'tools');
  const script = card(view, join(root, 'tools/run.py'));
  await expect(script.locator('.item-facts')).toHaveText('other type');
  await expect(view.locator('.folder-lane')).toHaveText(
    'No references between the items of this folder.',
  );
  expect(await folderSummary(page)).toMatchObject({ items: '1', written: '0', arrive: '3' });
  const box = view.locator('.react-flow__node-inbound');
  await expect(box.locator('.tile-name')).toHaveText('Point to this folder');
  const group = box.locator('.inbound-group[data-kind="project"]');
  await expect(group.locator('.outside-kind')).toHaveText('Elsewhere in this project · 3');
  await expect(group.locator('.tile-path')).toHaveText(['docs/plan.md', 'AGENTS.md']);
  await expect(group.locator('.outside-from')).toHaveText('to run.py');
  const [above, below] = [(await box.boundingBox())!, (await script.boundingBox())!];
  expect(above.y + above.height).toBeLessThan(below.y);
  expect(Math.abs(above.x - below.x)).toBeLessThan(1);
  await expect(view.locator('g.folder-arrow')).toHaveCount(0);
  await group.click();
  const list = view.getByRole('region', { name: 'References of the arrow' });
  await expect(list.locator('> header strong')).toHaveText(
    'Elsewhere in this project · 3 references',
  );
  await expect(list.locator('> div > button strong')).toHaveText([
    'AGENTS.md · line 2',
    'docs/plan.md · line 2',
    'docs/plan.md · line 3',
  ]);
  await close();
});

test('in a short map area the cards are framed first; the box from outside joins only when there is room', async ({
  page,
}) => {
  const root = join(mkdtempSync(join(tmpdir(), 'aae-folder-outside-')), 'project');
  writeTree(root, {
    'AGENTS.md': '# Project\n[Tools](tools/)\n[Run](tools/run.py)\n',
    'docs/a.md': '# A\n[Run](../tools/run.py)\n',
    'docs/b.md': '# B\n[Run](../tools/run.py)\n',
    'tools/run.py': 'print(1)\n',
    'tools/setup.sh': 'echo\n',
  });
  const close = await openOnly(page, [root]);
  const geometry = async (view: Locator) =>
    view.evaluate((element) => {
      const rect = (selector: string) => element.querySelector(selector)!.getBoundingClientRect();
      const area = rect('.map-area');
      const card = rect('.react-flow__node-file');
      const box = rect('.react-flow__node-inbound');
      return {
        area: area.height,
        cardInside: card.top >= area.top - 0.5 && card.bottom <= area.bottom + 0.5,
        cardVisible: Math.max(0, Math.min(card.bottom, area.bottom) - Math.max(card.top, area.top)),
        boxInside: box.top >= area.top - 0.5 && box.bottom <= area.bottom + 0.5,
        boxAbove: box.bottom < card.top,
      };
    });
  await page.setViewportSize({ width: 1280, height: 347 });
  let view = await mapOfFolder(page, root, 'tools');
  await expect(view.locator('.inbound-group')).toHaveCount(2);
  await page.waitForTimeout(800);
  const short = await geometry(view);
  console.log(`short pane: ${JSON.stringify(short)}`);
  expect(short.area).toBeLessThan(300);
  expect(short.cardInside).toBe(true);
  expect(short.boxAbove).toBe(true);
  expect(short.boxInside).toBe(false);
  await page.setViewportSize({ width: 1280, height: 900 });
  view = await mapOfFolder(page, root, 'tools');
  await expect
    .poll(async () => {
      const room = await geometry(view);
      return room.cardInside && room.boxInside && room.boxAbove;
    })
    .toBe(true);
  console.log(`normal pane: ${JSON.stringify(await geometry(view))}`);
  await close();
});

test('a folder the project excludes: a reference into it is a group of its own, and the Help lists the exclusion', async ({
  page,
}) => {
  const root = join(mkdtempSync(join(tmpdir(), 'aae-folder-outside-')), 'project');
  writeTree(root, {
    'AGENTS.md': '# Project\n[Plan](docs/plan.md)\n',
    'agent-architecture.json': JSON.stringify({ scope: { version: 2, exclude: ['archive'] } }),
    'docs/plan.md': '# Plan\n[Old](../archive/old.md)\n[Gone](../archive/gone.md)\n',
    'archive/old.md': '# Old\n',
  });
  const close = await openOnly(page, [root]);
  const view = await mapOfFolder(page, root, 'docs');
  const box = view.locator('.react-flow__node-outside');
  await expect(box.locator('.outside-group[data-kind="excluded"] .outside-kind')).toHaveText(
    'In excluded folder · 1',
  );
  await expect(box.locator('.outside-group[data-kind="missing"] .outside-kind')).toHaveText(
    'Missing · 1',
  );
  await expect(box.locator('.outside-group[data-kind="unread"]')).toHaveCount(0);
  await runMenuAction(page, 'More', 'Help');
  const limits = page.getByRole('dialog').locator('details', { hasText: 'Scan limits' });
  await limits.locator('summary').click();
  await expect(limits.locator('.help-exclusions')).toHaveText(
    'Excluded folders in project: archive.',
  );
  await close();
});
