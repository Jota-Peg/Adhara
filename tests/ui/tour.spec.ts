import { expect, test } from '@playwright/test';
import type { Browser, Page } from '@playwright/test';
import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { placeCard } from '../../src/Tour';
import {
  ALERT_ICONS,
  contrast,
  enterProject,
  openOnly,
  sessionHeaders,
  writeTree,
} from './helpers';
import { menuButton, runMenuAction } from './more-menu';

test.use({ storageState: { cookies: [], origins: [] } });

const TEXTS = {
  en: {
    'view-mode':
      'Structure lists folders and files. On the Map, select a file card to focus on its links. Context shows what each agent loads.',
    tools:
      'Trace: a path between two files. Audit: the observations. Compare scans: changes since the saved scan. Map filters: choose which files to show.',
    status: 'Open Summary to see how many files Adhara read and how many references it found.',
    more: 'Open More for panels, Quick tour and Help. Theme and language are also in the top bar.',
  },
  pt: {
    'view-mode':
      'A Estrutura lista pastas e arquivos. No Mapa, clique no cartão de um arquivo para focar nos links dele. O Contexto mostra o que cada agente carrega.',
    tools:
      'Caminho: entre dois arquivos. Auditoria: as observações. Comparar leituras: o que mudou desde a leitura salva. Filtros do mapa: escolha quais arquivos mostrar.',
    status: 'Abra o Resumo para ver quantos arquivos o Adhara leu e quantas referências encontrou.',
    more: 'Abra Mais para ver os painéis, o Tour rápido e a Ajuda. Tema e idioma também ficam na barra superior.',
  },
} as const;
type Step = keyof (typeof TEXTS)['en'];

async function expected(page: Page, lang: 'en' | 'pt' = 'en', absent: Step[] = []) {
  const status = await page.locator('[data-tour="status"]').first().isVisible();
  return (['view-mode', 'tools', 'status', 'more'] as const)
    .filter((id) => (id !== 'status' || status) && !absent.includes(id))
    .map((id) => [id, TEXTS[lang][id]] as const);
}

function project(name = 'tour') {
  const root = join(mkdtempSync(join(tmpdir(), 'aae-tour-')), name);
  writeTree(root, {
    'AGENTS.md': '# Agent\n\n[Guide](docs/guide.md)\n[Notes](notes.md)\n',
    'CLAUDE.md': '# Claude\n\n@AGENTS.md\n',
    'docs/guide.md': '# Guide\n',
    'notes.md': '# Notes\n',
  });
  return root;
}

const card = (page: Page) => page.locator('.tour-card');
const primary = (page: Page) => card(page).locator('button.primary');
const stored = (page: Page) => page.evaluate(() => localStorage.getItem('aae-tour'));
const settle = (page: Page) => page.waitForTimeout(700);

async function enter(page: Page, root: string) {
  const close = await openOnly(page, [root]);
  await page.goto('/');
  await enterProject(page);
  return close;
}

async function layout(page: Page) {
  return await page.evaluate(() => {
    const box = (element: Element | null) => {
      if (!element) return null;
      const { left, top, right, bottom } = element.getBoundingClientRect();
      return { left, top, right, bottom };
    };
    const tour = document.querySelector<HTMLElement>('.tour-card')!;
    const anchor = [...document.querySelectorAll(`[data-tour="${tour.dataset.step}"]`)].find(
      (element) => {
        const rect = element.getBoundingClientRect();
        return rect.width > 0 && !element.closest('[hidden]');
      },
    )!;
    return {
      step: tour.dataset.step,
      card: box(tour)!,
      anchor: box(anchor)!,
      columns: box(document.querySelector('.structure-view .structure-columns')),
      cutout: box(document.querySelector('.tour-cutout')),
      width: innerWidth,
      height: innerHeight,
      scroll: document.documentElement.scrollWidth > innerWidth,
      buttons: [...tour.querySelectorAll('button')].map((b) => b.getBoundingClientRect().height),
    };
  });
}
type Box = { left: number; top: number; right: number; bottom: number };
const crosses = (a: Box, b: Box) =>
  !(a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom);

async function expectPlaced(page: Page, context: string) {
  const at = await layout(page);
  const where = `${context}, ${at.step}: ${JSON.stringify(at)}`;
  expect(crosses(at.card, at.anchor), where).toBe(false);
  if (at.step === 'view-mode') {
    if (at.columns && at.columns.bottom + 16 + at.card.bottom - at.card.top <= at.height)
      expect(at.card.top, where).toBeGreaterThanOrEqual(at.columns.bottom);
  }
  expect(at.cutout, where).not.toBeNull();
  expect(crosses(at.card, at.cutout!), where).toBe(false);
  expect(at.card.left, where).toBeGreaterThanOrEqual(0);
  expect(at.card.top, where).toBeGreaterThanOrEqual(0);
  expect(at.card.right, where).toBeLessThanOrEqual(at.width);
  expect(at.card.bottom, where).toBeLessThanOrEqual(at.height);
  expect(at.scroll, where).toBe(false);
  for (const height of at.buttons) expect(height, where).toBeGreaterThanOrEqual(24);
  return at;
}

