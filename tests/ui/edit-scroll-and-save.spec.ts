import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  COMPOSITION_AGENTS,
  begin,
  closeEditor,
  compositionProject,
  editProject,
  openLine,
  still,
  toggleMarks,
} from './edit-helpers';

const WINDOWS = [
  { width: 1536, height: 960 },
  { width: 749, height: 396 },
];
const status = (page: Page) => page.locator('.inspector .editor-status');
const sentence = (page: Page) => page.locator('.inspector .editor-status .editor-status-text');

const firstLine = (page: Page) =>
  page.evaluate(() => {
    const area = document.querySelector('.inspector-scroll')!.getBoundingClientRect();
    const editing = !!document.querySelector('.editor-text');
    const list = editing
      ? [...document.querySelectorAll('.editor-gutter > span')].map(
          (span) => [Number(span.textContent), span.getBoundingClientRect().top] as const,
        )
      : [...document.querySelectorAll<HTMLElement>('.inspector .source-code > [data-line]')].map(
          (row) => [Number(row.dataset.line), row.getBoundingClientRect().top] as const,
        );
    // A marker for the typing position after a newline is not a numbered line.
    const shown = list
      .filter(([line, top]) => line > 0 && top >= area.top - 1)
      .sort((a, b) => a[0] - b[0]);
    return shown[0] ? { line: shown[0][0], top: shown[0][1] } : null;
  });

const scrollToLine = (page: Page, line: number) =>
  page.evaluate((target) => {
    const textarea = document.querySelector<HTMLTextAreaElement>('.editor-text')!;
    const area = document.querySelector<HTMLElement>('.inspector-scroll')!;
    const style = getComputedStyle(textarea);
    const mirror = document.createElement('div');
    for (const property of [
      'fontFamily',
      'fontSize',
      'lineHeight',
      'paddingTop',
      'paddingLeft',
      'paddingRight',
      'whiteSpace',
      'overflowWrap',
    ] as const)
      mirror.style[property] = style[property];
    Object.assign(mirror.style, {
      position: 'absolute',
      left: '-10000px',
      top: '0',
      boxSizing: 'border-box',
      width: `${textarea.clientWidth}px`,
      visibility: 'hidden',
    });
    for (const text of textarea.value.split('\n').slice(0, target)) {
      const row = document.createElement('div');
      row.textContent = text || '​';
      mirror.append(row);
    }
    document.body.append(mirror);
    const top = (mirror.lastElementChild as HTMLElement).getBoundingClientRect().top;
    const origin = mirror.getBoundingClientRect().top;
    mirror.remove();
    area.scrollTop +=
      textarea.getBoundingClientRect().top + (top - origin) - area.getBoundingClientRect().top;
  }, line);

