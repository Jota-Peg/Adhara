import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { join } from 'node:path';
import { contrast, openObservations, toneColor } from './helpers';
import { editProject, enableEditing, openForEditing, pickFile, startEditing } from './edit-helpers';
import { runMoreAction } from './more-menu';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem('aae-layout'))
      localStorage.setItem(
        'aae-layout',
        JSON.stringify({ inspector: true, bottom: false, inspectorWidth: 760 }),
      );
  });
});

const AGENTS = `---
name: orders-api
description: "a: b"
---
# Orders API

Read **the release steps** and *the notes* before \`npm run release\`; see [release](docs/release.md) and @docs/release.md.
Broken on purpose: [gone](docs/gone.md).

- [x] done ~~old~~
> quoted

\`\`\`json
{ "a": [1, true, null] }
\`\`\`

\`\`\`text
plain block
\`\`\`

<!-- a comment -->
Wide: 🧑‍💻 日本語 é and a long path ${'x'.repeat(160)}
\tTab\tin the middle
Operators: != -> ../ === =>
`;

const SETTINGS = `{
  "permissions": { "allow": ["Read(./documentos/uma-configuracao-muito-longa-que-passa-de-oitenta-caracteres/arquivo.md)"] },
  "ok": true
}
`;

function project() {
  return editProject({
    'AGENTS.md': AGENTS,
    'docs/release.md': '# Release\n',
    'settings.json': SETTINGS,
  });
}

const readText = (page: Page) => page.locator('.inspector .source-code');
const line = (page: Page, number: number) => readText(page).locator(`[data-line="${number}"] code`);

async function platformFonts(page: Page, selector: string) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('DOM.enable');
  await cdp.send('CSS.enable');
  const { root } = await cdp.send('DOM.getDocument', { depth: -1 });
  const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector });
  const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId });
  await cdp.detach();
  return fonts.map((font) => `${font.familyName} ${font.isCustomFont}`);
}

const metric = (locator: Locator) =>
  locator.evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      size: style.fontSize,
      line: style.lineHeight,
      family: style.fontFamily,
      ligatures: style.fontVariantLigatures,
      features: style.fontFeatureSettings,
    };
  });

