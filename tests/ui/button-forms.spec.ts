import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { begin, compositionProject, pickFile, still } from './edit-helpers';
import { runMoreAction } from './more-menu';

const NONE = 'rgba(0, 0, 0, 0)';

async function theme(page: Page, name: 'dark' | 'light') {
  if ((await page.locator('html').getAttribute('data-theme')) !== name)
    await runMoreAction(page, name === 'light' ? 'Ativar tema claro' : 'Ativar tema escuro');
  await expect(page.locator('html')).toHaveAttribute('data-theme', name);
}

const look = (locator: Locator) =>
  locator.evaluate((node) => {
    const css = getComputedStyle(node);
    const box = node.getBoundingClientRect();
    return {
      frame: css.borderTopColor,
      frameWidth: css.borderTopWidth,
      plate: css.backgroundColor,
      inner: css.boxShadow,
      box: [box.x, box.y, box.width, box.height],
    };
  });

const unframed = (seen: { frame: string; frameWidth: string }) =>
  seen.frame === NONE || seen.frameWidth === '0px';

const boxes = (region: Locator) =>
  region.evaluate((node) =>
    [...node.querySelectorAll('button')].map((button) => {
      const box = button.getBoundingClientRect();
      return [box.x, box.y, box.width, box.height];
    }),
  );

const reference = (page: Page) =>
  page.evaluate(() => {
    const probe = document.createElement('span');
    probe.style.color = 'var(--line)';
    const plain = document.createElement('button');
    plain.textContent = 'Cancel';
    document.body.append(probe, plain);
    const line = getComputedStyle(probe).color;
    const css = getComputedStyle(plain);
    const result = { line, plain: { frame: css.borderTopColor, plate: css.backgroundColor } };
    probe.remove();
    plain.remove();
    return result;
  });

async function hovered(page: Page, target: Locator, region: Locator) {
  await target.hover();
  const now = { look: await look(target), boxes: await boxes(region) };
  await page.mouse.move(2, 400);
  return now;
}