for (const size of WINDOWS) {
  const W = size.width;
  test(`leaving the editor anywhere in a long file keeps the line in view where it is, at lines 50, 2,500 and 4,000 ${W}`, async ({
    page,
  }) => {
    test.setTimeout(120000);
    const big = `${Array.from({ length: 5000 }, (_, index) =>
      index + 1 === 4000 ? 'line 4000 see [x](missing-4000.md)' : `line ${index + 1}`,
    ).join('\n')}\n`;
    const root = editProject({ 'big.md': big }, 'pf');
    const { close } = await begin(page, size, { root, file: 'big.md' });
    for (const line of [50, 2500, 4000]) {
      await page.locator('.inspector .edit-button').click();
      await expect(page.locator('.editor-text')).toBeVisible();
      await still(page);
      await scrollToLine(page, line);
      await still(page);
      const before = await firstLine(page);
      expect(before!.line).toBe(line);
      await page.locator('.editor-status .editor-status-close').click();
      await expect(page.locator('.editor-text')).toHaveCount(0);
      await still(page);
      const after = await firstLine(page);
      expect(after!.line, `line ${line}`).toBe(before!.line);
      expect(Math.abs(after!.top - before!.top), `line ${line}`).toBeLessThanOrEqual(1);
    }
    await close();
  });

  test(`at the end of a long file, entering by the line of an observation and leaving, with the line or without it, move nothing ${W}`, async ({
    page,
  }) => {
    const lines = Array.from({ length: 70 }, (_, index) => `Linha ${index + 1}.`);
    lines[67] = 'Leia [o anexo](sumido.md) depois.';
    const root = editProject({ 'longo.md': `${lines.join('\n')}\n` }, 'fim');
    const { close } = await begin(page, size, { root, file: 'longo.md' });
    const top = (line: number) =>
      page.evaluate((wanted) => {
        const element = document.querySelector('.editor-text')
          ? [...document.querySelectorAll('.editor-gutter > span')].find(
              (span) => span.textContent === String(wanted),
            )
          : document.querySelector(`.inspector .source-code > [data-line="${wanted}"]`);
        return element ? element.getBoundingClientRect().top : null;
      }, line);
    const at = async (line: number) => {
      await still(page);
      return top(line);
    };
    await openLine(page, 68);
    const read = await at(68);
    expect(read).not.toBeNull();
    await page.locator('.inspector .edit-button').click();
    await expect(page.locator('.editor-text')).toBeVisible();
    expect(Math.abs((await at(68))! - read!)).toBeLessThanOrEqual(1);
    await closeEditor(page);
    await expect(page.locator('.editor-text')).toHaveCount(0);
    expect(Math.abs((await at(68))! - read!)).toBeLessThanOrEqual(1);
    await page
      .locator('.inspector .editor-foot')
      .getByRole('button', { name: 'Limpar destaque' })
      .click();
    await page.locator('.inspector .edit-button').click();
    await expect(page.locator('.editor-text')).toBeVisible();
    await page
      .locator('.inspector-scroll')
      .evaluate((area) => (area.scrollTop = area.scrollHeight));
    const edited = await at(70);
    await closeEditor(page);
    await expect(page.locator('.editor-text')).toHaveCount(0);
    expect(Math.abs((await at(70))! - edited!)).toBeLessThanOrEqual(1);
    await close();
  });

  test(`nothing under the state line when entering by a line, and leaving a short file moves nothing ${W}`, async ({
    page,
  }) => {
    const { close } = await begin(page, size);
    await openLine(page, 7);
    await still(page);
    await page.evaluate(() => {
      const area = document.querySelector<HTMLElement>('.inspector-scroll')!;
      const row = document.querySelector('.inspector .source-code > [data-line="7"]')!;
      area.scrollTop +=
        row.getBoundingClientRect().bottom - area.getBoundingClientRect().bottom + 4;
    });
    await still(page);
    await page.locator('.inspector .edit-button').click();
    await expect(page.locator('.editor-text')).toBeVisible();
    await still(page);
    const seven = async () =>
      page.evaluate(() => {
        const span = [...document.querySelectorAll('.editor-gutter > span')].find(
          (each) => each.textContent === '7',
        )!;
        return {
          bottom: span.getBoundingClientRect().bottom,
          line: document.querySelector('.editor-status')!.getBoundingClientRect().top,
          scroll: document.querySelector('.inspector-scroll')!.scrollTop,
        };
      });
    const entered = await seven();
    expect(entered.bottom).toBeLessThanOrEqual(entered.line + 0.5);
    await page.keyboard.type('hostil.md');
    await still(page);
    expect((await seven()).scroll).toBe(entered.scroll);
    await page.locator('.editor-status .editor-status-close').click();
    await close();
    const root = editProject({ 'curto.md': '# s\n\nline 3\nline 4\nline 5\n' }, 'curto');
    const short = await begin(page, size, { root, file: 'curto.md' });
    await page.locator('.inspector .edit-button').click();
    await expect(page.locator('.editor-text')).toBeVisible();
    await still(page);
    const before = await firstLine(page);
    await page.locator('.editor-status .editor-status-close').click();
    await expect(page.locator('.editor-text')).toHaveCount(0);
    await still(page);
    const after = await firstLine(page);
    expect(after!.line).toBe(before!.line);
    expect(Math.abs(after!.top - before!.top)).toBeLessThanOrEqual(1);
    await short.close();
  });

  test(`entering by Editar names no observation; after a save, the count of resolved ones ${W}`, async ({
    page,
  }) => {
    const { close } = await begin(page, size);
    await page.locator('.inspector .edit-button').click();
    await expect(page.locator('.editor-text')).toBeVisible();
    await still(page);
    await page
      .locator('.inspector-scroll')
      .evaluate((area) => (area.scrollTop = area.scrollHeight));
    await still(page);
    await expect(sentence(page)).toHaveText('');
    await expect(status(page).locator('.editor-motive')).toHaveCount(0);
    await page.locator('.editor-text').evaluate((area: HTMLTextAreaElement) => {
      const at = area.value.indexOf('ausente.md');
      area.focus();
      area.setSelectionRange(at, at + 'ausente.md'.length);
    });
    await page.keyboard.type('hostil.md');
    await page.keyboard.press('Control+s');
    if (W === 1536) await expect(sentence(page)).toHaveText('Salvo · +1 −1 · 1 resolvida');
    else {
      await expect(sentence(page)).toHaveText('Salvo · +1 −1');
      await status(page).locator('.editor-status-more').click();
      await expect(page.locator('.dock-menu')).toContainText('1 resolvida');
      await page.keyboard.press('Escape');
    }
    await close();
  });

  test(`the changes shown with none in view slide to them and leave eight lines of text in view ${W}`, async ({
    page,
  }) => {
    const { close } = await begin(page, size);
    await openLine(page, 7);
    await page.locator('.inspector .edit-button').click();
    await expect(page.locator('.editor-text')).toBeVisible();
    await page.keyboard.type('hostil.md');
    await page.locator('.inspector-scroll').evaluate((area) => (area.scrollTop = 0));
    await still(page);
    await toggleMarks(page);
    await still(page);
    const room = await page.evaluate(() => {
      const area = document.querySelector('.inspector-scroll')!.getBoundingClientRect();
      const box = document.querySelector('.editor-marks')!.getBoundingClientRect();
      const removed = document.querySelector('.marks-removed')!.getBoundingClientRect();
      return {
        text: area.bottom - Math.max(area.top, box.top + 8),
        change: removed.top >= area.top && removed.bottom <= area.bottom,
      };
    });
    expect(room.text).toBeGreaterThanOrEqual(158.4);
    expect(room.change).toBe(true);
    await close();
  });
}

