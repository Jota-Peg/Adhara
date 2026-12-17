import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { contrast } from './helpers';
import { runMoreAction } from './more-menu';
import {
  COMPOSITION_AGENTS,
  begin,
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
const TEXT = 1;

const numbers = (page: Page) =>
  page.evaluate(() => {
    const area = document.querySelector('.inspector-scroll')!.getBoundingClientRect();
    const inspector = document.querySelector('.inspector')!.getBoundingClientRect();
    return [
      ...document.querySelectorAll<HTMLElement>(
        '.inspector .source-code > [data-line] > span, .editor-gutter > span, .marks-row > .marks-number',
      ),
    ]
      .filter((span) => span.textContent)
      .map((span) => {
        const range = document.createRange();
        range.selectNodeContents(span);
        const digits = range.getBoundingClientRect();
        return {
          n: Number(span.textContent),
          top: span.getBoundingClientRect().top,
          left: digits.left - inspector.left,
          right: digits.right - inspector.left,
          color: getComputedStyle(span).color,
        };
      })
      .filter((number) => number.top >= area.top - 1 && number.top + 19 <= area.bottom + 1);
  });

const editorTops = (page: Page) =>
  page.evaluate(() => {
    const textarea = document.querySelector<HTMLTextAreaElement>('.editor-text')!;
    const style = getComputedStyle(textarea);
    const mirror = document.createElement('div');
    for (const property of [
      'fontFamily',
      'fontSize',
      'lineHeight',
      'letterSpacing',
      'tabSize',
      'paddingTop',
      'paddingLeft',
      'paddingRight',
      'wordBreak',
      'overflowWrap',
      'whiteSpace',
    ] as const)
      mirror.style[property] = style[property];
    Object.assign(mirror.style, {
      position: 'absolute',
      visibility: 'hidden',
      top: '0',
      left: '-10000px',
      boxSizing: 'border-box',
      width: `${textarea.clientWidth}px`,
      border: '0',
    });
    for (const text of textarea.value.split('\n')) {
      const line = document.createElement('div');
      line.textContent = text || '​';
      mirror.append(line);
    }
    document.body.append(mirror);
    const origin = textarea.getBoundingClientRect().top - mirror.getBoundingClientRect().top;
    const tops = [...mirror.children].map((line) => origin + line.getBoundingClientRect().top);
    mirror.remove();
    return tops;
  });

const marked = (page: Page) =>
  page.evaluate(() => {
    const inspector = document.querySelector('.inspector')!.getBoundingClientRect();
    return [...document.querySelectorAll<HTMLElement>('.marks-row')]
      .map((row) => {
        const sign = row.querySelector<HTMLElement>('.marks-sign');
        const box = sign?.getBoundingClientRect();
        const range = sign && document.createRange();
        range?.selectNodeContents(sign!);
        const glyph = range?.getBoundingClientRect();
        const code = row.querySelector('code')!;
        const hidden = code.querySelector('.visually-hidden');
        return {
          kind: row.className.replace('marks-row marks-', ''),
          line: row.dataset.line ? Number(row.dataset.line) : undefined,
          top: row.getBoundingClientRect().top,
          text: [...code.childNodes]
            .filter((node) => node !== hidden)
            .map((node) => node.textContent)
            .join(''),
          spoken: hidden?.textContent ?? '',
          underlined: code.querySelector('u')?.textContent,
          sign: sign?.textContent,
          signLeft: glyph ? glyph.left - inspector.left : undefined,
          signRight: glyph ? glyph.right - inspector.left : undefined,
          signMiddle: box ? box.top + box.height / 2 : undefined,
          signColor: sign ? getComputedStyle(sign).color : undefined,
          textColor: getComputedStyle(code).color,
          codeLeft: code.getBoundingClientRect().left - inspector.left,
        };
      })
      .sort((a, b) => a.top - b.top);
  });

const boxes = (page: Page) =>
  page.evaluate(() => {
    const box = (selector: string) => {
      const element = document.querySelector(selector);
      if (!element) return null;
      const { x, y, width, height } = element.getBoundingClientRect();
      return { x, y, width, height };
    };
    return {
      inspector: box('.inspector'),
      map: document.querySelector<HTMLElement>('.react-flow__viewport')?.style.transform,
      head: box('.inspector .inspector-head'),
      foot: box('.inspector > .editor-foot'),
      actions: [
        ...document.querySelectorAll(
          '.inspector-head :is(.observations-open, .inspector-edit > button, .inspector-more, .inspector-close)',
        ),
      ].map((element) => element.getBoundingClientRect().toJSON()),
      status: box('.editor-status'),
      scroll: document.querySelector('.inspector-scroll')!.scrollTop,
    };
  });

const status = (page: Page) => page.locator('.inspector .editor-status');
const marksButton = (page: Page) => page.locator('.inspector .editor-status .editor-status-marks');
const statusText = (page: Page) => page.locator('.inspector .editor-status .editor-status-text');
const said = async (page: Page) => {
  const parts = [(await statusText(page).textContent()) ?? ''];
  const more = status(page).locator('.editor-status-more');
  if (await more.isVisible()) {
    // When a rescan finishes the count can move onto the line while Playwright is clicking.
    try {
      await more.click({ timeout: 800 });
    } catch (error) {
      if (await more.isVisible()) throw error;
      return (await statusText(page).textContent()) ?? '';
    }
    parts.push(...(await page.locator('.dock-menu .menu-info').allTextContents()));
    await page.keyboard.press('Escape');
    await expect(page.locator('.dock-menu')).toHaveCount(0);
  }
  return parts.join(' · ');
};

async function fixLine7(page: Page) {
  await openLine(page, 7);
  await page.locator('.inspector .edit-button').click();
  await expect(page.locator('.editor-text')).toBeVisible();
  await still(page);
  await page.keyboard.type('hostil.md');
  await still(page);
}

const measured: Record<string, unknown> = {};
test.afterAll(() => {
  mkdirSync('test-results', { recursive: true });
  writeFileSync(
    join('test-results', 'edit-marks-measures.json'),
    `${JSON.stringify(measured, null, 1)}\n`,
  );
});

for (const size of WINDOWS) {
  const W = size.width;
  test.describe(`${W}×${size.height}`, () => {
    test(`the numbers of the lines: the same column in both modes, in both themes ${W}`, async ({
      page,
    }) => {
      const { close } = await begin(page, size);
      for (const theme of ['dark', 'light'] as const) {
        if (theme === 'light') {
          await page.locator('.editor-status .editor-status-close').click();
          await expect(page.locator('.editor-text')).toHaveCount(0);
          await runMoreAction(page, 'Ativar tema claro');
          await still(page);
        } else {
          await openLine(page, 7);
          await still(page);
        }
        const before = await numbers(page);
        await page.locator('.inspector .edit-button').click();
        await expect(page.locator('.editor-text')).toBeVisible();
        await still(page);
        const after = await numbers(page);
        const expected = before.map((number) => number.n);
        // At full height the editor also shows the typing position after the last newline.
        if (W === 1536) {
          const lineCount = COMPOSITION_AGENTS.split('\n').length;
          expect(before.length).toBe(lineCount - 1);
          await expect(page.locator('.editor-line-end')).toBeVisible();
        }
        expect(after.map((number) => number.n)).toEqual(expected);
        for (const [index, number] of after.slice(0, before.length).entries()) {
          expect(Math.abs(number.top - before[index].top), `top of ${number.n}`).toBeLessThan(0.51);
          expect(Math.abs(number.right - before[index].right), `edge of ${number.n}`).toBeLessThan(
            0.51,
          );
        }
        const geometry = await page.evaluate(() => {
          const textarea = document.querySelector<HTMLTextAreaElement>('.editor-text')!;
          const inspector = document.querySelector('.inspector')!.getBoundingClientRect();
          const gutter = document.querySelector<HTMLElement>('.editor-gutter')!;
          const span = gutter.querySelector('span')!;
          return {
            text:
              textarea.getBoundingClientRect().left +
              parseFloat(getComputedStyle(textarea).paddingLeft) -
              inspector.left,
            textColor: getComputedStyle(document.querySelector('.editor-code') ?? textarea).color,
            font: `${getComputedStyle(span).fontSize} ${getComputedStyle(span).lineHeight} ${getComputedStyle(span).fontFamily}`,
            background: getComputedStyle(gutter).backgroundColor,
            border: getComputedStyle(gutter).borderRightWidth,
            hidden: gutter.getAttribute('aria-hidden'),
            select: getComputedStyle(gutter).userSelect,
            pointer: getComputedStyle(gutter).pointerEvents,
            focusable: gutter.querySelectorAll('[tabindex]').length,
          };
        });
        for (const number of after) expect(number.right).toBeCloseTo(geometry.text - 12, 0);
        expect(geometry.font).toBe('13px 20px "JetBrains Mono Variable", ui-monospace, monospace');
        expect(geometry.background).toBe('rgba(0, 0, 0, 0)');
        expect(geometry.border).toBe('0px');
        for (const [index, number] of before.entries())
          expect(after[index].color).toBe(number.color);
        if (W === 1536) expect(after.at(-1)!.color).toBe(before[0].color);
        expect(after.find((number) => number.n === 7)!.color).not.toBe(geometry.textColor);
        await page.keyboard.press('ArrowDown');
        await expect
          .poll(async () => (await numbers(page)).find((number) => number.n === 8)?.color)
          .toBe(geometry.textColor);
        expect((await numbers(page)).find((number) => number.n === 7)!.color).toBe(
          before.find((number) => number.n === 7)!.color,
        );
        const tops = await editorTops(page);
        const two = after.find((number) => number.n === 2);
        if (two) {
          expect(Math.abs(two.top - tops[1])).toBeLessThanOrEqual(TEXT);
          expect(tops[2] - tops[1]).toBeGreaterThan(30);
          expect(
            after.filter((number) => number.top > two.top && number.top < tops[2] - 1),
          ).toEqual([]);
        }
        expect(geometry).toMatchObject({
          hidden: 'true',
          select: 'none',
          pointer: 'none',
          focusable: 0,
        });
        const first = after[0];
        await page.mouse.click(
          (await page.locator('.inspector').boundingBox())!.x + first.right - 2,
          first.top + 9,
        );
        expect((await numbers(page)).map((number) => number.n)).toEqual(
          after.map((number) => number.n),
        );
        measured[`numbers ${W} ${theme}`] = {
          numbers: after.length,
          first: after[0],
          seven: after.find((number) => number.n === 7),
        };
      }
      await close();
    });

    test(`long files: the column grows with the largest number, the same in both modes; only the numbers in view are drawn ${W}`, async ({
      page,
    }) => {
      test.setTimeout(120000);
      const lines = Array.from({ length: 5000 }, (_, index) =>
        index === 3999
          ? '[Ausente](sumido.md)'
          : index % 7 === 0
            ? `Linha ${index + 1}: um texto mais longo, que quebra no inspetor estreito e também no largo, para medir.`
            : `Linha ${index + 1}`,
      );
      const root = editProject({ 'longo.md': `${lines.join('\n')}\n` }, 'longo');
      const { close } = await begin(page, size, { root, file: 'longo.md' });
      await openLine(page, 4000);
      await still(page);
      const before = await numbers(page);
      await page.locator('.inspector .edit-button').click();
      await expect(page.locator('.editor-text')).toBeVisible();
      await still(page);
      const after = await numbers(page);
      expect(after.length).toBeGreaterThan(5);
      for (const number of after) {
        const old = before.find((each) => each.n === number.n)!;
        expect(Math.abs(number.top - old.top)).toBeLessThan(0.51);
        expect(Math.abs(number.right - old.right)).toBeLessThan(0.51);
      }
      expect(after.map((number) => number.n)).toEqual(
        before.map((number) => number.n).slice(0, after.length),
      );
      const digit = await page.evaluate(() => {
        const probe = document.createElement('span');
        probe.textContent = '0000000000';
        probe.style.cssText = 'position:absolute;font:13px "JetBrains Mono Variable"';
        document.body.append(probe);
        const width = probe.getBoundingClientRect().width / 10;
        probe.remove();
        return width;
      });
      const gutter = await page.evaluate(() => {
        const textarea = document.querySelector<HTMLTextAreaElement>('.editor-text')!;
        return parseFloat(getComputedStyle(textarea).paddingLeft);
      });
      expect(gutter).toBeCloseTo(Math.max(48, 12 + 4 * digit + 12), 0);
      for (const number of after) expect(number.left).toBeGreaterThanOrEqual(12 - 0.5);
      measured[`gutter ${W} 5000`] = { gutter, digit };
      const most = W === 1536 ? 80 : 40;
      const drawn: number[] = [];
      const check = async () => {
        await still(page);
        const tops = await editorTops(page);
        const shown = await numbers(page);
        const area = (await page.locator('.inspector-scroll').boundingBox())!;
        // The final cursor position has an end marker, not a line number.
        const inView = tops
          .slice(0, lines.length)
          .map((top, index) => ({ top, n: index + 1 }))
          .filter(({ top }) => top >= area.y - 1 && top + 19 <= area.y + area.height + 1);
        expect(shown.map((number) => number.n)).toEqual(inView.map((line) => line.n));
        for (const line of inView)
          expect(
            Math.abs(shown.find((number) => number.n === line.n)!.top - line.top),
          ).toBeLessThanOrEqual(TEXT);
        const count = await page.locator('.editor-gutter > span').count();
        expect(count).toBeLessThanOrEqual(most);
        drawn.push(count);
      };
      for (const line of [1, 2500, 4000, 5000]) {
        await page.evaluate((target) => {
          const textarea = document.querySelector<HTMLTextAreaElement>('.editor-text')!;
          const area = document.querySelector<HTMLElement>('.inspector-scroll')!;
          const lineHeight = parseFloat(getComputedStyle(textarea).lineHeight);
          const before = textarea.value.split('\n').slice(0, target - 1);
          const wraps = before.filter((text) => text.length > 40).length;
          area.scrollTop =
            textarea.getBoundingClientRect().top -
            area.getBoundingClientRect().top +
            area.scrollTop +
            (target - 1 + wraps) * lineHeight;
        }, line);
        await check();
      }
      await openLine(page, 4000);
      await still(page);
      const scroll = await page.locator('.inspector-scroll').evaluate((area) => area.scrollTop);
      for (const key of ['x', 'y', 'z']) {
        await page.keyboard.press(key);
        await check();
        expect(await page.locator('.inspector-scroll').evaluate((area) => area.scrollTop)).toBe(
          scroll,
        );
      }
      measured[`drawn-numbers ${W}`] = { drawn };
      await close();
    });

    test(`the final newline after 999 lines leaves the text in place when editing ${W}`, async ({
      page,
    }) => {
      const root = editProject({ 'notes.md': 'Text\n'.repeat(999) }, 'column');
      const { close } = await begin(page, size, { root, file: 'notes.md' });
      try {
        await expect(page.locator('.file-lines')).toHaveText('999 linhas');
        const reading = await numbers(page);
        await page.locator('.inspector .edit-button').click();
        await expect(page.locator('.editor-text')).toBeVisible();
        await still(page);
        const editing = await numbers(page);
        await expect(page.locator('.file-lines')).toHaveText('999 linhas');
        expect(editing[0].right).toBeCloseTo(reading[0].right, 0);
        expect(editing[0].top).toBeCloseTo(reading[0].top, 0);
      } finally {
        await close();
      }
    });

    test(`five digits: 12,000 lines, the column of 63 px and no number before 12 px, in both modes ${W}`, async ({
      page,
    }) => {
      test.setTimeout(120000);
      const lines = Array.from({ length: 12000 }, (_, index) => `linha ${index + 1}`);
      const root = editProject({ 'doze.md': `${lines.join('\n')}\n` }, 'doze');
      const { close } = await begin(page, size, { root, file: 'doze.md' });
      const column = () =>
        page.evaluate(() => {
          const span = document.querySelector<HTMLElement>(
            '.inspector .source-code > [data-line] > span, .editor-gutter > span',
          )!;
          const probe = document.createElement('span');
          probe.textContent = '0000000000';
          probe.style.cssText = 'position:absolute;font:13px "JetBrains Mono Variable"';
          document.body.append(probe);
          const digit = probe.getBoundingClientRect().width / 10;
          probe.remove();
          return { width: span.getBoundingClientRect().width, digit };
        });
      const reading = await column();
      expect(reading.width).toBeCloseTo(12 + 5 * reading.digit + 12, 0);
      for (const number of await numbers(page))
        expect(number.left).toBeGreaterThanOrEqual(12 - 0.5);
      await page.locator('.inspector .edit-button').click();
      await expect(page.locator('.editor-text')).toBeVisible();
      await still(page);
      expect((await column()).width).toBeCloseTo(reading.width, 1);
      await page
        .locator('.inspector-scroll')
        .evaluate((area) => (area.scrollTop = area.scrollHeight));
      await still(page);
      const shown = await numbers(page);
      expect(shown.at(-1)!.n).toBeGreaterThanOrEqual(11990);
      for (const number of shown) expect(number.left).toBeGreaterThanOrEqual(12 - 0.5);
      measured[`gutter ${W} 12000`] = { width: reading.width, first: shown[0] };
      await close();
    });

    test(`Ver mudanças: the third box; on and off move only what the removed lines take ${W}`, async ({
      page,
    }) => {
      await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
      const { close } = await begin(page, size);
      await openLine(page, 7);
      await page.locator('.inspector .edit-button').click();
      await expect(page.locator('.editor-text')).toBeVisible();
      await still(page);
      const button = marksButton(page);
      const narrow = W === 749;
      const more = page.locator('.inspector .editor-status .editor-status-more');
      const item = page.getByRole('menuitem', { name: /^Ver (mudanças|texto)$/ });
      if (narrow) {
        await expect(button).toHaveCount(0);
        await expect(more).toHaveAccessibleName('Mais ações do editor');
        await more.click();
        await expect(item).toHaveAttribute('aria-disabled', 'true');
        await item.click({ force: true });
        await page.keyboard.press('Escape');
      } else {
        await expect(button).toHaveText('Ver mudanças');
        await expect(button).toHaveAttribute('aria-disabled', 'true');
        await expect(button).toHaveAttribute('title', 'Nada mudou ainda: digite ou salve antes');
        await button.click({ force: true });
      }
      await expect(page.locator('.editor-marks')).toHaveCount(0);
      await page.locator('.editor-text').focus();
      await page.keyboard.type('hostil.md');
      await still(page);
      if (!narrow) await expect(button).not.toHaveAttribute('aria-disabled', 'true');
      await still(page);
      const selection = await page
        .locator('.editor-text')
        .evaluate((area: HTMLTextAreaElement) => [area.selectionStart, area.selectionEnd]);
      const before = await boxes(page);
      const tops = await editorTops(page);
      const shownBefore = await numbers(page);
      const buttonBox = narrow ? null : await button.boundingBox();
      if (narrow) {
        await more.click();
        await item.click();
      } else await button.click();
      await expect(page.locator('.editor-marks')).toBeVisible();
      await still(page);
      await expect(button).toHaveAttribute('aria-expanded', 'true');
      await expect(button).toHaveText('Voltar a editar');
      if (buttonBox) expect(await button.boundingBox()).toEqual(buttonBox);
      expect(await button.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(
        true,
      );
      const on = await boxes(page);
      expect(on).toEqual(before);
      await expect(statusText(page)).toHaveText('+1 −1');
      const rows = await marked(page);
      const removed = rows.findIndex((row) => row.kind === 'removed');
      expect(rows[removed]).toMatchObject({
        text: '[Ausente](ausente.md)',
        underlined: 'ausente',
        sign: '−',
        spoken: 'Excluída: ',
        line: undefined,
      });
      expect(rows[removed + 1]).toMatchObject({
        kind: 'added',
        line: 7,
        text: '[Ausente](hostil.md)',
        underlined: 'hostil',
        sign: '+',
        spoken: 'Incluída: ',
      });
      const muted = rows.find((row) => row.kind === 'same')!;
      expect(rows[removed].textColor).not.toBe(muted.textColor);
      for (const row of rows.filter((each) => each.sign)) {
        expect(row.signLeft!).toBeGreaterThanOrEqual(0);
        expect(row.signRight!).toBeLessThanOrEqual(12);
        expect(Math.abs(row.signMiddle! - (row.top + 9.9))).toBeLessThanOrEqual(TEXT);
      }
      const shownOn = await numbers(page);
      const sequence = shownOn.map((number) => number.n);
      expect(sequence).toEqual(sequence.map((_, index) => sequence[0] + index));
      for (const number of shownOn) {
        const old = shownBefore.find((each) => each.n === number.n);
        if (old) expect(Math.abs(number.right - old.right)).toBeLessThan(0.51);
      }
      const textX = await page.evaluate(() => {
        const textarea = document.querySelector<HTMLTextAreaElement>('.editor-text')!;
        return (
          textarea.getBoundingClientRect().left +
          parseFloat(getComputedStyle(textarea).paddingLeft) -
          document.querySelector('.inspector')!.getBoundingClientRect().left
        );
      });
      for (const row of rows) expect(row.codeLeft).toBeCloseTo(textX, 1);
      const lineHeight = 20;
      for (const row of rows.filter((each) => each.line)) {
        const shift = row.line! >= 7 ? lineHeight : 0;
        expect(
          Math.abs(row.top - (tops[row.line! - 1] + shift)),
          `line ${row.line}`,
        ).toBeLessThanOrEqual(TEXT);
      }
      const background = await page.evaluate(() => {
        let node: Element | null = document.querySelector('.editor-marks');
        let color = 'rgba(0, 0, 0, 0)';
        while (node && /rgba\(.*, 0\)$|transparent/.test(color)) {
          color = getComputedStyle(node).backgroundColor;
          node = node.parentElement;
        }
        return color;
      });
      const added = rows.find((row) => row.kind === 'added')!.signColor!;
      const gone = rows[removed].signColor!;
      expect([added, gone]).toEqual(['rgb(111, 211, 131)', 'rgb(217, 122, 95)']);
      expect(contrast(added, background)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(gone, background)).toBeGreaterThanOrEqual(4.5);
      measured[`toggle ${W} dark`] = {
        added: contrast(added, background),
        removed: contrast(gone, background),
      };
      const reading = await page.evaluate(() => {
        const box = document.querySelector<HTMLElement>('.editor-marks')!;
        const textarea = document.querySelector<HTMLTextAreaElement>('.editor-text')!;
        return {
          background: getComputedStyle(box).backgroundColor,
          outline: getComputedStyle(box).outlineStyle,
          field: getComputedStyle(textarea).visibility,
          focused: document.activeElement === textarea,
        };
      });
      expect(reading).toEqual({
        background: 'rgba(0, 0, 0, 0)',
        outline: 'none',
        field: 'hidden',
        focused: false,
      });
      await page.keyboard.type('nada');
      await page.keyboard.press('Backspace');
      await page.evaluate(() => {
        const rows = [...document.querySelectorAll('.marks-row')].sort(
          (a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top,
        );
        const at = rows.findIndex((row) => row.classList.contains('marks-removed'));
        const range = document.createRange();
        range.setStartBefore(rows[at - 1]);
        range.setEndAfter(rows[at + 2]);
        getSelection()!.removeAllRanges();
        getSelection()!.addRange(range);
        document.execCommand('copy');
      });
      const copied = await page.evaluate(() => navigator.clipboard.readText());
      expect(copied).toContain('[Skill](skills/triagem/SKILL.md)');
      expect(copied).toContain('[Ausente](hostil.md)');
      expect(copied).not.toContain('ausente.md');
      expect(copied).not.toMatch(/[+−]|\b7\b|Incluída|Excluída/);
      await page.keyboard.press('Escape');
      await expect(page.locator('.editor-marks')).toHaveCount(0);
      if (!narrow) await expect(button).toHaveAttribute('aria-expanded', 'false');
      await still(page);
      expect(await boxes(page)).toEqual(before);
      const back = await editorTops(page);
      for (const [index, top] of tops.entries())
        expect(Math.abs(back[index] - top)).toBeLessThanOrEqual(TEXT);
      expect(
        await page
          .locator('.editor-text')
          .evaluate((area: HTMLTextAreaElement) => [
            area.value.split('\n')[6],
            area.selectionStart,
            area.selectionEnd,
          ]),
      ).toEqual(['[Ausente](hostil.md)', ...selection]);
      await close();
    });

    test(`the count is that of the signs before and after saving and after Desfazer; saving moves nothing ${W}`, async ({
      page,
    }) => {
      const { close } = await begin(page, size);
      await fixLine7(page);
      await page.locator('.editor-text').press('Control+End');
      await page.keyboard.type('nota de teste\n');
      await still(page);
      await toggleMarks(page);
      await still(page);
      const room = await page.evaluate(() => {
        const area = document.querySelector('.inspector-scroll')!.getBoundingClientRect();
        const box = document.querySelector('.editor-marks')!.getBoundingClientRect();
        const line = document.querySelector<HTMLElement>('.editor-status')!;
        return {
          text: line.getBoundingClientRect().top - Math.max(area.top, box.top + 8),
          cut: [line, ...line.querySelectorAll('span:not(.visually-hidden), button')]
            .filter((part) => part.scrollWidth > part.clientWidth + 0.5)
            .map((part) => [part.className, part.scrollWidth, part.clientWidth]),
        };
      });
      expect(room.text).toBeGreaterThanOrEqual(158.4);
      expect(room.cut).toEqual([]);
      const overflow = page.locator('.editor-status .editor-status-more');
      if (await overflow.isVisible())
        await expect(overflow).toHaveAccessibleName('Mais ações do editor');
      const drawn = async () =>
        (await marked(page)).map((row) => [
          row.kind,
          row.line,
          Math.round(row.top * 10) / 10,
          row.text,
        ]);
      const signs = async () => {
        const area = page.locator('.inspector-scroll');
        const kept = await area.evaluate((element) => element.scrollTop);
        const seen = new Map<string, { at: number; sign: string; text: string }>();
        for (let top = 0; ; top += 100) {
          const at = await area.evaluate((element, value) => {
            element.scrollTop = value;
            return element.scrollTop;
          }, top);
          await still(page);
          for (const row of await marked(page))
            if (row.sign)
              seen.set(`${Math.round(row.top + at)} ${row.text}`, {
                at: row.top + at,
                sign: row.sign,
                text: row.text,
              });
          if (at < top) break;
        }
        await area.evaluate((element, value) => (element.scrollTop = value), kept);
        await still(page);
        const all = [...seen.values()].sort((a, b) => a.at - b.at);
        const of = (sign: string) => all.filter((row) => row.sign === sign).map((row) => row.text);
        return { plus: of('+').length, minus: of('−').length, added: of('+'), removed: of('−') };
      };
      const draft = await signs();
      await expect(statusText(page)).toHaveText(`+${draft.plus} −${draft.minus}`);
      expect([draft.plus, draft.minus]).toEqual([2, 1]);
      const rowsBefore = await drawn();
      await page.keyboard.press('Control+s');
      await expect.poll(() => said(page)).toContain('Salvo · +2 −1');
      await still(page);
      expect(await drawn()).toEqual(rowsBefore);
      expect(await signs()).toEqual(draft);
      await status(page).getByRole('button', { name: 'Desfazer' }).click();
      await expect.poll(() => said(page)).toContain('Gravação desfeita · +1 −2');
      await still(page);
      const undone = await signs();
      expect([undone.plus, undone.minus]).toEqual([1, 2]);
      expect(undone.added).toEqual(['[Ausente](ausente.md)']);
      expect(undone.removed).toEqual(['[Ausente](hostil.md)', 'nota de teste']);
      measured[`count-after-save ${W}`] = {
        draft: [draft.plus, draft.minus],
        undone: [undone.plus, undone.minus],
        text: room.text,
      };
      await close();
    });

    test(`with no change in view, the area slides to the nearest one ${W}`, async ({ page }) => {
      const more = Array.from({ length: 60 }, (_, index) => `Mais uma linha ${index + 1}.`);
      const root = compositionProject({
        'AGENTS.md': `${COMPOSITION_AGENTS}${more.join('\n')}\n`,
      });
      const { close } = await begin(page, size, { root });
      await page.locator('.inspector .edit-button').click();
      await expect(page.locator('.editor-text')).toBeVisible();
      await still(page);
      await page.locator('.editor-text').press('Control+End');
      await page.keyboard.type('fim do arquivo');
      await page.locator('.inspector-scroll').evaluate((area) => (area.scrollTop = 0));
      await still(page);
      await page.evaluate(() => {
        const area = document.querySelector<HTMLElement>('.inspector-scroll')!;
        const samples: [number, number][] = [];
        (window as unknown as { samples: typeof samples }).samples = samples;
        const start = performance.now();
        const step = (now: number) => {
          samples.push([now, area.scrollTop]);
          if (now - start < 1500) requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      });
      await toggleMarks(page);
      await still(page);
      const samples = await page.evaluate(
        () => (window as unknown as { samples: [number, number][] }).samples,
      );
      const end = samples.at(-1)![1];
      const moved = samples.filter(([, scroll]) => scroll !== samples[0][1]);
      const first = samples.indexOf(moved[0]);
      const last = samples.findIndex(([, scroll], index) => index >= first && scroll === end);
      const duration = samples[last][0] - samples[first - 1][0];
      expect(end).toBeGreaterThan(0);
      expect(duration).toBeGreaterThanOrEqual(140);
      expect(duration).toBeLessThanOrEqual(220);
      const inView = await page.evaluate(() => {
        const area = document.querySelector('.inspector-scroll')!.getBoundingClientRect();
        return [...document.querySelectorAll('.marks-added, .marks-removed')].some((row) => {
          const box = row.getBoundingClientRect();
          return box.top >= area.top && box.bottom <= area.bottom;
        });
      });
      expect(inView).toBe(true);
      measured[`slide-to-change ${W}`] = { scroll: end, duration: Math.round(duration) };
      await close();
    });

    test(`a long file with the changes in view draws few rows; past the budget, one block said whole ${W}`, async ({
      page,
    }) => {
      test.setTimeout(120000);
      const lines = Array.from({ length: 5000 }, (_, index) => `Linha ${index + 1}`);
      const root = editProject({ 'longo.md': `${lines.join('\n')}\n` }, 'longo');
      const { close } = await begin(page, size, { root, file: 'longo.md' });
      await page.locator('.inspector .edit-button').click();
      await expect(page.locator('.editor-text')).toBeVisible();
      await still(page);
      const fit = async () => {
        const area = (await page.locator('.inspector-scroll').boundingBox())!;
        expect(await page.locator('.marks-row').count()).toBeLessThanOrEqual(
          3 * Math.ceil(area.height / 20),
        );
      };
      await page.locator('.editor-text').evaluate((area: HTMLTextAreaElement, text) => {
        area.focus();
        area.setSelectionRange(0, 0);
        document.execCommand('insertText', false, text);
      }, 'Nova primeira linha\n');
      await toggleMarks(page);
      await still(page);
      await fit();
      await page.locator('.inspector-scroll').evaluate((area) => (area.scrollTop = 40000));
      await still(page);
      await fit();
      await page.keyboard.press('Escape');
      await page.locator('.editor-text').evaluate((area: HTMLTextAreaElement) => {
        const value = area.value
          .split('\n')
          .map((text, index) => (index > 1000 && index < 2300 ? `${text} mudada` : text))
          .join('\n');
        area.focus();
        area.select();
        document.execCommand('insertText', false, value);
      });
      await still(page);
      await toggleMarks(page);
      await still(page);
      await page.locator('.inspector-scroll').evaluate((area) => (area.scrollTop = 0));
      await still(page);
      await expect(page.locator('.marks-block')).toHaveCount(1);
      await expect(page.locator('.marks-block')).toContainText('substituídas em bloco');
      await expect.poll(() => said(page)).toContain('um bloco substituído');
      expect(
        await status(page).evaluate((line) =>
          [line, ...line.querySelectorAll('span:not(.visually-hidden), button')]
            .filter((part) => part.scrollWidth > part.clientWidth + 0.5)
            .map((part) => `${part.className} ${part.scrollWidth}>${part.clientWidth}`),
        ),
      ).toEqual([]);
      await fit();
      await close();
    });
  });
}

test('with the changes in view, the lines of the file keep the colours of their syntax, and a removed line its secondary colour', async ({
  page,
}) => {
  const root = editProject({ 'notas.md': '# Notas\n\nLeia o `guia` antes.\nLinha velha.\n' });
  const { close } = await begin(page, { width: 1536, height: 960 }, { root, file: 'notas.md' });
  await page.locator('.inspector .edit-button').click();
  const text = page.locator('.editor-text');
  await expect(text).toBeVisible();
  const colour = (locator: ReturnType<Page['locator']>) =>
    locator.first().evaluate((span) => getComputedStyle(span).color);
  const layer = page.locator('.inspector .editor-code');
  const [heading, code] = [
    await colour(layer.locator('.syn-heading:not(.syn-mark)')),
    await colour(layer.locator('.syn-code')),
  ];
  await text.evaluate((area: HTMLTextAreaElement) => {
    const at = area.value.indexOf('velha');
    area.focus();
    area.setSelectionRange(at, at + 'velha'.length);
    document.execCommand('insertText', false, 'novo');
  });
  await toggleMarks(page);
  const view = page.locator('.inspector .editor-marks');
  await expect(view).toBeVisible();
  expect(await colour(view.locator('.syn-heading:not(.syn-mark)'))).toBe(heading);
  expect(await colour(view.locator('.syn-code'))).toBe(code);
  const removed = view.locator('.marks-removed');
  await expect(removed).toContainText('Linha velha.');
  await expect(removed.locator('[class*="syn-"]')).toHaveCount(0);
  await expect(view.locator('.marks-added u')).toHaveText('novo');
  await expect(removed.locator('u')).toHaveText('velha');
  await close();
});

test('switching ten times moves no line and keeps the draft (and the file has no diff dialog)', async ({
  page,
}) => {
  const { close } = await begin(page, WINDOWS[0]);
  await fixLine7(page);
  const tops = await editorTops(page);
  const scroll = await page.locator('.inspector-scroll').evaluate((area) => area.scrollTop);
  for (let index = 0; index < 10; index++) {
    await toggleMarks(page);
    await expect(page.locator('.editor-marks')).toHaveCount(index % 2 ? 0 : 1);
  }
  await still(page);
  expect(await page.locator('.inspector-scroll').evaluate((area) => area.scrollTop)).toBe(scroll);
  const back = await editorTops(page);
  for (const [index, top] of tops.entries())
    expect(Math.abs(back[index] - top)).toBeLessThanOrEqual(TEXT);
  await expect(page.locator('.editor-text')).toHaveValue(
    COMPOSITION_AGENTS.replace('(ausente.md)', '(hostil.md)'),
  );
  await expect(page.locator('.status-bar [data-key="editing"]')).toContainText('1 não salvo');
  await page.keyboard.press('Control+s');
  await expect(statusText(page)).toContainText('Salvo');
  await expect(page.getByRole('button', { name: /Diferenças|Ver diferenças/ })).toHaveCount(0);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await close();
});

test('nothing changed: the button is unavailable and says why; a conflict from another program turns the changes off and says why', async ({
  page,
}) => {
  const { root, close } = await begin(page, WINDOWS[0]);
  await page.locator('.inspector .edit-button').dblclick();
  await expect(page.locator('.editor-text')).toBeVisible();
  await expect(page.locator('.editor-marks')).toHaveCount(0);
  await expect(marksButton(page)).toHaveAttribute('aria-expanded', 'false');
  await expect(marksButton(page)).toHaveAttribute(
    'title',
    'Nada mudou ainda: digite ou salve antes',
  );
  await page.locator('.editor-text').press('Control+End');
  await page.keyboard.type('meu texto');
  await toggleMarks(page);
  await expect(page.locator('.editor-marks')).toBeVisible();
  const file = join(root, 'AGENTS.md');
  writeFileSync(file, readFileSync(file, 'utf8').replace('# Aurora', '# Aurora (outro programa)'));
  await page.locator('.app-header .reread-button').click();
  await expect(statusText(page)).toContainText('Mudou no disco desde que você abriu');
  await expect(page.locator('.editor-marks')).toHaveCount(0);
  await expect(marksButton(page)).toHaveAttribute('aria-disabled', 'true');
  await expect(marksButton(page)).toHaveAttribute('title', 'Resolva o conflito antes');
  await expect(page.locator('.editor-text')).toHaveValue(/meu texto$/);
  await status(page).getByRole('button', { name: 'Resolver…' }).click();
  const dialog = page.getByRole('dialog', { name: 'O arquivo mudou no disco' });
  expect(
    await dialog
      .locator('.diff-sign.added')
      .first()
      .evaluate((sign) => getComputedStyle(sign).color),
  ).toBe('rgb(111, 211, 131)');
  await page.keyboard.press('Escape');
  await close();
});

test('the first and the last line removed, and a change of trailing space only', async ({
  page,
}) => {
  const { close } = await begin(page, WINDOWS[0]);
  await page.locator('.inspector .edit-button').click();
  await expect(page.locator('.editor-text')).toBeVisible();
  const lines = COMPOSITION_AGENTS.split('\n');
  const changed = [...lines.slice(1, -2), lines.at(-1)!];
  changed[1] = `${changed[1]} `;
  await page.locator('.editor-text').evaluate((area: HTMLTextAreaElement, value) => {
    area.focus();
    area.select();
    document.execCommand('insertText', false, value);
  }, changed.join('\n'));
  await toggleMarks(page);
  await still(page);
  const rows = await marked(page);
  expect(rows[0]).toMatchObject({ kind: 'removed', text: lines[0], line: undefined, sign: '−' });
  expect(rows[1]).toMatchObject({ kind: 'same', line: 1 });
  const space = rows.findIndex((row) => row.kind === 'removed' && row.text === lines[2]);
  expect(rows[space + 1]).toMatchObject({
    kind: 'added',
    line: 2,
    text: `${lines[2]} `,
    underlined: ' ',
  });
  const last = rows.findIndex((row) => row.text === lines.at(-2));
  expect(rows[last]).toMatchObject({ kind: 'removed', line: undefined });
  await expect(statusText(page)).toHaveText('+1 −3');
  expect(rows.filter((row) => row.sign === '+')).toHaveLength(1);
  expect(rows.filter((row) => row.sign === '−')).toHaveLength(3);
  await page.keyboard.press('Escape');
  await runMoreAction(page, 'Ativar tema claro');
  await toggleMarks(page);
  await still(page);
  const light = await marked(page);
  expect(light.find((row) => row.sign === '+')!.signColor).toBe('rgb(11, 107, 30)');
  expect(light.find((row) => row.sign === '−')!.signColor).toBe('rgb(163, 54, 31)');
  await close();
});