test('inspector actions: Edit is the plain button of the name line and Save takes its box; the “…” and × have no frame and take one on hover; Show changes and Close editor are text buttons of the status line', async ({
  page,
}) => {
  const { close } = await begin(page, { width: 1536, height: 960 });
  const row = page.locator('.inspector .inspector-head');
  const edit = row.locator('.edit-button');
  const tabs = page.locator('.inspector .inspector-tabs');
  const head = (await row.boundingBox())!;
  const tabsTop = (await tabs.boundingBox())!.y;
  await page.mouse.move(2, 400);
  let editBox: number[] = [];
  for (const name of ['dark', 'light'] as const) {
    await theme(page, name);
    await page.mouse.move(2, 400);
    const { line, plain } = await reference(page);
    const editRest = await look(edit);
    expect(editRest.frame, `${name}: Edit has the frame of the plain button`).toBe(plain.frame);
    expect(editRest.plate, `${name}: Edit has the plate of the plain button`).toBe(plain.plate);
    expect(editRest.frame).not.toBe(NONE);
    expect(editRest.box[3]).toBe(24);
    expect(editRest.box[1] + 12, `${name}: Edit is centred on the name line`).toBe(
      head.y + (head.height - 1) / 2,
    );
    editBox = editRest.box;
    for (const button of [row.locator('.inspector-more'), row.locator('.inspector-close')]) {
      const rest = await look(button);
      expect([rest.frame, rest.plate], `${name}: no frame at rest`).toEqual([NONE, NONE]);
      expect(rest.box[3]).toBe(24);
      const before = await boxes(row);
      const over = await hovered(page, button, row);
      expect(over.look.frame, `${name}: hover draws the frame`).toBe(line);
      expect(over.look.frameWidth).toBe('1px');
      expect(over.look.plate, `${name}: and no plate`).toBe(NONE);
      expect(over.boxes, `${name}: nothing moves`).toEqual(before);
    }
    expect((await tabs.boundingBox())!.y).toBe(tabsTop);
  }
  const before = await boxes(row);
  await edit.click();
  const text = page.locator('.editor-text');
  await expect(text).toBeVisible();
  await still(page);
  const save = row.locator('.edit-save');
  await expect(save).toHaveText('Salvar');
  expect((await look(save)).box).toEqual(editBox);
  expect(await boxes(row)).toEqual(before);
  expect((await tabs.boundingBox())!.y).toBe(tabsTop);
  const status = page.locator('.inspector .editor-status');
  const marks = status.locator('.editor-status-marks');
  const closeEditor = status.locator('.editor-status-close');
  await text.press('Control+End');
  await page.keyboard.type('x');
  await expect(marks).not.toHaveAttribute('aria-disabled', 'true');
  for (const name of ['light', 'dark'] as const) {
    await theme(page, name);
    await page.mouse.move(2, 400);
    for (const button of [closeEditor, marks]) {
      const rest = await look(button);
      expect(unframed(rest), `${name}: no frame at rest`).toBe(true);
      expect(rest.plate, `${name}: no plate at rest`).toBe(NONE);
      expect(await button.evaluate((node) => getComputedStyle(node).textDecorationLine)).toContain(
        'underline',
      );
      const statusBefore = await boxes(status);
      const over = await hovered(page, button, status);
      expect(unframed(over.look), `${name}: no frame on hover`).toBe(true);
      expect(over.look.plate, `${name}: no plate on hover`).toBe(NONE);
      expect(over.boxes, `${name}: nothing moves`).toEqual(statusBefore);
    }
  }
  const thickness = (locator: Locator) =>
    locator.evaluate((node) => getComputedStyle(node).textDecorationThickness);
  const thin = await thickness(marks);
  await marks.click();
  await expect(marks).toHaveAttribute('aria-expanded', 'true');
  await expect(marks).toHaveAccessibleName('Voltar a editar');
  expect(await thickness(marks)).not.toBe(thin);
  expect((await look(marks)).plate).toBe(NONE);
  await marks.click();
  await expect(marks).toHaveAttribute('aria-expanded', 'false');
  await expect(marks).toHaveAccessibleName('Ver mudanças');
  await close();
});