async function expectStep(page: Page, id: string, text: string, step: number, total: number) {
  await expect(card(page)).toHaveAttribute('data-step', id);
  await expect(card(page).locator('p')).toHaveText(text);
  await expect(card(page).locator('.tour-count')).toHaveText(
    new RegExp(`^${step} (of|de) ${total}$`),
  );
}

const onStep = (page: Page, steps: (readonly [string, string])[], index: number) =>
  expectStep(page, ...steps[index], index + 1, steps.length);

async function quickTour(page: Page) {
  await runMenuAction(page, 'More', 'Quick tour');
  await expect(card(page)).toBeVisible();
}

const focusPlace = (page: Page) =>
  page.evaluate(() => {
    const active = document.activeElement;
    if (!active || active === document.body) return 'body';
    return active.closest('.main-pane')
      ? 'view'
      : (active.getAttribute('aria-label') ?? active.tagName);
  });

const inertParts = (page: Page) =>
  page.evaluate(() => {
    const parts = [...document.querySelectorAll('.app-shell > *')].filter(
      (element) => !element.matches('.tour-card, .tour-shade'),
    );
    return {
      inert: parts.filter((element) => element.hasAttribute('inert')).length,
      free: parts.filter((element) => !element.hasAttribute('inert')).length,
    };
  });

async function enterDuringScan(page: Page) {
  await page.evaluate(() => localStorage.removeItem('aae-tour'));
  await page.reload();
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/api/refresh', async (route) => {
    await held;
    await route.continue();
  });
  const rescan = page.getByRole('button', { name: 'Rescan projects' });
  await rescan.click();
  await expect(rescan).toBeDisabled();
  await enterProject(page);
  return async () => {
    release();
    await expect(rescan).toBeEnabled();
    await page.unroute('**/api/refresh');
  };
}

test('placeCard: below a control at the top, above one at the foot, right edges in the right half, 8 px from the sides', () => {
  const view = { width: 1000, height: 600 };
  const size = { width: 264, height: 90 };
  const at = (left: number, top: number, width = 30, height = 30) => ({
    left,
    top,
    right: left + width,
    bottom: top + height,
  });
  expect(placeCard(at(40, 5), size, view)).toEqual({ left: 40, top: 43, side: 'below' });
  expect(placeCard(at(40, 565), size, view)).toEqual({ left: 40, top: 467, side: 'above' });
  expect(placeCard(at(40, 280), size, view).side).toBe('below');
  expect(placeCard(at(40, 300), size, view).side).toBe('above');
  expect(placeCard(at(40, 100), size, { width: 1000, height: 150 })).toEqual({
    left: 40,
    top: 2,
    side: 'above',
  });
  expect(placeCard(at(900, 5, 80), size, view)).toEqual({ left: 716, top: 43, side: 'below' });
  expect(placeCard(at(2, 5), size, view).left).toBe(8);
  expect(placeCard(at(995, 5, 4), size, view).left).toBe(1000 - 264 - 8);
});

test('first use, with a server of its own: nothing on an empty Home; after Add folder, step 1 with the focus on Next, and the key written only when the tour ends', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const base = mkdtempSync(join(tmpdir(), 'aae-tour-server-'));
  const state = join(base, 'state');
  const home = join(base, 'home');
  mkdirSync(state);
  mkdirSync(home);
  const lists = join(process.env.AAE_UI_RUN_DIR ?? '', 'state', 'protected-paths.txt');
  if (existsSync(lists)) copyFileSync(lists, join(state, 'protected-paths.txt'));
  const root = project('first');
  const server = await startServer(state, home);
  try {
    await page.goto(server.url);
    await expect(page.locator('.welcome-actions button.primary')).toHaveText('Add folder');
    await settle(page);
    await expect(card(page)).toHaveCount(0);
    expect(await stored(page)).toBeNull();
    await page.locator('.welcome-actions button.primary').click();
    await page.getByLabel('Folder path').fill(root);
    await page.getByRole('button', { name: 'Open this folder' }).click();
    await expect(card(page)).toBeVisible();
    await onStep(page, await expected(page), 0);
    await expect(primary(page)).toBeFocused();
    expect(await stored(page)).toBeNull();
    await card(page).getByRole('button', { name: 'Skip' }).click();
    expect(await stored(page)).toBe('seen');
  } finally {
    await stopServer(server.child);
  }
  expect(errors).toEqual([]);
});

