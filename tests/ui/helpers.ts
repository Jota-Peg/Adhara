import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { runMoreAction } from './more-menu';

export function ownServerEnv(state: string, home = join(process.env.AAE_UI_RUN_DIR!, 'home')) {
  const lists = join(process.env.AAE_UI_RUN_DIR!, 'state', 'protected-paths.txt');
  if (existsSync(lists)) appendFileSync(join(state, 'protected-paths.txt'), readFileSync(lists));
  return { ...process.env, HOME: home };
}

export const TOUR_SEEN = { name: 'aae-tour', value: 'seen' };

export const newProfile = async (
  { baseURL }: { baseURL: string | undefined },
  use: (state: {
    cookies: [];
    origins: { origin: string; localStorage: { name: string; value: string }[] }[];
  }) => Promise<void>,
) => await use({ cookies: [], origins: [{ origin: baseURL!, localStorage: [TOUR_SEEN] }] });

export function contrast(a: string, b: string) {
  const luminance = (color: string) =>
    color
      .match(/[\d.]+/g)!
      .slice(0, 3)
      .map(Number)
      .map((value) => value / 255)
      .map((value) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4))
      .reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0);
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

export const ALERT_ICONS = [
  'triangle-alert',
  'circle-alert',
  'octagon-alert',
  'shield-alert',
  'info',
  'badge-alert',
  'badge-info',
  'message-square-warning',
  'message-circle-warning',
  'file-exclamation-point',
  'circle-x',
  'ban',
  'octagon-x',
  'shield-x',
  'circle-check',
  'circle-check-big',
  'loader',
  'loader-circle',
  'loader-pinwheel',
]
  .map((name) => `svg.lucide-${name}`)
  .join(', ');

export async function toneColor(page: Page, tone: 'problem' | 'warning' | 'info') {
  return await page.evaluate((name) => {
    const probe = document.createElement('span');
    probe.style.color = `var(--tone-${name})`;
    document.body.append(probe);
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  }, tone);
}

export const colorOf = (locator: Locator) =>
  locator.evaluate((element) => getComputedStyle(element).color);

export async function expectAuditLineColours(page: Page, label = '') {
  const tones = {
    problem: await toneColor(page, 'problem'),
    warning: await toneColor(page, 'warning'),
    info: await toneColor(page, 'info'),
  };
  const normal = await colorOf(page.locator('.audit-observations'));
  const lines = await page.locator('.audit-observations .audit-line:not(.signal)').all();
  for (const line of lines) {
    const tone = ((await line.getAttribute('class'))!.match(/tone-(problem|warning|info)/) ??
      [])[1] as keyof typeof tones | undefined;
    expect(tone, `${label} tone class`).toBeDefined();
    for (const target of await line.locator('.file-observation-target').all())
      expect(await colorOf(target), `${label} target (${tone})`).toBe(
        tone === 'info' ? normal : tones[tone!],
      );
    for (const text of await line.locator('.file-observation-text').all())
      expect(await colorOf(text), `${label} fact (${tone})`).toBe(tones[tone!]);
    for (const note of await line.locator('.file-observation-type').all())
      expect(await colorOf(note), `${label} type or note (${tone})`).toBe(tones.info);
  }
  return lines.length;
}

export async function readable(locator: Locator) {
  const colors = await locator.evaluate((element) => {
    let node: Element | null = element,
      background = 'rgba(0, 0, 0, 0)';
    while (node && /rgba\(.*, 0\)$|transparent/.test(background)) {
      background = getComputedStyle(node).backgroundColor;
      node = node.parentElement;
    }
    return { color: getComputedStyle(element).color, background };
  });
  return contrast(colors.color, colors.background);
}

export async function inBothThemes(page: Page, selectors: string[], name: string) {
  for (const [theme, next] of [
    ['dark', 'claro'],
    ['light', 'escuro'],
  ]) {
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    for (const selector of selectors)
      expect(
        await readable(page.locator(selector).first()),
        `${selector} (${theme})`,
      ).toBeGreaterThanOrEqual(4.5);
    await page
      .locator('.tool-panel')
      .screenshot({ path: test.info().outputPath(`${name}-${theme}.png`) });
    await runMoreAction(page, `Ativar tema ${next}`);
  }
}

export async function sessionHeaders(page: Page) {
  const { token } = await (await page.request.get('/api/session')).json();
  return { 'X-AAE-Token': token };
}

export async function closeAllProjects(page: Page, headers: Record<string, string>) {
  for (const old of (await (await page.request.get('/api/workspace', { headers })).json()).roots)
    await page.request.post('/api/close', { headers, data: { path: old.path } });
}

export async function openOnly(page: Page, roots: string[]) {
  const headers = await sessionHeaders(page);
  await closeAllProjects(page, headers);
  for (const path of roots)
    expect((await page.request.post('/api/open', { headers, data: { path } })).status()).toBe(200);
  return async () => {
    for (const path of roots) await page.request.post('/api/close', { headers, data: { path } });
  };
}

export async function openOnlyWithWorkspace(page: Page, root: string) {
  const headers = await sessionHeaders(page);
  const workspace = async () =>
    await (await page.request.get('/api/workspace', { headers })).json();
  for (const old of (await workspace()).roots)
    await page.request.post('/api/close', { headers, data: { path: old.path } });
  expect((await page.request.post('/api/open', { headers, data: { path: root } })).status()).toBe(
    200,
  );
  return workspace;
}

export async function selectFile(page: Page, path: string) {
  await page.keyboard.press('Control+k');
  await page.getByLabel('Buscar arquivos').fill(path.split('/').slice(-2).join('/'));
  const result = page
    .locator('.search-results button', { hasText: path.split('/').at(-1)! })
    .first();
  await result.click();
  await expect(page.locator('.breadcrumbs [aria-current="location"]')).toHaveText(
    path.split('/').at(-1)!,
  );
  await result.click();
  await expect(page.locator('.inspector .inspector-head h2')).toHaveAttribute('title', path);
  await page.getByLabel('Limpar busca').click();
}

