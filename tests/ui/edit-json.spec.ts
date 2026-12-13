import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { selectFile } from './helpers';
import {
  editProject,
  editorText,
  enableEditing,
  openForEditing,
  outcome,
  outcomeText,
  startEditing,
} from './edit-helpers';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem('aae-layout'))
      localStorage.setItem(
        'aae-layout',
        JSON.stringify({ inspector: true, bottom: false, bottomHeight: 420 }),
      );
  });
});

const SETTINGS = `{
  "$schema": "https://json.schemastore.org/claude-code-settings.json",
  "permissions": {
    "allow": ["Bash(npm run test:*)", "Read(./documentos/configuração-muito-longa-que-quebra-a-linha/arquivo.md)"],
    "deny": ["Read(./.env)"]
  },
\t"env": { "PALAVRA": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" },
  "hooks": { "Stop": [{ "hooks": [{ "type": "command", "command": "echo 完成 🎉 && true" }] }] },
  "n": -12.5e+3, "ok": true, "nada": null
}
`;

function project() {
  return editProject({
    'AGENTS.md': '# Agentes\n',
    'settings.json': SETTINGS,
    '.mcp.json': '{\n  // servers\n  "mcpServers": {},\n}\n',
    'config.toml':
      '# Codex\nmodel = "o3" # the model\n\n[mcp_servers.docs]\ncommand = "npx"\nargs = ["-y", \'x\']\n',
    'dados.json': '{"a": [1, 2]}\n',
  });
}

async function openEditor(page: Page, root: string, name: string) {
  await selectFile(page, join(root, name));
  return startEditing(page, name);
}

test('a JSON file: its text drawn behind the field by syntax roles, in the place the field lays it out, pixel for pixel', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const root = project();
  const cleanup = await openForEditing(page, root);
  await enableEditing(page, root);
  try {
    await page.reload();
    const text = await openEditor(page, root, 'settings.json');
    await expect(text).toHaveValue(SETTINGS);
    await expect(text).toHaveClass(/is-coded/);
    const layer = page.locator('.inspector .editor-code');
    await expect(layer).toHaveAttribute('aria-hidden', 'true');
    await expect(layer.locator('> div').first()).toHaveText('{');
    expect(await text.evaluate((area) => getComputedStyle(area).color)).toBe('rgba(0, 0, 0, 0)');
    const mark = await page
      .locator('.inspector .editor-gutter > span:not(.is-current, .is-pointed)')
      .first()
      .evaluate((number) => getComputedStyle(number).color);
    const colour = (selector: string) =>
      layer
        .locator(selector)
        .first()
        .evaluate((span) => getComputedStyle(span).color);
    await expect(layer.locator('.syn-punct').first()).toHaveText('{');
    expect(await colour('.syn-punct')).toBe(mark);
    await expect(layer.locator('.syn-key').first()).toHaveText('"$schema"');
    const [key, string, plain] = [
      await colour('.syn-key'),
      await colour('.syn-string'),
      await layer.evaluate((box) => getComputedStyle(box).color),
    ];
    expect(new Set([mark, key, string, plain]).size).toBe(4);
    await expect(layer.locator('.syn-literal')).toHaveText(['true', 'null']);
    expect(await colour('.syn-literal')).toBe(plain);
    expect(
      await layer.evaluate((box) =>
        [...box.querySelectorAll('span')].every(
          (span) => getComputedStyle(span).fontWeight === '400',
        ),
      ),
    ).toBe(true);

    await text.evaluate((area) => area.blur());
    await page.addStyleTag({ content: '.editor-text { caret-color: transparent !important; }' });
    const heights = await layer.evaluate((box) => {
      const copy = box.cloneNode(true) as HTMLElement;
      for (const line of copy.children) line.textContent = line.textContent;
      copy.classList.add('pixel-copy');
      box.after(copy);
      box.style.visibility = 'hidden';
      const measure = (element: Element) =>
        [...element.children].map((line) => line.getBoundingClientRect().height);
      return { spans: measure(box), plain: measure(copy) };
    });
    expect(heights.spans).toEqual(heights.plain);
    expect(heights.plain.some((height) => height > 30)).toBe(true);
    const lines = page.locator('.inspector .editor-lines');
    const drawn = await lines.screenshot();
    await page.addStyleTag({
      content: `.editor-text.is-coded { color: ${plain} !important; } .pixel-copy { visibility: hidden; }`,
    });
    const own = await lines.screenshot();
    expect(own.equals(drawn), 'the layer and the field draw the same pixels').toBe(true);
    expect(errors).toEqual([]);
  } finally {
    await cleanup();
  }
});

