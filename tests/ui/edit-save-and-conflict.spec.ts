import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { linkSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { auditRow, showAudit } from './audit-list';
import { newProfile, openObservations, selectFile } from './helpers';
import {
  editProject,
  editorText,
  enableEditing,
  openForEditing,
  openLine,
  outcome,
  outcomeText,
  selection,
  startEditing,
} from './edit-helpers';

const files = {
  'AGENTS.md': '# Projeto\n[Guia](guia.md)\n',
  'guia.md': '# Guia\n\nUm.\n\nLeia [o anexo](anexo-ausente.md) depois.\n\nFim.\n',
};

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem('aae-layout'))
      localStorage.setItem(
        'aae-layout',
        JSON.stringify({ inspector: true, bottom: false, bottomHeight: 420 }),
      );
  });
});

async function editing(page: Page, extra: Record<string, string> = {}) {
  const root = editProject({ ...files, ...extra });
  const cleanup = await openForEditing(page, root);
  await enableEditing(page, root);
  await page.reload();
  return { root, file: join(root, 'guia.md'), cleanup };
}

const focused = (page: Page) =>
  page.evaluate(() => {
    const active = document.activeElement;
    return active ? `${active.tagName}.${active.className}` : 'none';
  });

test('Ctrl+End followed by Enter in Markdown preserves the final CRLF through save and undo', async ({
  page,
}) => {
  const original = '\uFEFF# Guia\r\n';
  const { file, cleanup } = await editing(page, { 'guia.md': original });
  try {
    await selectFile(page, file);
    const count = page.locator('.inspector .file-lines');
    await expect(count).toHaveText('1 linha');
    const text = await startEditing(page, 'guia.md');
    await text.press('Control+End');
    await expect(outcomeText(page)).toHaveText('O arquivo termina com uma quebra de linha.');
    await expect(count).toHaveText('1 linha');
    await text.press('Enter');
    await expect(count).toHaveText('2 linhas');
    await text.press('Control+z');
    await expect(text).toHaveValue('# Guia\n');
    await text.press('Control+Home');
    await text.press('Control+Shift+End');
    expect(
      await text.evaluate((el: HTMLTextAreaElement) =>
        el.value.slice(el.selectionStart, el.selectionEnd),
      ),
    ).toBe('# Guia\n');
    await text.press('Control+End');
    await text.press('Enter');
    await text.pressSequentially('Teste');
    await expect(text).toHaveValue('# Guia\nTeste\n', { timeout: 1500 });
    await expect(count).toHaveText('2 linhas');
    await text.press('Control+s');
    await expect(outcomeText(page)).toContainText('Salvo');
    await expect(outcome(page)).not.toContainText('Quebra de linha no fim removida');
    expect(readFileSync(file, 'utf8')).toBe(original + 'Teste\r\n');
    await outcome(page).getByRole('button', { name: 'Desfazer' }).click();
    await expect(outcomeText(page)).toContainText('Gravação desfeita');
    await expect(count).toHaveText('1 linha');
    expect(readFileSync(file, 'utf8')).toBe(original);
    await text.press('Control+End');
    await text.press('Shift+Enter');
    await text.pressSequentially('Teste');
    await expect(count).toHaveText('3 linhas');
    await expect(text).toHaveValue('# Guia\n\nTeste');
    await text.press('Control+s');
    await expect(outcome(page)).toContainText('Quebra de linha no fim removida');
    expect(readFileSync(file, 'utf8')).toBe(original + '\r\nTeste');
    await outcome(page).getByRole('button', { name: 'Desfazer' }).click();
    await expect(outcomeText(page)).toContainText('Gravação desfeita');
    expect(readFileSync(file, 'utf8')).toBe(original);
    await text.fill('Guide');
    await text.press('Control+End');
    await text.press('Enter');
    await text.pressSequentially('Test');
    await expect(text).toHaveValue('Guide\nTest');
    await text.fill('');
    await expect(count).toHaveText('0 linhas');
    await text.fill('# Guia\n');
    await expect(count).toHaveText('1 linha');
    expect(readFileSync(file, 'utf8')).toBe(original);
  } finally {
    await cleanup();
  }
});