test('with the changes in view, "nothing new to save" keeps the count of their signs', async ({
  page,
}) => {
  const { close } = await begin(page, WINDOWS[0]);
  await openLine(page, 7);
  await page.locator('.inspector .edit-button').click();
  await expect(page.locator('.editor-text')).toBeVisible();
  await page.keyboard.type('hostil.md');
  await page.keyboard.press('Control+s');
  await expect(sentence(page)).toContainText('Salvo · +1 −1');
  await toggleMarks(page);
  await page.keyboard.press('Control+s');
  await expect(sentence(page)).toHaveText('Nada novo para salvar · +1 −1');
  await expect(page.locator('.marks-row .marks-sign')).toHaveText(['−', '+']);
  await close();
});

test('a Ctrl+S during a save is kept, once: the text typed meanwhile is saved after it, and "saved" is never said over newer text', async ({
  page,
}) => {
  const { root, close } = await begin(page, WINDOWS[0]);
  const file = join(root, 'AGENTS.md');
  await page.locator('.inspector .edit-button').click();
  await expect(page.locator('.editor-text')).toBeVisible();
  const saves: string[] = [];
  let release: (() => void)[] = [];
  await page.route('**/api/edit/save', async (route) => {
    saves.push(route.request().postDataJSON().text);
    await new Promise<void>((resolve) => release.push(resolve));
    await route.continue();
  });
  await page.locator('.editor-text').press('Control+End');
  await page.keyboard.type('Um.\n');
  await page.keyboard.press('Control+s');
  await expect(sentence(page)).toHaveText('Salvando…');
  await page.keyboard.type('Dois.\n');
  for (let index = 0; index < 3; index++) await page.keyboard.press('Control+s');
  await expect.poll(() => release.length).toBe(1);
  release[0]();
  await expect.poll(() => release.length).toBe(2);
  await expect(sentence(page)).toHaveText('Salvando…');
  await expect(sentence(page)).not.toContainText('Salvo');
  release[1]();
  await expect(sentence(page)).toContainText('Salvo · +1 −0');
  expect(saves).toHaveLength(2);
  expect(saves[1].endsWith('Um.\nDois.\n')).toBe(true);
  expect(readFileSync(file, 'utf8')).toBe(`${COMPOSITION_AGENTS}Um.\nDois.\n`);
  await page.keyboard.type('Três.');
  await expect(sentence(page)).toHaveText('Não salvo');
  await expect(status(page).getByRole('button', { name: 'Desfazer' })).toBeVisible();
  release = [];
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await close();
});