test('the steps: in the order of the window, the cutout on each control, Previous, Skip and Done where they belong; the card is a modal dialog', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const close = await enter(page, project());
  await expect(card(page)).toBeVisible();
  expect(await stored(page)).toBeNull();
  const steps = await expected(page);
  await expect(card(page)).toHaveAttribute('role', 'dialog');
  await expect(card(page)).toHaveAttribute('aria-modal', 'true');
  await expect(card(page)).toHaveAccessibleName('Quick tour');
  await expect(card(page)).toHaveAccessibleDescription(
    `${TEXTS.en['view-mode']} 1 of ${steps.length}`,
  );
  await expect(page.locator('.tour-shade')).toHaveCount(5);
  await expect(page.locator('.tour-shade:not([aria-hidden="true"])')).toHaveCount(0);
  for (const index of steps.keys()) {
    await onStep(page, steps, index);
    await expect(primary(page)).toBeFocused();
    const at = await expectPlaced(page, '1536×960');
    const cutout = {
      left: Math.max(1, at.anchor.left - 3),
      top: Math.max(1, at.anchor.top - 3),
      right: Math.min(at.width - 1, at.anchor.right + 3),
      bottom: Math.min(at.height - 1, at.anchor.bottom + 3),
    };
    for (const side of ['left', 'top', 'right', 'bottom'] as const)
      expect(Math.abs(at.cutout![side] - cutout[side]), side).toBeLessThanOrEqual(1);
    await expect(card(page).getByRole('button', { name: 'Previous' })).toHaveCount(index ? 1 : 0);
    const last = index === steps.length - 1;
    await expect(card(page).getByRole('button', { name: 'Skip' })).toHaveCount(last ? 0 : 1);
    await expect(primary(page)).toHaveText(last ? 'Done' : 'Next');
    await expect(card(page).locator(ALERT_ICONS)).toHaveCount(0);
    const type = await card(page).evaluate((element) =>
      [...element.querySelectorAll('p, b, span, button')].map((node) => {
        const style = getComputedStyle(node);
        return `${style.fontSize} ${style.fontWeight}`;
      }),
    );
    for (const item of type) expect(item).toMatch(/^(11|12)px (400|600)$/);
    await primary(page).click();
  }
  await expect(card(page)).toHaveCount(0);
  await expect(page.locator('.tour-shade')).toHaveCount(0);
  expect(await stored(page)).toBe('seen');
  expect(errors).toEqual([]);
  await close();
});

test('every name in bold on a card is a control of the window today: the tools, the tabs of the Summary and the items of More, in English and Portuguese', async ({
  page,
}) => {
  const close = await openOnly(page, [project()]);
  for (const [lang, more, summary] of [
    ['en', 'More', 'Summary'],
    ['pt', 'Mais', 'Resumo'],
  ] as const) {
    await page.goto('/');
    await page.evaluate((value) => {
      localStorage.removeItem('aae-tour');
      localStorage.setItem('aae-lang', value);
    }, lang);
    await page.reload();
    await enterProject(page);
    await expect(card(page)).toBeVisible();
    const named: string[] = [];
    for (const _ of await expected(page, lang)) {
      named.push(...(await card(page).locator('p b').allTextContents()));
      await primary(page).click();
    }
    await expect(card(page)).toHaveCount(0);
    expect(named.length, lang).toBeGreaterThan(8);
    await page.locator('.app-header').getByRole('button', { name: summary }).first().click();
    const tabs = await page.locator('[role="tab"][data-tab]').allTextContents();
    await page.keyboard.press('Escape');
    await page.locator('.app-header').getByRole('button', { name: more, exact: true }).click();
    const items = await page.getByRole('menuitem').allTextContents();
    await page.keyboard.press('Escape');
    const buttons = await page
      .locator('button:visible')
      .evaluateAll((list) =>
        list.map((button) => button.getAttribute('aria-label') || button.textContent?.trim() || ''),
      );
    const controls = [...buttons, ...tabs, ...items].map((text) => text.replace(/\s+/g, ' '));
    for (const name of named)
      expect(
        controls.some(
          (text) => text.startsWith(name) && !/^[\p{L}]/u.test(text.slice(name.length)),
        ),
        `${lang}: ${name}`,
      ).toBe(true);
  }
  await close();
});

test('the card never covers its control: 1512×671 at 1.25 and 749×396, in English and Portuguese, both themes', async ({
  browser,
  baseURL,
}) => {
  const root = project();
  for (const [viewport, deviceScaleFactor] of [
    [{ width: 1512, height: 671 }, 1.25],
    [{ width: 749, height: 396 }, 1],
  ] as const)
    for (const lang of ['en', 'pt'] as const)
      for (const theme of ['dark', 'light']) {
        const page = await newPage(browser, baseURL!, { viewport, deviceScaleFactor }, [
          { name: 'aae-lang', value: lang },
          { name: 'aae-theme', value: theme },
        ]);
        const close = await enter(page, root);
        await expect(card(page)).toBeVisible();
        const steps = await expected(page, lang);
        const size = `${viewport.width}×${viewport.height} ${lang} ${theme}`;
        for (const index of steps.keys()) {
          await onStep(page, steps, index);
          await expectPlaced(page, size);
          await page.screenshot({
            path: test
              .info()
              .outputPath(`tour-${viewport.width}-${lang}-${theme}-${index + 1}.png`),
          });
          await primary(page).click();
        }
        await expect(card(page)).toHaveCount(0);
        await close();
        await page.context().close();
      }
});