test('a save without change keeps the outcome and the undo of the last save (Ctrl+S again, triple click, Ctrl+S held)', async ({
  page,
}) => {
  const { file, cleanup } = await editing(page);
  try {
    await selectFile(page, file);
    const text = await startEditing(page, 'guia.md');
    const saves: string[] = [];
    page.on('request', (request) => {
      if (request.url().endsWith('/api/edit/save')) saves.push(request.url());
    });
    await text.press('Control+End');
    await page.keyboard.type('Mais.\n');
    await text.press('Control+s');
    const sentence = outcome(page).locator('.editor-status-text');
    await expect(sentence).toHaveText('Salvo · +1 −0');
    await expect(outcome(page).getByRole('button', { name: 'Desfazer' })).toBeVisible();
    await text.press('Control+s');
    await expect(sentence).toHaveText('Nada novo para salvar');
    await expect(outcome(page).getByRole('button', { name: 'Desfazer' })).toBeVisible();
    const save = page.locator('.inspector .inspector-edit .edit-save');
    await expect(save).toBeDisabled();
    await save.evaluate((button: HTMLButtonElement) => {
      for (let click = 0; click < 3; click++) button.click();
    });
    for (let repeat = 0; repeat < 25; repeat++) await page.keyboard.press('Control+s');
    await expect(outcome(page).getByRole('button', { name: 'Desfazer' })).toBeVisible();
    expect(saves).toHaveLength(1);
    await outcome(page).getByRole('button', { name: 'Desfazer' }).click();
    await expect(outcome(page)).toContainText('Gravação desfeita');
    expect(readFileSync(file, 'utf8')).toBe(files['guia.md']);
    await text.press('Control+End');
    await page.keyboard.type('Outra.\n');
    await expect(outcome(page)).not.toContainText('Nada novo para salvar');
  } finally {
    await cleanup();
  }
});