test('the foot line speaks the language of the window, and keeps its height when a save takes the relation of its line away', async ({
  page,
}) => {
  for (const language of ['pt', 'en'] as const) {
    if (language === 'en') await page.evaluate(() => localStorage.setItem('aae-lang', 'en'));
    const { close } = await begin(page, WINDOWS[0]);
    const pt = language === 'pt';
    await openLine(page, 7);
    const foot = page.locator('.inspector > .editor-foot');
    const clear = pt ? 'Limpar destaque' : 'Clear highlight';
    await expect(foot.locator('.editor-status').getByRole('button', { name: clear })).toBeVisible();
    await expect(foot.locator('.editor-status .editor-status-text')).toContainText(
      pt ? 'Referência ausente' : 'Broken reference',
    );
    const height = (await foot.boundingBox())!.height;
    await page.locator('.inspector .edit-button').click();
    await expect(page.locator('.editor-text')).toBeVisible();
    await page.keyboard.type('hostil.md');
    await page.keyboard.press('Control+s');
    await expect(foot.locator('.editor-status')).toContainText(
      pt ? 'Salvo · +1 −1 · L7 resolvida' : 'Saved · +1 −1 · L7 resolved',
    );
    expect((await foot.boundingBox())!.height).toBe(height);
    await close();
  }
});

test('copying from the text with its changes gives empty lines as empty lines', async ({
  page,
}) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  const root = compositionProject({ 'vazio.md': '# V\n\nUm.\n\nDois.\n' });
  const { close } = await begin(page, WINDOWS[0], { root, file: 'vazio.md' });
  await page.locator('.inspector .edit-button').click();
  await expect(page.locator('.editor-text')).toBeVisible();
  await page.locator('.editor-text').press('Control+End');
  await page.keyboard.type('Três.\n');
  await toggleMarks(page);
  await still(page);
  await page.evaluate(() => {
    const rows = [...document.querySelectorAll('.marks-row')].sort(
      (a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top,
    );
    const range = document.createRange();
    range.setStartBefore(rows[1]);
    range.setEndAfter(rows[4]);
    getSelection()!.removeAllRanges();
    getSelection()!.addRange(range);
    document.execCommand('copy');
  });
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied.replace(/\n$/, '')).toBe('\nUm.\n\nDois.');
  await close();
});

test('Salvar, which appears under the pointer that clicked Editar, does not look hovered until the pointer moves', async ({
  page,
}) => {
  const { close } = await begin(page, WINDOWS[0]);
  const look = () =>
    page.locator('.inspector .inspector-edit > .edit-save').evaluate((node) => {
      const css = getComputedStyle(node);
      return { frame: css.borderTopColor, plate: css.backgroundColor };
    });
  const box = (await page.locator('.inspector .edit-button').boundingBox())!;
  await page.mouse.move(box.x + 10, box.y + 10);
  await page.mouse.down();
  await page.mouse.up();
  await expect(page.locator('.editor-text')).toBeVisible();
  const save = page.locator('.inspector .inspector-edit > .edit-save');
  await expect(save).toBeVisible();
  expect(await save.evaluate((node) => node.matches(':hover'))).toBe(true);
  const fresh = await look();
  await page.mouse.move(box.x + 14, box.y + 12);
  await expect.poll(async () => (await look()).plate).not.toBe(fresh.plate);
  await page.mouse.move(box.x + 10, box.y + 200);
  await expect.poll(look).toEqual(fresh);
  await close();
});