test('Done, Skip and Esc count as seen: the tour does not come back, the focus goes to the view; a reload in the middle brings it back on the next load; a stored key of any value keeps it away', async ({
  page,
}) => {
  const close = await openOnly(page, [project()]);
  const endings: [string, () => Promise<void>][] = [
    [
      'Done',
      async () => {
        for (const _ of await expected(page)) await primary(page).click();
        await expect(card(page)).toHaveCount(0);
      },
    ],
    ['Skip', () => card(page).getByRole('button', { name: 'Skip' }).click()],
    ['Esc', () => page.keyboard.press('Escape')],
    [
      'Esc with the focus on the body',
      async () => {
        await page.evaluate(() => (document.activeElement as HTMLElement).blur());
        await page.keyboard.press('Escape');
      },
    ],
  ];
  await page.goto('/');
  for (const [name, ending] of endings) {
    await page.evaluate(() => localStorage.removeItem('aae-tour'));
    await page.reload();
    await enterProject(page);
    await expect(card(page), name).toBeVisible();
    await ending();
    await expect(card(page), name).toHaveCount(0);
    if (!name.startsWith('reload')) expect(await focusPlace(page), name).toBe('view');
    await page.reload();
    await enterProject(page);
    await settle(page);
    await expect(card(page), name).toHaveCount(0);
    expect(await stored(page), name).toBe('seen');
  }
  await page.evaluate(() => localStorage.removeItem('aae-tour'));
  await page.reload();
  await enterProject(page);
  await expect(card(page)).toBeVisible();
  await primary(page).click();
  await expect(card(page)).toHaveAttribute('data-step', 'tools');
  await page.reload();
  expect(await stored(page)).toBeNull();
  await enterProject(page);
  await expect(card(page)).toBeVisible();
  await expect(card(page)).toHaveAttribute('data-step', 'view-mode');
  await card(page).getByRole('button', { name: 'Skip' }).click();
  expect(await stored(page)).toBe('seen');
  await page.evaluate(() => localStorage.setItem('aae-tour', 'anything'));
  await page.reload();
  await enterProject(page);
  await settle(page);
  await expect(card(page)).toHaveCount(0);
  await close();
});

test('Quick tour starts again on step 1 and gives the focus back to More; a dialog opened over the card takes the keys, and Esc closes only it', async ({
  page,
}) => {
  await page.addInitScript(() => localStorage.setItem('aae-tour', 'seen'));
  const close = await enter(page, project());
  await settle(page);
  await expect(card(page)).toHaveCount(0);
  const steps = await expected(page);
  await quickTour(page);
  await onStep(page, steps, 0);
  await expect(primary(page)).toBeFocused();
  await primary(page).click();
  await expect(primary(page)).toBeFocused();
  await card(page).getByRole('button', { name: 'Previous' }).click();
  await onStep(page, steps, 0);
  await expect(primary(page)).toBeFocused();
  await page.keyboard.press('Enter');
  await onStep(page, steps, 1);
  await page.keyboard.press('Escape');
  await expect(card(page)).toHaveCount(0);
  await expect(page.locator('.tour-shade')).toHaveCount(0);
  await expect(menuButton(page, 'More')).toBeFocused();
  expect(await stored(page)).toBe('seen');

  await quickTour(page);
  await expect(card(page)).toHaveCount(1);
  for (let step = 1; step < steps.length; step++) await primary(page).click();
  await onStep(page, steps, steps.length - 1);
  const centre = async () =>
    await card(page).evaluate((element) => {
      const { left, top, width, height } = element.getBoundingClientRect();
      const hit = document.elementFromPoint(left + width / 2, top + height / 2);
      return hit?.closest('.modal-shade, .tour-card')?.className;
    });
  await page.keyboard.press('Control+o');
  await expect(page.locator('.modal-shade')).toBeVisible();
  expect(await centre()).toBe('modal-shade');
  await page.keyboard.press('Tab');
  expect(await page.evaluate(() => !!document.activeElement?.closest('.modal'))).toBe(true);
  await page.keyboard.press('Escape');
  await expect(page.locator('.modal-shade')).toHaveCount(0);
  await onStep(page, steps, steps.length - 1);
  expect(await centre()).toBe('tour-card');
  await expect(primary(page)).toBeFocused();
  await card(page).getByRole('button', { name: 'Done' }).click();
  await expect(card(page)).toHaveCount(0);
  await close();
});

