import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { enterProject, openOnly, writeTree } from './helpers';

const LEAST = 36 + 31 + 3 * 30 + 31;
const LEAST_LOW = 30 + 25 + 3 * 24 + 24;

function fixture() {
  const base = mkdtempSync(join(tmpdir(), 'aae-views-room-'));
  const files: Record<string, string> = {};
  for (const name of ['um', 'dois']) {
    files[`${name}/AGENTS.md`] =
      `# ${name}\n` + ['a', 'b', 'c', 'd', 'e'].map((f) => `[${f}](${f}.md)\n`).join('');
    for (const f of ['a', 'b', 'c', 'd', 'e']) files[`${name}/${f}.md`] = `# ${f}\n`;
  }
  for (let i = 0; i < 12; i++) files[`um/soltos/s-${String(i).padStart(2, '0')}.md`] = '# s\n';
  writeTree(base, files);
  return { um: join(base, 'um'), dois: join(base, 'dois') };
}

async function measure(page: Page) {
  return page.evaluate(() => {
    const box = (element: Element | null) => {
      if (!element) return null;
      const r = element.getBoundingClientRect();
      return { top: Math.round(r.top), bottom: Math.round(r.bottom), height: Math.round(r.height) };
    };
    const centre = document.querySelector<HTMLElement>('.map-workspace')!;
    const view = centre.querySelector<HTMLElement>('.scope-pane')!;
    const r = view.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + 40, r.top + 10);
    return {
      centre: { ...box(centre)!, scroll: centre.scrollHeight - centre.clientHeight },
      view: { ...box(view)!, onTop: !!hit && view.contains(hit) },
      panes: centre.children.length,
      panel: box(document.querySelector('.tool-panel')),
      main: box(document.querySelector('.main-pane'))!,
    };
  });
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem('aae-layout'))
      localStorage.setItem('aae-layout', JSON.stringify({ inspector: false, bottom: false }));
  });
});

test('the view keeps its least height: the bottom panel gives way, also in a low window', async ({
  page,
}) => {
  const paths = fixture();
  await page.setViewportSize({ width: 1512, height: 671 });
  const close = await openOnly(page, [paths.um, paths.dois]);
  await page.goto('/');
  await enterProject(page, 'um');
  let drawn = await measure(page);
  expect(drawn.panes).toBe(1);
  expect(drawn.view.height).toBeGreaterThan(LEAST + 50);

  await page.locator('.dock-tools').getByRole('button', { name: 'Auditoria', exact: true }).click();
  await expect(page.locator('.tool-panel')).toBeVisible();
  drawn = await measure(page);
  expect(drawn.view.height).toBeGreaterThanOrEqual(LEAST);
  expect(drawn.view.onTop).toBe(true);
  expect(drawn.centre.scroll).toBeLessThanOrEqual(0);
  expect(drawn.panel!.top).toBeGreaterThanOrEqual(drawn.centre.bottom);

  const divider = page.getByRole('separator', { name: 'Altura do painel inferior' });
  await divider.focus();
  await page.keyboard.press('End');
  await expect.poll(async () => (await measure(page)).view.height).toBeLessThan(LEAST + 8);
  drawn = await measure(page);
  expect(drawn.view.height).toBeGreaterThanOrEqual(LEAST);
  expect(drawn.view.onTop).toBe(true);
  expect(drawn.centre.scroll).toBeLessThanOrEqual(0);
  expect(drawn.panel!.top).toBeGreaterThanOrEqual(drawn.centre.bottom);
  await page.setViewportSize({ width: 1512, height: 480 });
  await expect
    .poll(async () => (await measure(page)).view.height)
    .toBeGreaterThanOrEqual(LEAST_LOW);
  drawn = await measure(page);
  expect(drawn.view.onTop).toBe(true);
  expect(drawn.centre.scroll).toBeLessThanOrEqual(0);
  expect(drawn.panel!.top).toBeGreaterThanOrEqual(drawn.centre.bottom);
  await page.screenshot({ path: test.info().outputPath('low-window-audit.png') });
  await close();
});

test('749×396 with the inspector and the Audit: the view keeps its least height', async ({
  page,
}) => {
  const paths = fixture();
  await page.setViewportSize({ width: 749, height: 396 });
  const close = await openOnly(page, [paths.um, paths.dois]);
  await page.goto('/');
  await enterProject(page, 'um');
  const um = page.locator('.scope-pane');
  await um.locator('.structure-row', { hasText: 'a.md' }).click();
  await um.locator('.structure-row', { hasText: 'a.md' }).click();
  await expect(page.locator('.inspector h2')).toHaveText('a.md');
  await page.locator('.dock-tools').getByRole('button', { name: 'Auditoria', exact: true }).click();
  await expect(page.locator('.tool-panel')).toBeVisible();
  const drawn = await measure(page);
  expect(drawn.panes).toBe(1);
  expect(drawn.view.height).toBeGreaterThanOrEqual(LEAST_LOW);
  expect(drawn.view.onTop).toBe(true);
  expect(drawn.centre.scroll).toBeLessThanOrEqual(0);
  await page.screenshot({ path: test.info().outputPath('compact-inspector.png') });
  await close();
});

test('a folder map without arrows at the least height of a view: its sentence and its first cards stay in the map area', async ({
  page,
}) => {
  const paths = fixture();
  await page.setViewportSize({ width: 1512, height: 671 });
  const close = await openOnly(page, [paths.um, paths.dois]);
  await page.goto('/');
  await enterProject(page, 'um');
  const um = page.locator('.scope-pane');
  await um.locator('.structure-open', { hasText: /^soltos$/ }).click();
  await page.getByRole('button', { name: 'Mapa de um', exact: true }).click();
  await page.locator('.dock-tools').getByRole('button', { name: 'Auditoria', exact: true }).click();
  await page.setViewportSize({ width: 1512, height: 480 });
  await expect(um.locator('.react-flow__node-file')).toHaveCount(12);
  await expect(um.locator('.folder-lane')).toHaveText(
    'Nenhuma referência entre os itens desta pasta.',
  );
  await expect(um.locator('.folder-strip')).toHaveCount(0);
  await expect
    .poll(() =>
      um.evaluate((view) => {
        const area = view.querySelector('.map-area')!.getBoundingClientRect();
        const sentence = view.querySelector('.folder-lane')!.getBoundingClientRect();
        const card = view.querySelector('.react-flow__node-file')!.getBoundingClientRect();
        return (
          sentence.top >= area.top &&
          sentence.bottom <= area.bottom + 0.5 &&
          card.top >= area.top &&
          card.top < area.bottom
        );
      }),
    )
    .toBe(true);
  expect(await um.evaluate((view) => view.getBoundingClientRect().height)).toBeGreaterThanOrEqual(
    LEAST_LOW,
  );
  await close();
});