test('the keys of a JSON file: pairs, indent on Enter and Tab, Ctrl+Z step by step, and Esc then Tab leaves the text', async ({
  page,
}) => {
  const root = editProject({ 'AGENTS.md': '# Agentes\n', 'hooks.json': '{}\n' });
  const cleanup = await openForEditing(page, root);
  await enableEditing(page, root);
  try {
    await page.reload();
    const text = await openEditor(page, root, 'hooks.json');
    await text.evaluate((area: HTMLTextAreaElement) => area.setSelectionRange(1, 1));
    await page.keyboard.press('Enter');
    await expect(text).toHaveValue('{\n  \n}\n');
    await page.keyboard.type('"hooks": [');
    await expect(text).toHaveValue('{\n  "hooks": []\n}\n');
    await page.keyboard.press('Enter');
    await page.keyboard.type('1');
    const typed = '{\n  "hooks": [\n    1\n  ]\n}\n';
    await expect(text).toHaveValue(typed);
    await page.keyboard.type(', [');
    await expect(text).toHaveValue('{\n  "hooks": [\n    1, []\n  ]\n}\n');
    await page.keyboard.press('Backspace');
    await page.keyboard.press('Backspace');
    await page.keyboard.press('Backspace');
    await expect(text).toHaveValue(typed);
    const steps: string[] = [];
    for (let index = 0; index < 30 && (await text.inputValue()) !== '{}\n'; index++) {
      await page.keyboard.press('Control+z');
      steps.push(await text.inputValue());
    }
    expect(steps.at(-1)).toBe('{}\n');
    expect(steps.length).toBeGreaterThan(3);
    for (let index = 0; index < steps.length; index++) await page.keyboard.press('Control+Shift+z');
    await expect(text).toHaveValue(typed);
    await text.evaluate((area: HTMLTextAreaElement) => area.setSelectionRange(2, 17));
    await page.keyboard.press('Tab');
    await expect(text).toHaveValue('{\n    "hooks": [\n      1\n  ]\n}\n');
    await page.keyboard.press('Shift+Tab');
    await expect(text).toHaveValue(typed);
    await page.keyboard.press('Tab');
    await expect(text).toBeFocused();
    await page.keyboard.press('Escape');
    await page.keyboard.press('Tab');
    await expect(text).not.toBeFocused();
    await text.focus();
    await page.keyboard.press('Control+s');
    await expect(outcome(page)).toContainText('Gravado');
    expect(readFileSync(join(root, 'hooks.json'), 'utf8')).toBe(await text.inputValue());
  } finally {
    await cleanup();
  }
});

test('invalid JSON: its line number and place in the problem tone, the line and column in the state line; the server refuses and the file stays', async ({
  page,
}) => {
  const root = editProject({ 'AGENTS.md': '# Agentes\n', 'settings.json': '{\n  "a": 1\n}\n' });
  const cleanup = await openForEditing(page, root);
  await enableEditing(page, root);
  try {
    await page.reload();
    const text = await openEditor(page, root, 'settings.json');
    await text.evaluate((area: HTMLTextAreaElement) => area.setSelectionRange(10, 10));
    await page.keyboard.press('Enter');
    await page.keyboard.type('"b": 2');
    await expect(text).toHaveValue('{\n  "a": 1\n  "b": 2\n}\n');
    const status = outcome(page);
    await expect(status).toContainText('JSON inválido: linha 3, coluna 3');
    const problem = await status
      .locator('.editor-status-tone.tone-problem')
      .evaluate((lead) => getComputedStyle(lead).color);
    const number = page.locator('.inspector .editor-gutter > span.is-error');
    await expect(number).toHaveText('3');
    expect(await number.evaluate((span) => getComputedStyle(span).color)).toBe(problem);
    const place = page.locator('.inspector .editor-code u.code-error');
    await expect(place).toHaveText('"');
    expect(await place.evaluate((mark) => getComputedStyle(mark).textDecorationColor)).toBe(
      problem,
    );
    await expect(status.locator('svg')).toHaveCount(0);

    await page.keyboard.press('Control+s');
    await expect(status).toContainText('Não gravado · JSON inválido: linha 3, coluna 3');
    await expect(status.locator('.editor-status-text')).toHaveAttribute(
      'title',
      'O texto não é JSON válido: linha 3, coluna 3. Nada foi gravado.',
    );
    expect(readFileSync(join(root, 'settings.json'), 'utf8')).toBe('{\n  "a": 1\n}\n');

    await text.evaluate((area: HTMLTextAreaElement) => area.setSelectionRange(10, 10));
    await page.keyboard.type(',');
    await expect(place).toHaveCount(0);
    await expect(number).toHaveCount(0);
    await expect(status).not.toContainText('JSON inválido');
    await expect(status.locator('.tone-problem')).toHaveCount(0);
    await page.keyboard.press('Control+s');
    await expect(status).toContainText('Gravado');
    expect(readFileSync(join(root, 'settings.json'), 'utf8')).toBe('{\n  "a": 1,\n  "b": 2\n}\n');
    await editorText(page, 'settings.json').fill('{"a": NaN}\n');
    await expect(status).toContainText('JSON inválido: linha 1, coluna 7');
    await page.keyboard.press('Control+s');
    await expect(status).toContainText('Não gravado · JSON inválido: linha 1, coluna 7');
    await text.evaluate((area: HTMLTextAreaElement) => area.setSelectionRange(0, 0));
    await page.keyboard.type(' ');
    await expect(status).toContainText('JSON inválido: linha 1, coluna 8');
    await expect(status).not.toContainText('Não gravado');
    await text.fill('{\n  "a": 1,\n  "b": 2\n}\n');
    await expect(status).not.toContainText('JSON inválido');
  } finally {
    await cleanup();
  }
});