test('in Portuguese and in both themes: the names of the card, its text readable, the window dimmed but for the control', async ({
  browser,
  baseURL,
}) => {
  const root = project();
  for (const theme of ['dark', 'light']) {
    const page = await newPage(
      browser,
      baseURL!,
      { viewport: { width: 1536, height: 960 }, deviceScaleFactor: 1 },
      [
        { name: 'aae-lang', value: 'pt' },
        { name: 'aae-theme', value: theme },
      ],
    );
    const close = await enter(page, root);
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await primary(page).click();
    const steps = await expected(page, 'pt');
    await onStep(page, steps, 1);
    await expect(card(page)).toHaveAccessibleName('Tour rápido');
    await expect(card(page).getByRole('button')).toHaveText(['Pular', 'Anterior', 'Próximo']);
    await expectPlaced(page, `Portuguese ${theme}`);
    const seen = await page.evaluate(() => {
      const opaque = (element: Element | null): string => {
        for (let node = element; node; node = node.parentElement) {
          const colour = getComputedStyle(node).backgroundColor;
          if (!/, 0\)$/.test(colour) && colour !== 'transparent') return colour;
        }
        return 'rgb(255, 255, 255)';
      };
      const tour = document.querySelector('.tour-card')!;
      const control = [...document.querySelectorAll('[data-tour="tools"]')]
        .map((element) => element.getBoundingClientRect())
        .find((rect) => rect.width > 0)!;
      const bar = document.querySelector('.app-header')!.getBoundingClientRect();
      const top = (x: number, y: number) => document.elementFromPoint(x, y)?.className ?? '';
      return {
        text: getComputedStyle(tour.querySelector('p')!).color,
        card: opaque(tour),
        count: getComputedStyle(tour.querySelector('.tour-count')!).color,
        control: top((control.left + control.right) / 2, (control.top + control.bottom) / 2),
        bar: top(bar.right - 4, (bar.top + bar.bottom) / 2),
        cutout: getComputedStyle(document.querySelector('.tour-cutout')!).backgroundColor,
        ring: getComputedStyle(document.querySelector('.tour-cutout')!).boxShadow,
        shade: getComputedStyle(document.querySelector('.tour-shade:not(.tour-cutout)')!)
          .backgroundColor,
      };
    });
    expect(contrast(seen.text, seen.card), theme).toBeGreaterThanOrEqual(4.5);
    expect(contrast(seen.count, seen.card), theme).toBeGreaterThanOrEqual(4.5);
    expect(seen.control, theme).toBe('tour-shade tour-cutout');
    expect(seen.bar, theme).toBe('tour-shade');
    expect(seen.cutout, theme).toBe('rgba(0, 0, 0, 0)');
    expect(seen.ring, theme).toContain('2px inset');
    expect(seen.shade, theme).toMatch(/^rgba\(\d+, \d+, \d+, 0\.\d+\)$/);
    await close();
    await page.context().close();
  }
});

test('the window takes no clicks while the tour is on, the control in the cutout included; Tab stays in the card, and Esc from outside it ends the tour', async ({
  page,
}) => {
  const close = await enter(page, project());
  const steps = await expected(page);
  await onStep(page, steps, 0);
  const map = page.locator('#top-view-mode').getByRole('button', { name: /^Map of / });
  const box = (await map.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(map).toHaveAttribute('aria-pressed', 'false');
  const file = page.locator('.structure-row.is-file .structure-open', { hasText: 'notes.md' });
  const row = (await file.boundingBox())!;
  await page.mouse.click(row.x + 10, row.y + row.height / 2);
  await expect(page.locator('.inspector')).toHaveCount(0);
  await onStep(page, steps, 0);
  await expect(primary(page)).toBeFocused();
  await card(page).locator('p').click();
  expect(await card(page).evaluate((element) => element.contains(document.activeElement))).toBe(
    true,
  );
  await primary(page).focus();
  await page.keyboard.press('Tab');
  await expect(card(page).getByRole('button').first()).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(primary(page)).toBeFocused();
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  await page.keyboard.press('Tab');
  await expect(card(page).getByRole('button').first()).toBeFocused();
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  await page.keyboard.press('Escape');
  await expect(card(page)).toHaveCount(0);
  await expect(page.locator('.tour-shade')).toHaveCount(0);
  await map.click();
  await expect(map).toHaveAttribute('aria-pressed', 'true');
  await close();
});

test('the card follows its control when the window shrinks, and fades in except with reduced motion', async ({
  page,
}) => {
  const close = await enter(page, project());
  await expect(card(page)).toBeVisible();
  expect(await card(page).evaluate((element) => getComputedStyle(element).animationDuration)).toBe(
    '0.12s',
  );
  await page.setViewportSize({ width: 1536, height: 1040 });
  await expect
    .poll(() =>
      page.evaluate(() => document.elementFromPoint(innerWidth - 2, innerHeight - 2)?.className),
    )
    .toBe('tour-shade');
  await expectPlaced(page, 'taller');
  await page.setViewportSize({ width: 749, height: 396 });
  const steps = await expected(page);
  for (const index of steps.keys()) {
    await onStep(page, steps, index);
    await expectPlaced(page, 'after shrinking');
    if (index < steps.length - 1) await primary(page).click();
  }
  await page.setViewportSize({ width: 1536, height: 960 });
  await expectPlaced(page, 'after growing');
  await page.keyboard.press('Escape');
  await expect(card(page)).toHaveCount(0);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await quickTour(page);
  expect(await card(page).evaluate((element) => getComputedStyle(element).animationDuration)).toBe(
    '0s',
  );
  await close();
});

test('Quick tour needs a project on the screen: disabled on Home, with the reason, and a click opens nothing', async ({
  page,
}) => {
  const close = await openOnly(page, [project()]);
  await page.goto('/');
  await expect(page.locator('.home-list')).toBeVisible();
  await settle(page);
  await expect(card(page)).toHaveCount(0);
  await menuButton(page, 'More').click();
  const item = page
    .getByRole('menu', { name: 'More' })
    .getByRole('menuitem', { name: 'Quick tour' });
  await expect(item).toHaveAttribute('aria-disabled', 'true');
  await expect(item).toHaveAttribute('title', 'Available with a project on screen');
  await item.click({ force: true });
  await settle(page);
  await expect(card(page)).toHaveCount(0);
  await close();
});

test('without storage the tour does not start by itself, the app works, and Quick tour opens it', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript(() => {
    Storage.prototype.getItem = () => {
      throw new Error('unavailable');
    };
  });
  const close = await enter(page, project());
  await settle(page);
  await expect(card(page)).toHaveCount(0);
  await quickTour(page);
  await onStep(page, await expected(page), 0);
  expect(errors).toEqual([]);
  await close();
});