for (const [width, height] of [
  [1512, 671],
  [749, 396],
]) {
  test(`the text of a file in the bundled monospace, 13 px on a 20 px line, read and edited, at ${width}×${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    const root = project();
    const cleanup = await openForEditing(page, root);
    await enableEditing(page, root);
    try {
      await page.reload();
      await pickFile(page, join(root, 'AGENTS.md'));
      await expect(line(page, 5)).toHaveText('# Orders API');
      const read = await metric(line(page, 5));
      expect(read).toMatchObject({ size: '13px', line: '20px', ligatures: 'none' });
      expect(read.family).toMatch(/^"JetBrains Mono Variable"/);
      expect(read.features).toContain('"calt" 0');
      expect(await platformFonts(page, '.inspector .source-code [data-line="5"] code')).toEqual([
        'JetBrains Mono true',
      ]);
      const text = await startEditing(page, 'AGENTS.md');
      const edited = await metric(text);
      expect(edited).toMatchObject({ size: '13px', line: '20px', ligatures: 'none' });
      expect(edited.family).toBe(read.family);
      expect(edited.features).toContain('"calt" 0');
      const layer = page.locator('.inspector .editor-code > div').nth(4);
      await expect(layer).toHaveText('# Orders API');
      expect(await metric(layer)).toEqual(edited);
      expect(await platformFonts(page, '.inspector .editor-code > div:nth-child(5)')).toEqual([
        'JetBrains Mono true',
      ]);
    } finally {
      await cleanup();
    }
  });
}

test('letters of one width in every weight and style, and the operators as written', async ({
  page,
}) => {
  const root = project();
  const cleanup = await openForEditing(page, root);
  try {
    await pickFile(page, join(root, 'AGENTS.md'));
    await expect(line(page, 5)).toHaveText('# Orders API');
    const widths = await line(page, 5).evaluate((code) => {
      const measure = (text: string, style: string) => {
        const probe = document.createElement('span');
        probe.textContent = text;
        probe.setAttribute('style', `white-space:pre;${style}`);
        code.append(probe);
        const width = probe.getBoundingClientRect().width;
        probe.remove();
        return width;
      };
      const forty = 'The quick brown fox, 0123456789 {}[]:"@!';
      const ch = measure('0'.repeat(100), '') / 100;
      return {
        ch,
        styles: [
          '',
          'font-weight:600',
          'font-style:italic',
          'font-weight:600;font-style:italic',
        ].map((style) => measure(forty, style) / ch),
        operators: ['!=', '->', '../', '===', '=>', '<='].map((text) => measure(text, '') / ch),
      };
    });
    expect(widths.ch).toBeCloseTo(7.8, 1);
    for (const each of widths.styles) expect(each).toBeCloseTo(40, 2);
    expect(widths.operators.map(Math.round)).toEqual([2, 2, 3, 3, 2, 2]);
  } finally {
    await cleanup();
  }
});

test('prose wraps at 80 characters, a JSON file at the width of the inspector, read and edited', async ({
  page,
}) => {
  const root = project();
  const cleanup = await openForEditing(page, root);
  await enableEditing(page, root);
  try {
    await page.reload();
    const eighty = 80 * 7.8;
    await pickFile(page, join(root, 'AGENTS.md'));
    const inspector = await page.locator('.inspector').boundingBox();
    expect(inspector!.width).toBe(760);
    const wide = line(page, 22);
    await expect(wide).toContainText('Wide:');
    const read = await wide.boundingBox();
    expect(read!.width).toBeLessThanOrEqual(eighty + 0.5);
    expect(read!.height).toBeGreaterThan(20);
    const field = (await startEditing(page, 'AGENTS.md')).evaluate((area) => {
      const style = getComputedStyle(area);
      return area.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    });
    expect(await field).toBeCloseTo(eighty, 0);
    const layer = await page.locator('.inspector .editor-code').boundingBox();
    expect(layer!.width).toBeCloseTo(eighty, 0);
    await page.getByRole('button', { name: 'Fechar editor', exact: true }).click();

    await pickFile(page, join(root, 'settings.json'));
    const json = await line(page, 2).boundingBox();
    expect(json!.width).toBeGreaterThan(eighty + 40);
    const jsonField = await (
      await startEditing(page, 'settings.json')
    ).evaluate((area) => {
      const style = getComputedStyle(area);
      return area.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    });
    expect(jsonField).toBeGreaterThan(eighty + 40);
  } finally {
    await cleanup();
  }
});

function oklab(color: string) {
  const [r, g, b] = color
    .match(/[\d.]+/g)!
    .slice(0, 3)
    .map((value) => Number(value) / 255)
    .map((value) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const lab = [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
  return {
    lab,
    chroma: Math.hypot(lab[1], lab[2]),
    hue: ((Math.atan2(lab[2], lab[1]) * 180) / Math.PI + 360) % 360,
  };
}

const distance = (a: string, b: string) => {
  const [x, y] = [oklab(a).lab, oklab(b).lab];
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
};

async function roleColours(page: Page, scope: string) {
  return page.evaluate((scope) => {
    const roles = [
      'heading',
      'mark',
      'strong',
      'emphasis',
      'code',
      'url',
      'import',
      'comment',
      'task',
      'fence',
      'html',
      'key',
      'string',
      'number',
      'literal',
      'punct',
      'block',
    ];
    const found: { role: string; color: string; background: string }[] = [];
    for (const role of roles) {
      const span = document.querySelector(`${scope} .syn-${role}`);
      if (!span) continue;
      let node: Element | null = span;
      let background = 'rgba(0, 0, 0, 0)';
      while (node && /rgba\(.*, 0\)$|transparent/.test(background)) {
        background = getComputedStyle(node).backgroundColor;
        node = node.parentElement;
      }
      found.push({ role, color: getComputedStyle(span).color, background });
    }
    return { plain: getComputedStyle(document.querySelector(scope)!).color, found };
  }, scope);
}

test('the syntax colours: cool hues, at least 4.5:1 on the text, the field and a highlighted line, apart from the alert tones', async ({
  page,
}) => {
  const root = project();
  const cleanup = await openForEditing(page, root);
  await enableEditing(page, root);
  try {
    await page.reload();
    for (const [theme, next] of [
      ['dark', 'claro'],
      ['light', 'escuro'],
    ]) {
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await pickFile(page, join(root, 'AGENTS.md'));
      const tones = [await toneColor(page, 'problem'), await toneColor(page, 'warning')];
      const hues = new Set<string>();
      const check = (where: string, { plain, found }: Awaited<ReturnType<typeof roleColours>>) => {
        expect(found.length, where).toBeGreaterThan(10);
        for (const { role, color, background } of found) {
          expect(contrast(color, background), `${theme} ${where} ${role}`).toBeGreaterThanOrEqual(
            4.5,
          );
          if (color === plain) continue;
          hues.add(color);
          const { hue } = oklab(color);
          expect(hue, `${theme} ${where} ${role} hue`).toBeGreaterThanOrEqual(180);
          expect(hue, `${theme} ${where} ${role} hue`).toBeLessThanOrEqual(300);
          for (const tone of tones)
            expect(
              distance(color, tone),
              `${theme} ${where} ${role} ≠ ${tone}`,
            ).toBeGreaterThanOrEqual(0.1);
        }
      };
      check('read', await roleColours(page, '.inspector .source-code'));
      await (await openObservations(page)).locator('button.file-observation-line').first().click();
      const highlighted = page.locator('.inspector .highlight-line');
      await expect(highlighted).toContainText('docs/gone.md');
      const onLine = (await roleColours(page, '.inspector .highlight-line')).found;
      expect(onLine.map((each) => each.role)).toEqual(expect.arrayContaining(['mark', 'url']));
      onLine.push({
        role: 'number',
        ...(await highlighted.evaluate((line) => ({
          color: getComputedStyle(line.querySelector(':scope > span')!).color,
          background: getComputedStyle(line).backgroundColor,
        }))),
      });
      for (const { role, color, background } of onLine)
        expect(contrast(color, background), `${theme} highlighted ${role}`).toBeGreaterThanOrEqual(
          4.5,
        );
      await startEditing(page, 'AGENTS.md');
      check('field', await roleColours(page, '.inspector .editor-code'));
      expect([...hues], theme).toHaveLength(3);
      await page.getByRole('button', { name: 'Fechar editor', exact: true }).click();
      await runMoreAction(page, `Ativar tema ${next}`);
    }
  } finally {
    await cleanup();
  }
});

test('the roles change only colour, weight, style and decoration, and the layer lays out Markdown as the field does', async ({
  page,
}) => {
  const offenders = await page.evaluate(() => {
    const changes = [
      'font-size',
      'font-family',
      'letter-spacing',
      'word-spacing',
      'padding',
      'margin',
      'border',
      'display',
      'position',
      'font-stretch',
    ];
    const found: string[] = [];
    const visit = (rules: CSSRuleList) => {
      for (const rule of rules) {
        if (rule instanceof CSSStyleRule && /\.syn-/.test(rule.selectorText))
          for (const property of changes)
            if (
              rule.style.getPropertyValue(property) ||
              [...rule.style].some((name) => name.startsWith(`${property}-`))
            )
              found.push(`${rule.selectorText} ${property}`);
        if ('cssRules' in rule) visit((rule as CSSGroupingRule).cssRules);
      }
    };
    for (const sheet of document.styleSheets) visit(sheet.cssRules);
    return found;
  });
  expect(offenders).toEqual([]);

  const root = project();
  const cleanup = await openForEditing(page, root);
  await enableEditing(page, root);
  try {
    await page.reload();
    await pickFile(page, join(root, 'AGENTS.md'));
    const text = await startEditing(page, 'AGENTS.md');
    await expect(text).toHaveClass(/is-coded/);
    const layer = page.locator('.inspector .editor-code');
    await expect(layer.locator('.syn-strong').first()).toBeVisible();
    const plain = await layer.evaluate((box) => getComputedStyle(box).color);
    await text.evaluate((area) => area.blur());
    const ends = await layer.evaluate((box) => {
      const copy = box.cloneNode(true) as HTMLElement;
      for (const each of copy.children) each.textContent = each.textContent;
      copy.classList.add('pixel-copy');
      box.after(copy);
      const rects = (element: Element) =>
        [...element.children].map((each) => {
          const range = document.createRange();
          range.selectNodeContents(each);
          const ends = new Map<number, number>();
          for (const rect of range.getClientRects()) {
            const top = Math.round(rect.top);
            ends.set(top, Math.max(ends.get(top) ?? 0, rect.right));
          }
          return [...ends].sort((a, b) => a[0] - b[0]);
        });
      const measured = { spans: rects(box), plain: rects(copy) };
      box.style.visibility = 'hidden';
      return measured;
    });
    expect(ends.spans.map((each) => each.map(([top]) => top))).toEqual(
      ends.plain.map((each) => each.map(([top]) => top)),
    );
    const drift = ends.spans.flatMap((each, index) =>
      each.map(([, right], visual) => Math.abs(right - ends.plain[index][visual][1])),
    );
    expect(Math.max(...drift)).toBeLessThanOrEqual(0.5);
    await page.addStyleTag({ content: '.editor-text { caret-color: transparent !important; }' });
    const lines = page.locator('.inspector .editor-lines');
    const copy = await lines.screenshot();
    await page.addStyleTag({
      content: `.editor-text.is-coded { color: ${plain} !important; } .pixel-copy { visibility: hidden; }`,
    });
    const own = await lines.screenshot();
    expect(own.equals(copy), 'the layer and the field draw the same pixels').toBe(true);
  } finally {
    await cleanup();
  }
});