export async function enterProject(page: Page, name?: string) {
  const rows = page.locator('.home-row.is-folder');
  const escaped = name?.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const row = escaped
    ? rows.filter({
        has: page.locator('.structure-open > span', { hasText: new RegExp(`^${escaped}$`) }),
      })
    : rows.first();
  await row.locator('.structure-open').click();
  await expect(page.locator('.home-list')).toHaveCount(0);
}

export async function showMap(page: Page) {
  const button = page.locator('#top-view-mode').getByRole('button', { name: /^Mapa de / });
  await button.click();
  await expect(button).toHaveAttribute('aria-pressed', 'true');
}

export async function clickMarked(page: Page) {
  const file = page.locator('.folder-map .file-tile.item-tile.focused').first();
  await expect(file).toBeVisible();
  await file.click();
}

export async function showFileMap(page: Page) {
  await showMap(page);
  await expect(page.locator('.map-workspace .react-flow__node').first()).toBeVisible();
  if (await page.locator('.folder-map .file-tile.item-tile.focused').count())
    await clickMarked(page);
  await expect(page.locator('.folder-map')).toHaveCount(0);
}

export async function openObservations(page: Page) {
  const count = page.locator('.inspector .observations-open');
  if ((await count.getAttribute('aria-expanded')) !== 'true') await count.click();
  const list = page.locator('.inspector .observations-popover');
  await expect(list).toBeVisible();
  return list;
}

export async function fileFacts(page: Page) {
  await page.locator('.inspector .inspector-more').click();
  const menu = page.locator('#inspector-file-menu');
  await expect(menu).toBeVisible();
  const facts = (await menu.locator('.menu-info').allInnerTexts()).map((text) => text.trim());
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  return facts;
}

export async function setAs(page: Page, which: 'A' | 'B') {
  await page.locator('.inspector .inspector-more').click();
  await page
    .getByRole('menuitem', {
      name: which === 'A' ? 'Traçar a partir daqui' : 'Traçar até aqui',
      exact: true,
    })
    .click();
}

export function writeTree(root: string, files: Record<string, string>) {
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(join(root, name, '..'), { recursive: true });
    writeFileSync(join(root, name), text);
  }
}

export const summaryTool = (page: Page) => page.locator('[data-tour="status"]');
export const partialStatus = (page: Page) => page.locator('.status-bar .status-partial');
export const summaryContent = (page: Page) => page.locator('.summary-content');

export async function openSummary(page: Page, tab: 'scan' | 'references' = 'scan') {
  const content = summaryContent(page);
  if (!(await content.isVisible())) await summaryTool(page).click();
  await expect(content).toBeVisible();
  await content.locator(`[role="tab"][data-tab="${tab}"]`).click();
  await expect(content.locator(`[role="tabpanel"][data-tab="${tab}"]`)).toBeVisible();
  return content;
}

export async function closeSummary(page: Page) {
  if (await summaryContent(page).isVisible()) await summaryTool(page).click();
  await expect(summaryContent(page)).toHaveCount(0);
}

export const summaryRow = (page: Page, key: string) =>
  page.locator(`.summary-content [data-row="${key}"]`);
export const summaryTotal = (page: Page, block: string) =>
  page.locator(`.summary-content [data-block="${block}"] .summary-heading [data-number]`);

export async function clickSummary(page: Page, tab: 'scan' | 'references', key: string) {
  await openSummary(page, tab);
  await summaryRow(page, key).getByRole('button').first().click();
}

export async function expectSummaryRow(
  page: Page,
  tab: 'scan' | 'references',
  key: string,
  number: string | RegExp,
) {
  await openSummary(page, tab);
  await expect(summaryRow(page, key).locator('.summary-number')).toHaveText(number);
  await closeSummary(page);
}

export async function folderSummary(page: Page) {
  await openSummary(page, 'references');
  const block = page.locator('.summary-content [data-block="folder-references"]');
  await expect(block).toBeVisible();
  const text = async (locator: Locator) => (await locator.textContent())!.trim();
  const number = (key: string) => text(block.locator(`[data-row="${key}"] > .summary-number`));
  const facts = {
    title: await text(block.locator('.summary-heading > span').first()),
    items: await number('items'),
    kinds: await text(block.locator('[data-row="items"] > .summary-detail')),
    written: await number('written-here'),
    between: await number('between'),
    inside: await number('inside'),
    leave: await number('leave'),
    arrive: await number('arrive'),
  };
  await closeSummary(page);
  return facts;
}

export async function scanCounts(page: Page) {
  await openSummary(page, 'scan');
  const number = async (locator: Locator) =>
    (await locator.count()) ? Number((await locator.textContent())!.replace(/\D/g, '')) : 0;
  const counts = {
    listed: await number(summaryTotal(page, 'files')),
    read: await number(summaryRow(page, 'read').locator('.summary-number')),
    other: await number(summaryRow(page, 'other').locator('.summary-number')),
    limit: await number(summaryRow(page, 'limit').locator('.summary-number')),
  };
  await closeSummary(page);
  return counts;
}

export async function scanDone(page: Page) {
  await expect(page.locator('.status-bar')).not.toContainText('Lendo arquivos…');
}

export async function expectSummaryProjects(page: Page, count: number) {
  await openSummary(page, 'scan');
  const select = page.getByRole('combobox', { name: 'Projeto do resumo' });
  if (count > 1) await expect(select.locator('option')).toHaveCount(count + 1);
  else await expect(select).toHaveCount(0);
  await closeSummary(page);
}