test('the automatic start waits for a scan, a dialog, a menu, the focus in a field and the editor to go', async ({
  page,
}) => {
  const root = project();
  const close = await openOnly(page, [root]);
  const headers = await sessionHeaders(page);
  expect((await page.request.post('/api/edit/enable', { headers, data: { root } })).status()).toBe(
    200,
  );
  await page.goto('/');
  const more = menuButton(page, 'More');
  const notes = page.locator('.structure-row.is-file .structure-open', { hasText: 'notes.md' });
  const cases: [string, () => Promise<void>, () => Promise<void>][] = [
    ['scan', async () => {}, async () => {}],
    [
      'dialog',
      async () => {
        await more.dispatchEvent('click');
        await page.getByRole('menuitem', { name: 'Help' }).dispatchEvent('click');
        await expect(page.getByRole('dialog', { name: 'Help' })).toBeVisible();
      },
      async () => {
        await page
          .getByRole('dialog', { name: 'Help' })
          .getByRole('button', { name: 'Close dialog' })
          .dispatchEvent('click');
      },
    ],
    [
      'menu',
      async () => {
        await more.dispatchEvent('click');
        await expect(page.getByRole('menu', { name: 'More' })).toBeVisible();
      },
      async () => {
        await page.evaluate(() =>
          document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })),
        );
        await expect(page.getByRole('menu', { name: 'More' })).toHaveCount(0);
      },
    ],
    [
      'field',
      () => page.locator('#workspace-search').focus(),
      () => page.locator('#workspace-search').blur(),
    ],
    [
      'editor',
      async () => {
        await notes.dispatchEvent('click');
        await page.locator('.inspector .edit-button').dispatchEvent('click');
        await expect(page.locator('.file-editor .editor-text')).toBeVisible();
        await page.locator('.file-editor .editor-text').blur();
      },
      () => page.getByRole('button', { name: 'Close editor' }).dispatchEvent('click'),
    ],
  ];
  for (const [name, open, shut] of cases) {
    const scanEnds = await enterDuringScan(page);
    await open();
    await settle(page);
    await expect(card(page), name).toHaveCount(0);
    await scanEnds();
    await settle(page);
    if (name !== 'scan') {
      await expect(card(page), name).toHaveCount(0);
      expect(await stored(page), name).toBeNull();
      await shut();
    }
    await expect(card(page), name).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(card(page), name).toHaveCount(0);
  }
  await page.request.post('/api/edit/disable', { headers, data: { root } });
  await close();
});

test('a key or a press in the view before the automatic start gives it up until the page loads again, without the key: what is typed all reaches the editor', async ({
  page,
}) => {
  const root = project();
  const close = await openOnly(page, [root]);
  await page.goto('/');
  const scanEnds = await enterDuringScan(page);
  await settle(page);
  await page.locator('.structure-row.is-file .structure-open', { hasText: 'notes.md' }).click();
  await page.locator('.inspector .edit-button').click();
  const allow = page.getByRole('button', { name: 'Allow editing', exact: true });
  await allow.click();
  await expect(allow).toHaveCount(0);
  const text = page.locator('.file-editor .editor-text');
  await text.click();
  await page.keyboard.press('Control+End');
  const before = await text.inputValue();
  const typed = [' Answer in the language of the customer,', ' and never promise a refund.'];
  await page.keyboard.type(typed[0], { delay: 40 });
  await scanEnds();
  await page.keyboard.type(typed[1], { delay: 40 });
  await settle(page);
  await expect(card(page)).toHaveCount(0);
  await expect(text).toBeFocused();
  expect((await text.inputValue()).slice(before.length)).toBe(typed.join(''));
  expect(await stored(page)).toBeNull();
  const later = await page.context().newPage();
  await later.goto('/');
  await enterProject(later);
  await expect(card(later)).toBeVisible();
  expect(await stored(later)).toBeNull();
  await card(later).getByRole('button', { name: 'Skip' }).click();
  expect(await stored(later)).toBe('seen');
  await later.close();
  const headers = await sessionHeaders(page);
  await page.request.post('/api/edit/disable', { headers, data: { root } });
  await close();
});