test('never worse: a JSON file that was not strict JSON on disk is saved without a check, and the state line says so', async ({
  page,
}) => {
  const root = project();
  const cleanup = await openForEditing(page, root);
  await enableEditing(page, root);
  try {
    await page.reload();
    const text = await openEditor(page, root, '.mcp.json');
    const status = outcome(page);
    await expect(outcomeText(page)).toHaveText('JSON não estrito: grava sem conferir');
    await expect(status.locator('.tone-problem, .tone-warning')).toHaveCount(0);
    await text.fill('{\n  // servers\n  "mcpServers": { "docs": {} },\n}\n');
    await expect(page.locator('.inspector .editor-code u.code-error')).toHaveCount(0);
    await page.keyboard.press('Control+s');
    await expect(status).toContainText('Gravado');
    expect(readFileSync(join(root, '.mcp.json'), 'utf8')).toBe(
      '{\n  // servers\n  "mcpServers": { "docs": {} },\n}\n',
    );
    await selectFile(page, join(root, 'dados.json'));
    await expect(page.locator('.inspector .edit-button')).toHaveAttribute('aria-disabled', 'true');
    await openEditor(page, root, 'AGENTS.md');
    await expect(editorText(page, 'AGENTS.md')).toHaveClass(/is-coded/);
    await expect(page.locator('.inspector .editor-code .syn-heading')).toHaveText([
      '#',
      ' Agentes',
    ]);
  } finally {
    await cleanup();
  }
});

test('the read-only text of JSON and TOML in the inspector: the structure and comments in the colour of marks, a TOML table name in the second weight', async ({
  page,
}) => {
  const root = project();
  const cleanup = await openForEditing(page, root);
  try {
    await page.reload();
    await selectFile(page, join(root, 'config.toml'));
    const code = page.locator('.inspector .source-code');
    await expect(code).toContainText('[mcp_servers.docs]');
    const quiet = code.locator('.code-quiet');
    await expect(quiet.first()).toHaveText('# Codex');
    await expect(code.locator('[data-line="2"] .code-quiet').last()).toHaveText('# the model');
    const header = code.locator('.code-header');
    await expect(header).toHaveText('mcp_servers.docs');
    expect(await header.evaluate((span) => getComputedStyle(span).fontWeight)).toBe('600');
    await expect(code.locator('[data-line="6"] code')).toHaveText('args = ["-y", \'x\']');
    await selectFile(page, join(root, 'dados.json'));
    await expect(code.locator('[data-line="1"] code')).toHaveText('{"a": [1, 2]}');
    await expect(code.locator('[data-line="1"] .syn-punct')).toHaveText([
      '{',
      ':',
      '[',
      ',',
      ']',
      '}',
    ]);
    await expect(code.locator('[data-line="1"] .syn-key')).toHaveText('"a"');
  } finally {
    await cleanup();
  }
});
