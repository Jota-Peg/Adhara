import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { mkdtempSync, readFileSync, renameSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runProjectsAction } from './more-menu';
import { openOnly, scanDone, selectFile, sessionHeaders, summaryTool, writeTree } from './helpers';
import { editorText, enableEditing, outcome, startEditing } from './edit-helpers';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem('aae-layout'))
      localStorage.setItem(
        'aae-layout',
        JSON.stringify({ inspector: true, bottom: false, bottomHeight: 420 }),
      );
  });
});

function projects() {
  const base = mkdtempSync(join(tmpdir(), 'aae-edit-drafts-'));
  const a = join(base, 'loja'),
    b = join(base, 'outro');
  writeTree(a, {
    'AGENTS.md': '# Loja\n[A](a.md)\n[B](b.md)\n',
    'a.md': '# A\n\nTexto de a.\n',
    'b.md': '# B\n\nTexto de b.\n',
  });
  writeTree(b, { 'AGENTS.md': '# Outro\n' });
  return { a, b };
}

test('edit drafts: a draft survives another file, a reading and a rename; the bar lists it with Copiar, Gravar and Descartar', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const { a } = projects();
  const close = await openOnly(page, [a]);
  await enableEditing(page, a);
  try {
    await page.goto('/');
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await selectFile(page, join(a, 'a.md'));
    await startEditing(page, 'a.md');
    await editorText(page, 'a.md').fill('# A\n\nTexto de a, editado.\n');
    const bar = page.locator('.status-bar');
    await expect(bar.locator('[data-key="editing"]')).toHaveText(
      'Edição ligada: loja · 1 não gravado',
    );

    await selectFile(page, join(a, 'b.md'));
    await expect(page.locator('.file-editor')).toHaveCount(0);
    await expect(page.locator('.inspector .source-code')).toContainText('Texto de b.');
    await selectFile(page, join(a, 'a.md'));
    await expect(editorText(page, 'a.md')).toHaveValue('# A\n\nTexto de a, editado.\n');
    await page.getByRole('button', { name: 'Reler projetos' }).click();
    await scanDone(page);
    await expect(editorText(page, 'a.md')).toHaveValue('# A\n\nTexto de a, editado.\n');

    await selectFile(page, join(a, 'b.md'));
    await startEditing(page, 'b.md');
    await editorText(page, 'b.md').fill('# B\n\nTexto de b, editado.\n');
    renameSync(join(a, 'b.md'), join(a, 'c.md'));
    await page.getByRole('button', { name: 'Reler projetos' }).click();
    await expect(bar.locator('[data-key="editing"]')).toHaveText(
      'Edição ligada: loja · 2 não gravados',
    );

    await bar.getByRole('button', { name: 'Edição ligada: loja · 2 não gravados' }).click();
    await page.getByRole('menuitem', { name: '2 documentos não gravados' }).click();
    const list = page.getByRole('dialog', { name: 'Documentos não gravados' });
    const itemA = list.locator('.pending-item', { hasText: 'a.md' });
    const itemB = list.locator('.pending-item', { hasText: 'b.md' });
    await expect(itemA.locator('.pending-state')).toHaveText('Não gravado');
    await expect(itemA.getByRole('button')).toHaveText(['Abrir', 'Copiar', 'Gravar', 'Descartar']);
    await expect(itemB.locator('.pending-state')).toHaveText('Fora da leitura atual');
    await expect(itemB.getByRole('button')).toHaveText(['Mostrar texto', 'Copiar', 'Descartar']);
    await itemB.getByRole('button', { name: 'Mostrar texto' }).click();
    await expect(itemB.getByRole('textbox', { name: 'Texto de b.md' })).toHaveValue(
      '# B\n\nTexto de b, editado.\n',
    );
    await itemB.getByRole('button', { name: 'Copiar' }).click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
      '# B\n\nTexto de b, editado.\n',
    );
    await itemB.getByRole('button', { name: 'Descartar' }).click();
    const question = page.getByRole('dialog', { name: 'Descartar o texto não gravado de b.md?' });
    await expect(question).toContainText(
      'O arquivo no disco não muda; o texto digitado aqui se perde.',
    );
    await expect(question.getByRole('button', { name: 'Cancelar' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(question).toHaveCount(0);
    await expect(list.locator('.pending-item')).toHaveCount(2);
    await itemB.getByRole('button', { name: 'Descartar' }).click();
    await question.getByRole('button', { name: 'Descartar' }).click();
    await expect(list.locator('.pending-item')).toHaveCount(1);
    expect(() => readFileSync(join(a, 'b.md'))).toThrow();
    await itemA.getByRole('button', { name: 'Gravar' }).click();
    await expect(list.locator('.pending-item')).toHaveCount(0);
    await expect(list).toContainText('Nenhum documento não gravado.');
    expect(readFileSync(join(a, 'a.md'), 'utf8')).toBe('# A\n\nTexto de a, editado.\n');
    await page.keyboard.press('Escape');
    await expect(bar.locator('[data-key="editing"]')).toHaveText('Edição ligada: loja');
    expect(errors).toEqual([]);
  } finally {
    await page.request.post('/api/edit/disable', {
      headers: await sessionHeaders(page),
      data: { root: a },
    });
    await close();
  }
});

test('edit drafts: closing the window, removing the project, switching projects and turning editing off ask first while a draft is unsaved', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const { a, b } = projects();
  const close = await openOnly(page, [b, a]);
  await enableEditing(page, a);
  try {
    await page.goto('/');
    await selectFile(page, join(a, 'a.md'));
    await startEditing(page, 'a.md');
    await editorText(page, 'a.md').fill('# A\n\nNão gravado.\n');

    const asked: string[] = [];
    page.once('dialog', (dialog) => {
      asked.push(dialog.type());
      void dialog.dismiss();
    });
    await page.close({ runBeforeUnload: true });
    await expect.poll(() => asked).toEqual(['beforeunload']);
    expect(page.isClosed()).toBe(false);

    await page.getByRole('button', { name: 'Fechar loja', exact: true }).click();
    const remove = page.getByRole('dialog', { name: 'Fechar o projeto?' });
    await expect(remove).toContainText(
      '1 documento tem edição não gravada em loja. Ele continua na lista de documentos não gravados, só para copiar.',
    );
    await expect(remove.getByRole('button', { name: 'Cancelar' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(remove).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Fechar loja', exact: true })).toBeVisible();
    await expect(editorText(page, 'a.md')).toHaveValue('# A\n\nNão gravado.\n');

    await runProjectsAction(page, 'Abrir projeto');
    const cases = page.getByRole('dialog', { name: 'Abrir projeto' });
    await cases.locator('.case-choice').filter({ hasText: b }).click();
    await cases.getByRole('button', { name: 'Trocar', exact: true }).click();
    const switching = page.getByRole('dialog', { name: 'Trocar de projeto?' });
    await expect(switching.getByRole('button', { name: 'Cancelar' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(switching).toHaveCount(0);
    await expect(cases).toBeVisible();
    await expect(cases.getByRole('button', { name: 'Trocar', exact: true })).toBeEnabled();
    await page.keyboard.press('Escape');
    await expect(cases).toHaveCount(0);
    await expect(page.locator('.root-section')).toHaveCount(2);

    const bar = page.locator('.status-bar');
    await bar.getByRole('button', { name: 'Edição ligada: loja · 1 não gravado' }).click();
    await page.getByRole('menuitem', { name: 'Desligar edição em loja' }).click();
    const off = page.getByRole('dialog', { name: 'Desligar a edição em loja?' });
    await expect(off).toContainText(
      '1 documento tem edição não gravada em loja. Ele continua na lista de documentos não gravados; para gravá-lo, ligue a edição de novo.',
    );
    await expect(off.getByRole('button', { name: 'Cancelar' })).toBeFocused();
    await off.getByRole('button', { name: 'Cancelar' }).click();
    await expect(bar.locator('[data-key="editing"]')).toBeVisible();

    await page.getByRole('button', { name: 'Fechar loja', exact: true }).click();
    await remove.getByRole('button', { name: 'Fechar', exact: true }).click();
    await expect(page.locator('.root-section')).toHaveCount(1);
    await expect(summaryTool(page)).toBeVisible();
    await expect(bar.locator('[data-key="editing"]')).toHaveCount(0);
    await expect(bar.locator('[data-key="unsaved"]')).toHaveText('1 não gravado');
    await bar.getByRole('button', { name: '1 não gravado' }).click();
    const list = page.getByRole('dialog', { name: 'Documentos não gravados' });
    await expect(list.locator('.pending-state')).toHaveText('Fora da leitura atual');
    await expect(list.getByRole('button', { name: 'Gravar' })).toHaveCount(0);
    expect(readFileSync(join(a, 'a.md'), 'utf8')).toBe('# A\n\nTexto de a.\n');
    expect(errors).toEqual([]);
  } finally {
    await page.request.post('/api/edit/disable', {
      headers: await sessionHeaders(page),
      data: { root: a },
    });
    await close();
    await page.request.post('/api/close', {
      headers: await sessionHeaders(page),
      data: { path: a },
    });
  }
});

const forgetButton = (scope: Locator, name: string) =>
  scope.getByRole('button', { name: `Excluir o projeto ${name} do aplicativo…`, exact: true });
const forgetDialog = (page: Page, name: string) =>
  page.getByRole('dialog', { name: `Excluir ${name} do aplicativo?`, exact: true });
const UNSAVED_STAYS =
  '1 documento deste projeto tem edição não gravada. Ele continua na lista de documentos não gravados, só para copiar: com o projeto fora do aplicativo, não pode ser gravado no arquivo.';

for (const where of ['Home', 'Abrir projeto'] as const)
  test(`edit drafts: Excluir from the × of ${where === 'Home' ? 'a row of Home' : 'a project in Abrir projeto'} says, in the same dialog, that an unsaved document stays only to copy; Cancelar keeps everything; confirmed, the draft stays in the list and Copiar works`, async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const { a, b } = projects();
    const close = await openOnly(page, [b, a]);
    await enableEditing(page, a);
    const headers = await sessionHeaders(page);
    const workspace = async () => {
      const model = await (await page.request.get('/api/workspace', { headers })).json();
      return {
        roots: model.roots.map((root: { path: string }) => root.path),
        saved: model.savedCases.map((item: { path: string }) => item.path),
        editing: Object.keys(model.editing),
      };
    };
    const ask = async (path: string) => {
      const name = path.split('/').at(-1)!;
      if (where === 'Home') {
        await page.getByRole('button', { name: 'Início', exact: true }).click();
        await forgetButton(page.locator(`.home-row[data-project="${path}"]`), name).click();
      } else {
        await runProjectsAction(page, 'Abrir projeto');
        await forgetButton(cases.locator('.saved-case', { hasText: path }), name).click();
      }
      const dialog = forgetDialog(page, name);
      await expect(dialog.getByRole('button', { name: 'Cancelar' })).toBeFocused();
      await expect(page.getByRole('dialog')).toHaveCount(where === 'Home' ? 1 : 2);
      return dialog;
    };
    const cases = page.getByRole('dialog', { name: 'Abrir projeto' });
    const views = async () => {
      if (where === 'Abrir projeto') {
        await page.keyboard.press('Escape');
        await expect(cases).toHaveCount(0);
        return;
      }
      await page.locator(`.home-row[data-project="${a}"]`).click();
      await expect(page.locator(`.scope-pane[data-scope="${a}"]`)).toBeVisible();
    };
    try {
      await page.goto('/');
      await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
      await page.locator(`.home-row[data-project="${a}"]`).click();
      await expect(page.locator(`.scope-pane[data-scope="${a}"]`)).toBeVisible();
      await expect(page.locator('.map-workspace > *')).toHaveCount(1);
      await expect(page.locator(`[data-root-header="${b}"]`)).toHaveCount(1);
      await selectFile(page, join(a, 'a.md'));
      await startEditing(page, 'a.md');

      let dialog = await ask(a);
      await expect(dialog.locator('.confirm-body > p')).toHaveCount(1);
      await expect(dialog).not.toContainText('edição não gravada');
      await dialog.getByRole('button', { name: 'Cancelar' }).click();
      await expect(dialog).toHaveCount(0);
      await views();

      const text = '# A\n\nNão gravado, e o projeto sai do aplicativo.\n';
      await selectFile(page, join(a, 'a.md'));
      await editorText(page, 'a.md').fill(text);
      const bar = page.locator('.status-bar');
      await expect(bar.locator('[data-key="editing"]')).toHaveText(
        'Edição ligada: loja · 1 não gravado',
      );
      const before = await workspace();

      dialog = await ask(b);
      await expect(dialog.locator('.confirm-body > p')).toHaveCount(1);
      await expect(dialog).not.toContainText('edição não gravada');
      await dialog.getByRole('button', { name: 'Cancelar' }).click();
      await expect(dialog).toHaveCount(0);
      await views();

      dialog = await ask(a);
      await expect(dialog.locator('.confirm-body > p').last()).toHaveText(UNSAVED_STAYS);
      await dialog.getByRole('button', { name: 'Cancelar' }).click();
      await expect(dialog).toHaveCount(0);
      expect(await workspace()).toEqual(before);
      await expect(bar.locator('[data-key="editing"]')).toHaveText(
        'Edição ligada: loja · 1 não gravado',
      );
      expect(readFileSync(join(a, 'a.md'), 'utf8')).toBe('# A\n\nTexto de a.\n');
      await views();
      await selectFile(page, join(a, 'a.md'));
      await expect(editorText(page, 'a.md')).toHaveValue(text);

      dialog = await ask(a);
      await dialog.getByRole('button', { name: 'Excluir projeto' }).click();
      await expect(dialog).toHaveCount(0);
      if (where === 'Abrir projeto') await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toHaveCount(0);
      const after = await workspace();
      expect(after.roots).toEqual([b]);
      expect(after.saved).not.toContain(a);
      expect(after.editing).not.toContain(a);
      await expect(page.locator(`.scope-pane[data-scope="${a}"]`)).toHaveCount(0);
      await expect(summaryTool(page)).toBeVisible();
      await expect(bar.locator('[data-key="editing"]')).toHaveCount(0);
      await expect(bar.locator('[data-key="unsaved"]')).toHaveText('1 não gravado');
      await bar.getByRole('button', { name: '1 não gravado' }).click();
      const list = page.getByRole('dialog', { name: 'Documentos não gravados' });
      const item = list.locator('.pending-item');
      await expect(item).toHaveCount(1);
      await expect(item.locator('.pending-state')).toHaveText('Fora da leitura atual');
      await expect(item.getByRole('button')).toHaveText(['Mostrar texto', 'Copiar', 'Descartar']);
      await item.getByRole('button', { name: 'Copiar' }).click();
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(text);
      expect(readFileSync(join(a, 'a.md'), 'utf8')).toBe('# A\n\nTexto de a.\n');
      expect(errors).toEqual([]);
    } finally {
      await page.request.post('/api/edit/disable', { headers, data: { root: a } });
      await close();
    }
  });

test('edit drafts: editing turned off in another window; the save offers to allow it again and keeps the text, and both bars follow', async ({
  page,
  context,
}) => {
  const { a } = projects();
  const close = await openOnly(page, [a]);
  await enableEditing(page, a);
  const other = await context.newPage();
  try {
    await page.goto('/');
    await other.goto('/');
    await expect(other.locator('.status-bar [data-key="editing"]')).toHaveText(
      'Edição ligada: loja',
    );
    await selectFile(page, join(a, 'a.md'));
    await startEditing(page, 'a.md');
    await editorText(page, 'a.md').fill('# A\n\nDepois de desligar.\n');
    await other.locator('.status-bar').getByRole('button', { name: 'Edição ligada: loja' }).click();
    await other.getByRole('menuitem', { name: 'Desligar edição em loja' }).click();
    await expect(other.locator('.status-bar [data-key="editing"]')).toHaveCount(0);
    await page.getByRole('button', { name: 'Gravar', exact: true }).click();
    await expect(outcome(page)).toContainText('Edição desligada neste projeto');
    expect(await outcome(page).locator('.editor-status-text').getAttribute('title')).toContain(
      'A edição não está ligada no projeto aberto que contém este arquivo.',
    );
    await expect(page.locator('.status-bar [data-key="editing"]')).toHaveCount(0);
    expect(readFileSync(join(a, 'a.md'), 'utf8')).toBe('# A\n\nTexto de a.\n');
    await expect(editorText(page, 'a.md')).toHaveValue('# A\n\nDepois de desligar.\n');
    await outcome(page).getByRole('button', { name: 'Permitir e gravar' }).click();
    const dialog = page.getByRole('dialog', {
      name: 'Permitir que o app grave nos documentos de loja?',
    });
    await expect(dialog.getByRole('button', { name: 'Cancelar' })).toBeFocused();
    expect(readFileSync(join(a, 'a.md'), 'utf8')).toBe('# A\n\nTexto de a.\n');
    await dialog.getByRole('button', { name: 'Permitir edição' }).click();
    await expect(outcome(page)).toContainText('Gravado · ');
    expect(readFileSync(join(a, 'a.md'), 'utf8')).toBe('# A\n\nDepois de desligar.\n');
    await expect(page.locator('.status-bar [data-key="editing"]')).toHaveText(
      'Edição ligada: loja',
    );
    await other.reload();
    await expect(other.locator('.status-bar [data-key="editing"]')).toHaveText(
      'Edição ligada: loja',
    );
  } finally {
    await other.close();
    await page.request.post('/api/edit/disable', {
      headers: await sessionHeaders(page),
      data: { root: a },
    });
    await close();
  }
});