test('while the tour is on the shortcuts of the window do nothing: Ctrl+B, Ctrl+K, Alt+← and Alt+→ leave the window, the step and the focus as they were; after it they act again', async ({
  page,
}) => {
  await page.addInitScript(() => localStorage.setItem('aae-tour', 'seen'));
  const close = await enter(page, project());
  const window = () =>
    page.evaluate(() => ({
      explorer: document.querySelector('.explorer-toggle')?.getAttribute('aria-pressed'),
      home: !!document.querySelector('.home-list'),
      place: document.querySelector('.breadcrumbs [aria-current="location"]')?.textContent,
      search: document.activeElement?.id === 'workspace-search',
      step: document.querySelector<HTMLElement>('.tour-card')?.dataset.step,
    }));
  await quickTour(page);
  await primary(page).click();
  await expect(primary(page)).toBeFocused();
  const before = await window();
  expect(before).toMatchObject({ home: false, search: false, step: 'tools' });
  for (const key of ['Control+b', 'Control+k', 'Alt+ArrowLeft', 'Alt+ArrowRight']) {
    await page.keyboard.press(key);
    await page.waitForTimeout(400);
    expect(await window(), key).toEqual(before);
    await expect(primary(page), key).toBeFocused();
    expect(await focusPlace(page), key).not.toBe('body');
  }
  await page.keyboard.press('Escape');
  await expect(card(page)).toHaveCount(0);
  expect(await focusPlace(page)).not.toBe('body');
  await page.keyboard.press('Control+b');
  await expect
    .poll(async () => (await window()).explorer)
    .toBe(before.explorer === 'true' ? 'false' : 'true');
  await page.keyboard.press('Alt+ArrowLeft');
  await expect.poll(async () => (await window()).home).toBe(true);
  await close();
});