test('Ctrl+S saves from anywhere in the window while an editor is open, never reaching the browser; the focus goes back to Editar, to the editor or to the dialog, never to the page', async ({
  page,
}) => {
  const { file, cleanup } = await editing(page);
  try {
    await selectFile(page, file);
    const text = await startEditing(page, 'guia.md');
    await page.evaluate(() => {
      (window as unknown as { prevented: boolean[] }).prevented = [];
      window.addEventListener('keydown', (event) => {
        if (event.ctrlKey && event.key === 's')
          setTimeout(() =>
            (window as unknown as { prevented: boolean[] }).prevented.push(event.defaultPrevented),
          );
      });
    });
    const prevented = () =>
      page.evaluate(() => (window as unknown as { prevented: boolean[] }).prevented);
    await text.fill(files['guia.md'].replace('Um.', 'Um, mudado.'));
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    expect(await focused(page)).toBe('BODY.');
    await page.keyboard.press('Control+s');
    await expect(outcome(page)).toContainText('Salvo · +1 −1');
    await page.locator('.inspector-tabs').getByRole('tab', { name: 'Relações' }).focus();
    await page.keyboard.press('Control+s');
    await expect.poll(prevented).toEqual([true, true]);
    await page.locator('.inspector-tabs').getByRole('tab', { name: 'Arquivo' }).click();

    await text.fill(files['guia.md'].replace('Fim.', 'Fim, meu.'));
    writeFileSync(file, files['guia.md'].replace('Um.', 'Um, de fora.'));
    await text.press('Control+s');
    await page
      .getByRole('dialog', { name: 'O arquivo mudou no disco' })
      .getByRole('button', { name: 'Manter meu texto' })
      .click();
    await expect(text).toBeFocused();
    await page.keyboard.press('Control+s');
    const review = page.getByRole('dialog', { name: 'Salvar sobre a versão do disco?' });
    await expect(review.getByRole('button', { name: 'Cancelar' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(text).toBeFocused();
    await page.keyboard.press('Control+s');
    await review.getByRole('button', { name: 'Confirmar gravação' }).click();
    await expect(outcome(page)).toContainText('Salvo');
    expect(await focused(page)).not.toBe('BODY.');
    await page.locator('.inspector .editor-status .editor-status-close').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('.inspector .edit-button')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(text).toBeFocused();
    await page.locator('.inspector .editor-status .editor-status-close').click();
    await expect(page.locator('.inspector .edit-button')).toBeFocused();
  } finally {
    await cleanup();
  }
});

test('the editor, the read-only text and the lists of the conflict draw characters as written, without ligatures or contextual alternates', async ({
  page,
}) => {
  const { file, cleanup } = await editing(page, {
    'guia.md': '# Guia\n\na <= b, a != b, a -> b, ../AGENTS.md, <!-- x -->\n',
  });
  try {
    await selectFile(page, file);
    const preview = page.locator('.inspector .source-code code').nth(2);
    await expect(preview).toContainText('<=');
    const style = (selector: string) =>
      page
        .locator(selector)
        .first()
        .evaluate((element) => {
          const computed = getComputedStyle(element);
          return [computed.fontVariantLigatures, computed.fontFeatureSettings];
        });
    const none = ['none', '"calt" 0, "clig" 0, "dlig" 0, "liga" 0'];
    expect(await style('.inspector .source-code code')).toEqual(none);
    const text = await startEditing(page, 'guia.md');
    expect(await style('.file-editor .editor-text')).toEqual(none);
    await text.press('Control+End');
    await page.keyboard.type('x != y\n');
    writeFileSync(file, '# Guia\n\na <= b, de fora -> b\n');
    await text.press('Control+s');
    await expect(page.getByRole('dialog', { name: 'O arquivo mudou no disco' })).toBeVisible();
    expect(await style('.conflict-body .diff-list .diff-added code')).toEqual(none);
  } finally {
    await cleanup();
  }
});

async function pick(page: Page, name: string) {
  await page.keyboard.press('Control+k');
  await page.getByLabel(/^(Search files|Buscar arquivos)$/).fill(name);
  const result = page.locator('.search-results button', { hasText: name }).first();
  await result.click();
  await result.click();
  await expect(page.locator('.inspector .inspector-head h2')).toHaveAttribute(
    'title',
    new RegExp(`/${name}$`),
  );
}

test.describe('in English', () => {
  test.use({ storageState: newProfile });

  test("refusals of the edit routes are said in the interface's language, and so is the server's text on hover", async ({
    page,
  }) => {
    const { root, file, cleanup } = await editing(page, { 'ligado.md': '# Ligado\n' });
    linkSync(join(root, 'ligado.md'), join(root, '..', 'outro-nome.md'));
    await page.reload();
    try {
      await pick(page, 'ligado.md');
      await page.locator('.inspector .edit-button').click();
      const note = page.locator('.inspector-scroll > .edit-note[role="alert"]');
      await expect(note).toHaveText(
        'The file has more than one name (a hard link); saving would split the names.',
      );
      expect(await note.locator('span').getAttribute('title')).toBeNull();
      await pick(page, 'guia.md');
      await page.locator('.inspector .edit-button').click();
      const text = page.getByRole('textbox', { name: 'Text of guia.md' });
      await text.press('Control+Home');
      await page.keyboard.insertText('﻿');
      await text.press('Control+s');
      await expect(outcome(page)).toContainText('A character that cannot be saved');
      const sentence = outcome(page).locator('.editor-status-text');
      expect(await sentence.getAttribute('title')).toContain(
        'The text cannot be saved: it starts with a BOM (U+FEFF), or has a null byte or a character that does not exist in UTF-8.',
      );
      expect(await sentence.getAttribute('title')).toContain(
        'The text sent starts with a BOM (U+FEFF); the text always goes without it, and the BOM of the file is the one on disk.',
      );
      expect(await sentence.getAttribute('title')).not.toMatch(/O texto enviado|não|é o que/);
      await expect(outcome(page)).not.toContainText('The text sent');
      expect(readFileSync(file, 'utf8')).toBe(files['guia.md']);
    } finally {
      await cleanup();
    }
  });
});

test('when a note appears, nothing already on the screen moves: neither the name line, the state line nor the editor', async ({
  page,
}) => {
  const { file, cleanup } = await editing(page);
  try {
    await page.getByRole('button', { name: 'Auditoria', exact: true }).click();
    await showAudit(page, 'Problemas');
    await auditRow(page, 'anexo-ausente.md').first().locator('.file-observation-line').click();
    await page.getByRole('button', { name: 'Auditoria', exact: true }).click();
    const text = await startEditing(page, 'guia.md');
    const scroller = page.locator('.inspector-scroll');
    const where = async () => ({
      scroll: await scroller.evaluate((element) => element.scrollTop),
      head: Math.round((await page.locator('.inspector .inspector-head').boundingBox())!.y),
      foot: Math.round((await page.locator('.inspector > .editor-foot').boundingBox())!.y),
      editor: Math.round((await text.boundingBox())!.y),
    });
    await text.click();
    await text.press('Control+End');
    const before = await where();
    expect(before.scroll).toBe(0);
    await text.press('Control+s');
    await expect(outcomeText(page)).toHaveText('Nada novo para salvar');
    expect(await where()).toEqual(before);
    await text.fill(files['guia.md'].replace('anexo-ausente.md', 'guia.md'));
    await page.route('**/api/edit/save', (route) =>
      route.fulfill({ status: 500, json: { error: 'Falha interna do leitor (KeyError).' } }),
    );
    await text.press('Control+s');
    await expect(outcome(page)).toContainText('Não salvo; o disco não mudou');
    expect(await where()).toEqual(before);
    await page.unrouteAll();
    await text.press('Control+s');
    await expect(outcome(page)).toContainText('Salvo');
    await expect(outcome(page)).toContainText('L5 resolvida');
    expect(await where()).toEqual(before);
    const list = await openObservations(page);
    await expect(list.locator('.file-observation-resolved')).toHaveText('resolvida');
  } finally {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await cleanup();
  }
});

test('the ways out of the conflict are the buttons of its dialog, every text button is 24 px tall, a second click on the same line moves the cursor, and the review compares with the disk of now', async ({
  page,
}) => {
  const { file, cleanup } = await editing(page);
  try {
    await page.getByRole('button', { name: 'Auditoria', exact: true }).click();
    await showAudit(page, 'Problemas');
    await auditRow(page, 'anexo-ausente.md').first().locator('.file-observation-line').click();
    const text = await startEditing(page, 'guia.md');
    expect((await selection(page, 'guia.md')).text).toBe('anexo-ausente.md');
    await text.press('Control+Home');
    expect((await selection(page, 'guia.md')).start).toBe(0);
    await openLine(page, 5);
    await expect.poll(async () => (await selection(page, 'guia.md')).text).toBe('anexo-ausente.md');

    await text.fill(files['guia.md'].replace('Um.', 'Um, meu.'));
    await text.press('Control+s');
    expect(
      (await outcome(page).getByRole('button', { name: 'Desfazer' }).boundingBox())!.height,
    ).toBeGreaterThanOrEqual(24);
    await text.fill(files['guia.md'].replace('Um.', 'Um, meu de novo.'));
    writeFileSync(file, files['guia.md'].replace('Fim.', 'Fim, de fora.'));
    await text.press('Control+s');
    const dialog = page.getByRole('dialog', { name: 'O arquivo mudou no disco' });
    const actions = dialog.locator('.modal-footer button');
    await expect(actions).toHaveText([
      'Copiar meu texto',
      'Decidir depois',
      'Descartar meu texto',
      'Manter meu texto',
    ]);
    await expect(actions.first()).toHaveClass('text-button');
    for (const action of await actions.all())
      expect((await action.boundingBox())!.height).toBeGreaterThanOrEqual(24);
    await dialog.getByRole('button', { name: 'Manter meu texto' }).click();
    writeFileSync(file, files['guia.md'].replace('Fim.', 'Fim, de fora outra vez.'));
    await text.press('Control+s');
    await expect(dialog).toBeVisible();
    await expect(
      dialog.getByRole('group', { name: 'O que mudou no disco' }).locator('.diff-added code'),
    ).toHaveText(['Fim, de fora outra vez.']);
    await expect(page.getByRole('dialog', { name: 'Salvar sobre a versão do disco?' })).toHaveCount(
      0,
    );
    expect(readFileSync(file, 'utf8')).toBe(
      files['guia.md'].replace('Fim.', 'Fim, de fora outra vez.'),
    );
  } finally {
    await cleanup();
  }
});

test('Salvar with nothing typed looks at the disk first; a file changed by another program is shown, never "nothing to save"', async ({
  page,
}) => {
  const { file, cleanup } = await editing(page);
  try {
    await selectFile(page, file);
    const text = await startEditing(page, 'guia.md');
    writeFileSync(file, '# Guia\n\nDe outro programa.\n');
    await text.press('Control+s');
    await expect(outcome(page)).toContainText('Mudou no disco desde que você abriu');
    await expect(outcome(page)).not.toContainText('Nada novo para salvar');
    const conflict = page.getByRole('dialog', { name: 'O arquivo mudou no disco' });
    await expect(conflict.locator('.modal-footer button')).toHaveText([
      'Decidir depois',
      'Recarregar do disco',
    ]);
    await expect(conflict.getByRole('group', { name: 'O que você mudou' })).toHaveCount(0);
    await expect(
      conflict.getByRole('group', { name: 'O que mudou no disco' }).locator('.diff-added code'),
    ).toHaveText(['De outro programa.']);
    await conflict.getByRole('button', { name: 'Recarregar do disco' }).click();
    await expect(text).toHaveValue('# Guia\n\nDe outro programa.\n');
    await expect(conflict).toHaveCount(0);
    await text.press('Control+End');
    await page.keyboard.type('Meu.\n');
    await text.press('Control+s');
    await expect(outcome(page)).toContainText('Salvo · ');
    writeFileSync(file, '# Guia\n\nOutra vez de fora.\n');
    await text.press('Control+s');
    await expect(outcome(page)).toContainText('Mudou no disco desde que você abriu');
    await conflict.getByRole('button', { name: 'Recarregar do disco' }).click();
    await text.press('Control+s');
    await expect(outcomeText(page)).toHaveText('Nada novo para salvar');
    expect(readFileSync(file, 'utf8')).toBe('# Guia\n\nOutra vez de fora.\n');
  } finally {
    await cleanup();
  }
});

for (const size of [
  { width: 1536, height: 960 },
  { width: 749, height: 396 },
])
  test(`${size.width}×${size.height}: saving moves nothing that was on the screen (from the line of an observation), and the editor shows at least eight lines`, async ({
    page,
  }) => {
    await page.setViewportSize(size);
    const lines = Array.from({ length: 40 }, (_, index) =>
      index === 2 ? 'Leia [o anexo](anexo-ausente.md) depois.' : `Linha ${index + 1}.`,
    );
    const { cleanup } = await editing(page, {
      'guia.md': lines.join('\n') + '\n',
      'outro.md': '# Outro\n[x](falta-outro.md)\n',
    });
    try {
      await page.getByRole('button', { name: 'Auditoria', exact: true }).click();
      await showAudit(page, 'Problemas');
      await auditRow(page, 'anexo-ausente.md').first().locator('.file-observation-line').click();
      // Opening the source in the compact map gives the inspector the tool's space.
      if (size.width <= 1023) await expect(page.locator('.bottom-panel')).toBeHidden();
      else await page.getByRole('button', { name: 'Auditoria', exact: true }).click();
      const text = await startEditing(page, 'guia.md');
      const status = page.locator('.inspector .editor-status');
      const where = () =>
        page.evaluate(() => {
          const top = (selector: string) =>
            Math.round(document.querySelector(selector)!.getBoundingClientRect().top);
          return {
            scroll: document.querySelector('.inspector-scroll')!.scrollTop,
            tabs: top('.inspector-tabs'),
            status: top('.inspector .editor-status'),
            text: top('.file-editor .editor-text'),
          };
        });
      const fit = () =>
        text.evaluate((area) => {
          const box = area.closest('.inspector-scroll')!.getBoundingClientRect();
          const style = getComputedStyle(area);
          const textTop = area.getBoundingClientRect().top + parseFloat(style.paddingTop);
          return (box.bottom - Math.max(box.top, textTop)) / parseFloat(style.lineHeight);
        });
      await expect.poll(fit).toBeGreaterThanOrEqual(8);
      await expect(status).toHaveCSS('height', '28px');
      const saved = async (expected: () => Promise<void>) => {
        const before = await where();
        await text.press('Control+s');
        await expected();
        await expect.poll(where).toEqual(before);
      };
      await text.press('Control+End');
      await page.keyboard.type('Mais uma.\n');
      await saved(() =>
        expect(outcome(page).locator('.editor-status-text')).toHaveText('Salvo · +1 −0'),
      );
      await page.route('**/api/edit/save', (route) =>
        route.fulfill({ status: 500, json: { error: 'Falha interna do leitor (KeyError).' } }),
      );
      await page.keyboard.type('E outra.\n');
      await saved(() => expect(outcome(page)).toContainText('Não salvo'));
      await page.unrouteAll();
      await text.fill(lines.join('\n').replace('anexo-ausente.md', 'guia.md') + '\n');
      await saved(() => expect(outcome(page)).toContainText('Salvo · +1 −2'));
      const more = outcome(page).locator('.editor-status-more');
      if (await more.isVisible()) {
        await more.click();
        await expect(page.locator('.dock-menu')).toContainText('L3 resolvida');
        await page.keyboard.press('Escape');
      } else await expect(outcome(page)).toContainText('Salvo · +1 −2 · L3 resolvida');
      await expect(status).toHaveCSS('height', '28px');
    } finally {
      await page.unrouteAll({ behavior: 'ignoreErrors' });
      await cleanup();
    }
  });

test('the small ones: a Ctrl+S during a save keeps saying "Salvando…" and saves the newer text after it, a review with no difference says there is nothing new to save, a project moved says so', async ({
  page,
}) => {
  const { root, file, cleanup } = await editing(page);
  try {
    await selectFile(page, file);
    const text = await startEditing(page, 'guia.md');
    const saves: string[] = [];
    page.on('request', (request) => {
      if (request.url().endsWith('/api/edit/save')) saves.push(request.url());
    });
    await page.route('**/api/edit/save', async (route) => {
      await new Promise((done) => setTimeout(done, 800));
      await route.continue();
    });
    await text.press('Control+End');
    await page.keyboard.type('Um.\n');
    await text.press('Control+s');
    await expect(outcomeText(page)).toHaveText('Salvando…');
    await page.keyboard.type('Dois.\n');
    await text.press('Control+s');
    await expect(outcomeText(page)).toHaveText('Salvando…');
    await expect(outcome(page)).toContainText('Salvo · ');
    expect(saves).toHaveLength(2);
    expect(readFileSync(file, 'utf8')).toBe(`${files['guia.md']}Um.\nDois.\n`);
    await page.unrouteAll();

    await page.keyboard.type('Três.\n');
    writeFileSync(file, '# Guia\n\nDe fora.\n');
    await text.press('Control+s');
    await page
      .getByRole('dialog', { name: 'O arquivo mudou no disco' })
      .getByRole('button', { name: 'Manter meu texto' })
      .click();
    await text.fill('# Guia\n\nDe fora.\n');
    await text.press('Control+s');
    await expect(outcomeText(page)).toHaveText('Nada novo para salvar');
    await expect(page.getByRole('dialog')).toHaveCount(0);

    await text.press('Control+End');
    await page.keyboard.type('Depois.\n');
    renameSync(root, `${root}-movido`);
    await text.press('Control+s');
    await expect(outcome(page)).toContainText('A pasta do projeto mudou');
    expect(await outcome(page).locator('.editor-status-text').getAttribute('title')).toContain(
      'A pasta deste projeto mudou de lugar ou não existe mais. Releia os projetos.',
    );
    await expect(outcome(page).getByRole('button', { name: 'Permitir e salvar' })).toHaveCount(0);
    renameSync(`${root}-movido`, root);
  } finally {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await cleanup();
  }
});

test.describe('in English, the session', () => {
  test.use({ storageState: newProfile });
  test('the refusal of a session is said in the interface language (simulated: the renewed session refused again)', async ({
    page,
  }) => {
    const { cleanup } = await editing(page);
    try {
      await pick(page, 'guia.md');
      await page.locator('.inspector .edit-button').click();
      const text = page.getByRole('textbox', { name: 'Text of guia.md' });
      await text.press('Control+End');
      await page.keyboard.type('More.\n');
      await page.route('**/api/edit/save', (route) =>
        route.fulfill({
          status: 403,
          json: { error: 'Sessão inválida. Reabra o aplicativo.', code: 'session' },
        }),
      );
      await text.press('Control+s');
      await expect(outcome(page)).toContainText('Invalid session; reopen the app');
      expect(await outcome(page).locator('.editor-status-text').getAttribute('title')).toContain(
        'Invalid session. Reopen the app.',
      );
      await expect(outcome(page)).not.toContainText('Sessão');
    } finally {
      await page.unrouteAll({ behavior: 'ignoreErrors' });
      await cleanup();
    }
  });
});