test('while editing, the number of the line under the pointer lights up, also when the text scrolls under it', async ({
  page,
}) => {
  const lines = Array.from({ length: 120 }, (_, index) => `Linha ${index + 1}.`);
  const root = editProject({ 'longo.md': `${lines.join('\n')}\n` });
  const { close } = await begin(page, WINDOWS[0], { root, file: 'longo.md' });
  await page.locator('.inspector .edit-button').click();
  const text = page.locator('.editor-text');
  await expect(text).toBeVisible();
  await still(page);
  const gutter = page.locator('.inspector .editor-gutter');
  const number = (line: number) =>
    gutter.locator('> span').getByText(String(line), { exact: true });
  const pointed = () => gutter.locator('> span.is-pointed').allTextContents();
  const colour = (line: number) => number(line).evaluate((span) => getComputedStyle(span).color);
  const lit = await page
    .locator('.inspector .editor-code')
    .evaluate((layer) => getComputedStyle(layer).color);
  const unlit = await colour(9);
  expect(unlit).not.toBe(lit);
  const field = (await text.boundingBox())!;
  const middle = async (line: number) => {
    const box = (await number(line).boundingBox())!;
    return box.y + box.height / 2;
  };
  await page.mouse.move(field.x + 200, await middle(9));
  await expect.poll(pointed).toEqual(['9']);
  expect(await colour(9)).toBe(lit);
  await page.mouse.move(field.x + 200, await middle(10));
  await expect.poll(pointed).toEqual(['10']);
  expect(await colour(9)).toBe(unlit);
  await page.mouse.move(field.x + 10, await middle(12));
  await expect.poll(pointed).toEqual(['12']);
  const y = await middle(12);
  await page.mouse.wheel(0, 200);
  await expect
    .poll(async () => {
      const [line] = await pointed();
      if (!line || line === '12') return false;
      const box = (await number(Number(line)).boundingBox())!;
      return box.y <= y && y < box.y + box.height;
    })
    .toBe(true);
  await page.mouse.move(field.x + 200, field.y - 40);
  await expect.poll(pointed).toEqual([]);
  await close();
});

test('a discard in the conflict dialog is one click and can be undone, until the next edit or leaving the file', async ({
  page,
}) => {
  const { root, close } = await begin(page, WINDOWS[0]);
  const file = join(root, 'AGENTS.md');
  await page.locator('.inspector .edit-button').click();
  await expect(page.locator('.editor-text')).toBeVisible();
  await page.locator('.editor-text').press('Control+End');
  await page.keyboard.type('meu texto\n');
  const mine = await page.locator('.editor-text').inputValue();
  writeFileSync(file, readFileSync(file, 'utf8').replace('# Aurora', '# Aurora (outro programa)'));
  await page.keyboard.press('Control+s');
  const dialog = page.getByRole('dialog', { name: 'O arquivo mudou no disco' });
  await dialog.getByRole('button', { name: 'Descartar meu texto' }).click();
  await expect(dialog).toHaveCount(0);
  const disk = readFileSync(file, 'utf8');
  await expect(page.locator('.editor-text')).toHaveValue(disk);
  await expect(sentence(page)).toHaveText('Seu texto foi descartado');
  await status(page).getByRole('button', { name: 'Desfazer' }).click();
  await expect(page.locator('.editor-text')).toHaveValue(mine);
  expect(readFileSync(file, 'utf8')).toBe(disk);
  await page.keyboard.press('Control+s');
  const review = page.getByRole('dialog', { name: 'Salvar sobre a versão do disco?' });
  await expect(review).toBeVisible();
  await review.getByRole('button', { name: 'Cancelar' }).click();
  writeFileSync(file, readFileSync(file, 'utf8').replace('(outro programa)', '(outro, de novo)'));
  await page.keyboard.press('Control+s');
  await dialog.getByRole('button', { name: 'Descartar meu texto' }).click();
  await expect(sentence(page)).toHaveText('Seu texto foi descartado');
  await page.locator('.editor-text').press('Control+End');
  await page.keyboard.type('x');
  await expect(status(page).getByRole('button', { name: 'Desfazer' })).toHaveCount(0);
  writeFileSync(file, readFileSync(file, 'utf8').replace('(outro, de novo)', '(terceira vez)'));
  await page.keyboard.press('Control+s');
  await dialog.getByRole('button', { name: 'Descartar meu texto' }).click();
  await expect(sentence(page)).toHaveText('Seu texto foi descartado');
  await page.locator('.editor-status .editor-status-close').click();
  await page.locator('.inspector .edit-button').click();
  await expect(page.locator('.editor-text')).toBeVisible();
  await expect(sentence(page)).not.toContainText('descartado');
  await close();
});