test('bars: the icon buttons, Rescan, the menus and the tools (the Summary among them) take the same frame on hover as the inspector, with no plate and nothing moving; an open menu and the pressed explorer button keep their plate', async ({
  page,
}) => {
  const { close } = await begin(page, { width: 1536, height: 960 });
  const header = page.locator('.app-header');
  const footer = page.locator('.app-footer');
  const targets: [string, Locator, Locator][] = [
    ['Rescan', header.getByRole('button', { name: 'Reler projetos', exact: true }), header],
    ['Projects', header.locator('#projects-menu-button'), header],
    ['More', header.locator('#more-menu-button'), header],
    [
      'Audit',
      page.locator('.dock-tools').getByRole('button', { name: 'Auditoria', exact: true }),
      footer,
    ],
    ['Summary', header.getByRole('button', { name: 'Resumo', exact: true }), header],
    ['Editing on', footer.locator('.status-editing'), footer],
    [
      'Back',
      header.locator('.history-controls .icon-button:not(.explorer-toggle)').first(),
      header,
    ],
    ['Home', header.getByRole('button', { name: 'Início', exact: true }), header],
  ];
  for (const name of ['dark', 'light'] as const) {
    await theme(page, name);
    await page.mouse.move(2, 400);
    const { line } = await reference(page);
    const inspector = await hovered(
      page,
      page.locator('.inspector .inspector-head .inspector-more'),
      page.locator('.inspector .inspector-head'),
    );
    expect(inspector.look.frame).toBe(line);
    for (const [label, target, region] of targets) {
      await expect(target, label).toBeVisible();
      const rest = await look(target);
      expect(rest.plate, `${name} · ${label}: no plate at rest`).toBe(NONE);
      expect(rest.inner, `${name} · ${label}: no frame at rest`).toBe('none');
      if (rest.frameWidth !== '0px') expect(rest.frame, `${name} · ${label}`).toBe(NONE);
      const before = await boxes(region);
      const over = await hovered(page, target, region);
      expect(over.look.plate, `${name} · ${label}: no plate on hover`).toBe(NONE);
      if (rest.frameWidth === '0px')
        expect(over.look.inner, `${name} · ${label}: a frame on hover`).toBe(
          `${line} 0px 0px 0px 1px inset`,
        );
      else expect(over.look.frame, `${name} · ${label}: a frame on hover`).toBe(line);
      expect(over.boxes, `${name} · ${label}: nothing moves`).toEqual(before);
    }
    const explorerButton = header.locator('.explorer-toggle');
    await expect(explorerButton).toHaveClass(/active/);
    const pressedRest = await look(explorerButton);
    const pressedOver = await hovered(page, explorerButton, header);
    expect(pressedOver.look.inner, `${name}: pressed, no frame`).toBe('none');
    expect(pressedOver.look.plate, `${name}: pressed, its plate`).not.toBe(NONE);
    expect(pressedRest.plate).not.toBe(NONE);
    const projects = header.locator('#projects-menu-button');
    await projects.click();
    await expect(page.getByRole('menu', { name: 'Projetos' })).toBeVisible();
    const open = await look(projects);
    expect(open.plate, `${name}: an open menu has its plate`).not.toBe(NONE);
    expect(open.frame).toBe(NONE);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu', { name: 'Projetos' })).toHaveCount(0);
  }
  await close();
});

test('bars: the bottom bar names every control and explains its icons on hover; under the pointer, an unavailable Edit keeps its look and an unavailable Show changes shows nothing', async ({
  page,
}) => {
  const root = compositionProject({ 'config.json': '{"a": 1}\n' });
  const { close } = await begin(page, { width: 1536, height: 960 }, { root });
  const footerButtons = page.locator('.app-footer button');
  expect(await footerButtons.count()).toBeGreaterThan(0);
  for (const control of await footerButtons.all()) {
    await expect(control).toHaveAccessibleName(/\S/);
    if (await control.locator('svg').count()) {
      await expect(control).toHaveAttribute('data-action-hint', /\S/);
      await control.hover();
      await expect(page.getByRole('tooltip')).toHaveText(
        (await control.getAttribute('data-action-hint'))!,
      );
    }
  }
  await pickFile(page, `${root}/config.json`);
  const edit = page.locator('.inspector .inspector-head .edit-button');
  await expect(edit).toHaveAttribute('aria-disabled', 'true');
  for (const name of ['dark', 'light'] as const) {
    await theme(page, name);
    await page.mouse.move(2, 400);
    const { plain } = await reference(page);
    const rest = await look(edit);
    expect([rest.frame, rest.plate], `${name}: the plain form`).toEqual([plain.frame, plain.plate]);
    await edit.hover();
    const over = await look(edit);
    expect([over.frame, over.plate], `${name}: no hover`).toEqual([rest.frame, rest.plate]);
    expect(over.box).toEqual(rest.box);
  }
  await pickFile(page, `${root}/AGENTS.md`);
  await page.locator('.inspector .inspector-head .edit-button').click();
  await expect(page.locator('.editor-text')).toBeVisible();
  const marks = page.locator('.inspector .editor-status .editor-status-marks');
  await expect(marks).toHaveAttribute('aria-disabled', 'true');
  for (const name of ['light', 'dark'] as const) {
    await theme(page, name);
    await marks.hover();
    const over = await look(marks);
    expect(unframed(over), `${name}: Show changes unavailable, no frame`).toBe(true);
    expect(over.plate, `${name}: and no plate`).toBe(NONE);
    await page.mouse.move(2, 400);
  }
  await close();
});