test('while the tour is on the rest of the window is inert: Ctrl+K leaves the focus in the card, Esc still ends it, and a menu that opens stays under the backdrop', async ({
  page,
}) => {
  await page.addInitScript(() => localStorage.setItem('aae-tour', 'seen'));
  const close = await enter(page, project());
  expect(await inertParts(page)).toEqual({ inert: 0, free: expect.any(Number) });
  await quickTour(page);
  await expect(primary(page)).toBeFocused();
  const parts = await inertParts(page);
  expect(parts.inert).toBeGreaterThan(2);
  expect(parts.free).toBe(0);
  await page.keyboard.press('Control+k');
  await expect(primary(page)).toBeFocused();
  await page.keyboard.type('abc');
  await expect(page.locator('#workspace-search')).toHaveValue('');
  await page.keyboard.press('Escape');
  await expect(card(page)).toHaveCount(0);
  await expect(menuButton(page, 'More')).toBeFocused();
  expect((await inertParts(page)).inert).toBe(0);

  await quickTour(page);
  await menuButton(page, 'Projects').dispatchEvent('click');
  const menu = page.getByRole('menu', { name: 'Projects' });
  await expect(menu).toBeVisible();
  const item = (await menu.getByRole('menuitem', { name: 'Add folder' }).boundingBox())!;
  expect(
    await page.evaluate(
      ([x, y]) => document.elementFromPoint(x, y)?.className,
      [item.x + item.width / 2, item.y + item.height / 2],
    ),
  ).toMatch(/^tour-shade/);
  await page.mouse.click(item.x + item.width / 2, item.y + item.height / 2);
  await expect(page.getByLabel('Folder path')).toHaveCount(0);
  await expect(primary(page)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(card(page)).toHaveCount(0);
  await close();
});

test('More stays reachable on the second toolbar row and the step returns after a hidden control reappears', async ({
  page,
}) => {
  await page.addInitScript(() => localStorage.setItem('aae-tour', 'seen'));
  const close = await enter(page, project());
  await quickTour(page);
  const steps = await expected(page);
  for (let step = 1; step < steps.length; step++) await primary(page).click();
  await onStep(page, steps, steps.length - 1);
  await page.setViewportSize({ width: 600, height: 360 });
  await settle(page);
  await expect(page.locator('[data-tour="more"]')).toBeInViewport({ ratio: 1 });
  await onStep(page, steps, steps.length - 1);
  await expectPlaced(page, 'compact toolbar');
  await page.setViewportSize({ width: 480, height: 360 });
  await expect(page.locator('[data-tour="more"]')).toBeInViewport({ ratio: 1 });
  await onStep(page, steps, steps.length - 1);
  // The location now wraps onto a separate row. Simulate a missing anchor independently of layout.
  await page.addStyleTag({
    content: '@media(max-width: 499px){[data-tour="more"]{display:none !important}}',
  });
  await expect(page.locator('[data-tour="more"]')).not.toBeInViewport();
  await expect(card(page)).not.toHaveAttribute('data-step', 'more');
  await expect(primary(page)).toBeFocused();
  await page.setViewportSize({ width: 1536, height: 960 });
  await onStep(page, steps, steps.length - 1);
  await expect(primary(page)).toBeFocused();
  await expect(primary(page)).toHaveText('Done');
  await close();
});

test('a step whose control is not on the screen is skipped: two projects, the control leaving during the tour, Home ending it', async ({
  page,
}) => {
  await page.addInitScript(() => localStorage.setItem('aae-tour', 'seen'));
  const [alfa, gama] = [project('alfa'), project('gama')];
  const close = await enter(page, alfa);
  await runMenuAction(page, 'Projects', 'Add folder');
  await page.getByLabel('Folder path').fill(gama);
  await page.getByRole('button', { name: 'Open this folder' }).click();
  await expect(page.locator('.view-mode')).toHaveCount(1);
  await page.locator('.dock-tools').getByRole('button', { name: 'Trace', exact: true }).click();
  await page.getByLabel('Source file A').fill(join(gama, 'AGENTS.md'));
  await page.getByLabel('Target file B').fill(join(gama, 'docs/guide.md'));
  const steps = await expected(page);
  await quickTour(page);
  await onStep(page, steps, 0);
  expect(
    await page.evaluate(() => {
      const cutout = document.querySelector('.tour-cutout')!.getBoundingClientRect();
      const pair = document.querySelector('#top-view-mode .view-mode')!.getBoundingClientRect();
      return Math.abs(cutout.left + 3 - pair.left) <= 1 && Math.abs(cutout.top + 3 - pair.top) <= 1;
    }),
  ).toBe(true);
  await expectPlaced(page, 'two projects');
  await page
    .locator('.tool-panel')
    .getByRole('button', { name: 'Trace', exact: true })
    .dispatchEvent('click');
  await expect(page.getByRole('region', { name: 'Trace', exact: true })).toBeVisible();
  await expect(page.locator('.view-mode')).toHaveCount(0);
  const left = await expected(page, 'en', ['view-mode']);
  await onStep(page, left, 0);
  await page.keyboard.press('Escape');
  await quickTour(page);
  await onStep(page, left, 0);
  await primary(page).click();
  await onStep(page, left, 1);
  await page.getByRole('button', { name: 'Home', exact: true }).dispatchEvent('click');
  await expect(page.locator('.home-list')).toBeVisible();
  await expect(card(page)).toHaveCount(0);
  await expect(page.locator('.tour-shade')).toHaveCount(0);
  await close();
});

test('the status step is skipped while the window has no Summary button, and takes its place when it has one', async ({
  page,
}) => {
  await page.addInitScript(() => localStorage.setItem('aae-tour', 'seen'));
  const close = await enter(page, project());
  await page.evaluate(() =>
    document
      .querySelectorAll('[data-tour="status"]')
      .forEach((element) => element.removeAttribute('data-tour')),
  );
  await quickTour(page);
  const without = await expected(page);
  expect(without.map(([id]) => id)).toEqual(['view-mode', 'tools', 'more']);
  for (const index of without.keys()) {
    await onStep(page, without, index);
    await primary(page).click();
  }
  await expect(card(page)).toHaveCount(0);
  await page.evaluate(() => {
    const button = document.createElement('button');
    button.dataset.tour = 'status';
    button.textContent = 'Summary';
    button.style.marginLeft = 'auto';
    document.querySelector('.app-footer')!.append(button);
  });
  await quickTour(page);
  const steps = await expected(page);
  expect(steps.map(([id]) => id)).toEqual(['view-mode', 'tools', 'status', 'more']);
  for (let step = 0; step < 2; step++) await primary(page).click();
  await onStep(page, steps, 2);
  const at = await expectPlaced(page, 'status');
  expect(at.card.bottom).toBeLessThanOrEqual(at.anchor.top);
  await primary(page).click();
  await onStep(page, steps, 3);
  await close();
});

test('the tour changes nothing in the window: layout, view mode, selection and panels are the same from start to end', async ({
  page,
}) => {
  const close = await enter(page, project());
  await expect(card(page)).toBeVisible();
  const snapshot = () =>
    page.evaluate(() => ({
      layout: localStorage.getItem('aae-layout'),
      mode: [...document.querySelectorAll('.view-mode button')].map((button) =>
        button.getAttribute('aria-pressed'),
      ),
      location: document.querySelector('.breadcrumbs')?.textContent,
      panels: ['.explorer', '.inspector', '.bottom-panel'].map(
        (selector) => !!document.querySelector(selector),
      ),
    }));
  const before = await snapshot();
  for (const _ of await expected(page)) await primary(page).click();
  await expect(card(page)).toHaveCount(0);
  expect(await snapshot()).toEqual(before);
  await close();
});

async function newPage(
  browser: Browser,
  baseURL: string,
  options: { viewport: { width: number; height: number }; deviceScaleFactor: number },
  localStorage: { name: string; value: string }[],
) {
  const context = await browser.newContext({
    ...options,
    baseURL,
    storageState: { cookies: [], origins: [{ origin: baseURL, localStorage }] },
  });
  return await context.newPage();
}

async function startServer(state: string, home: string) {
  const child = spawn('python3', ['server/main.py', '--port', '0', '--state-dir', state], {
    cwd: process.cwd(),
    env: { ...process.env, HOME: home },
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  const url = await new Promise<string>((resolve, reject) => {
    let output = '';
    const timer = setTimeout(() => reject(new Error(`The server did not start: ${output}`)), 20000);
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
      reject(new Error(`The server exited (${code}): ${output}`));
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
