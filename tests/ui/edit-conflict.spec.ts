import { expect, test } from '@playwright/test';
import type { Page, Route } from '@playwright/test';
import { appendFileSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { selectFile } from './helpers';
import {
  editProject,
  editorText,
  enableEditing,
  openForEditing,
  outcome,
  startEditing,
} from './edit-helpers';

const files = {
  'AGENTS.md': '# Projeto\n[Notas](notas.md)\n',
  'notas.md': '# Notas\n\nUm.\nDois.\nTrês.\n',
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

async function editing(page: Page) {
  const root = editProject(files);
  const file = join(root, 'notas.md');
  const cleanup = await openForEditing(page, root);
  await enableEditing(page, root);
  await page.reload();
  await selectFile(page, file);
  const text = await startEditing(page, 'notas.md');
  return { root, file, text, cleanup };
}

async function retype(page: Page, value: string) {
  const area = editorText(page, 'notas.md');
  await area.fill(value);
}

const conflict = (page: Page) => page.getByRole('dialog', { name: 'O arquivo mudou no disco' });
const readOnly = (page: Page) =>
  page
    .locator('.inspector .source-code > [data-line] > code')
    .evaluateAll((codes) =>
      codes.map((code) => (code.textContent === ' ' ? '' : code.textContent)).join('\n'),
    );
async function closeEditor(page: Page) {
  await page.getByRole('button', { name: 'Fechar editor', exact: true }).click();
  await expect(page.locator('.file-editor')).toHaveCount(0);
}

async function reselected(page: Page, file: string, root: string) {
  await selectFile(page, join(root, 'AGENTS.md'));
  await selectFile(page, file);
  await expect(page.locator('.inspector .source-code')).toBeVisible();
  return {
    text: await readOnly(page),
    lines: await page.locator('.inspector .file-lines').textContent(),
  };
}

const fileTabNote = (page: Page) => page.locator('.inspector .panel-empty');

async function saysConflict(page: Page) {
  await expect(outcome(page)).toContainText('Mudou no disco desde que você abriu');
  await expect(outcome(page).locator('.editor-status-text')).toHaveAttribute(
    'title',
    'O arquivo mudou no disco desde que você abriu.',
  );
}

test('edit conflict: the file changed on disk after it was opened; nothing is overwritten, both lists show, and "Keep my text" makes the next save show what it undoes', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const { file, cleanup } = await editing(page);
  try {
    await retype(page, '# Notas\n\nUm.\nDois, meu.\nTrês.\n');
    writeFileSync(file, '# Notas\n\nUm.\nDois.\nTrês, deles.\n');
    await page.getByRole('button', { name: 'Salvar', exact: true }).click();
    const panel = conflict(page);
    await saysConflict(page);
    await expect(panel).toBeVisible();
    await expect(panel).not.toContainText('Outro programa gravou');
    await expect(panel.getByRole('button', { name: 'Decidir depois' })).toBeFocused();
    expect(readFileSync(file, 'utf8')).toBe('# Notas\n\nUm.\nDois.\nTrês, deles.\n');
    const mine = panel.getByRole('group', { name: 'O que você mudou' });
    const theirs = panel.getByRole('group', { name: 'O que mudou no disco' });
    await expect(mine.locator('.diff-added code')).toHaveText(['Dois, meu.']);
    await expect(mine.locator('.diff-removed code')).toHaveText(['Dois.']);
    await expect(theirs.locator('.diff-added code')).toHaveText(['Três, deles.']);
    await expect(theirs.locator('.diff-removed code')).toHaveText(['Três.']);
    await expect(mine.locator('.diff-removed .diff-sign [aria-hidden="true"]')).toHaveText('−');
    await expect(mine.locator('.diff-removed .visually-hidden')).toHaveText('Excluída:');
    await expect(mine.locator('.diff-removed .diff-number')).toHaveText('4');
    await expect(mine.locator('.diff-added .diff-sign [aria-hidden="true"]')).toHaveText('+');
    await expect(mine.locator('.diff-same code')).toHaveText([' ', 'Um.', 'Três.']);
    await expect(mine.locator('.diff-same .diff-number')).toHaveText(['2', '3', '5']);
    await expect(panel.locator('.modal-footer button')).toHaveText([
      'Copiar meu texto',
      'Decidir depois',
      'Descartar meu texto',
      'Manter meu texto',
    ]);
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    await saysConflict(page);
    await outcome(page).getByRole('button', { name: 'Resolver…' }).click();
    await expect(panel).toBeVisible();
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await panel.getByRole('button', { name: 'Copiar meu texto' }).click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
      '# Notas\n\nUm.\nDois, meu.\nTrês.\n',
    );

    await panel.getByRole('button', { name: 'Manter meu texto' }).click();
    await expect(conflict(page)).toHaveCount(0);
    await page.getByRole('button', { name: 'Salvar', exact: true }).click();
    const review = page.getByRole('dialog', { name: 'Salvar sobre a versão do disco?' });
    await expect(review).toContainText(
      'Você manteve o seu texto sobre uma versão mais nova do disco. Salvar substitui essa versão; o que muda:',
    );
    await expect(review.getByRole('button', { name: 'Cancelar' })).toBeFocused();
    await expect(review.locator('.diff-removed code')).toHaveText(['Dois.', 'Três, deles.']);
    await expect(review.locator('.diff-added code')).toHaveText(['Dois, meu.', 'Três.']);
    await review.getByRole('button', { name: 'Cancelar' }).click();
    await expect(review).toHaveCount(0);
    expect(readFileSync(file, 'utf8')).toBe('# Notas\n\nUm.\nDois.\nTrês, deles.\n');
    await editorText(page, 'notas.md').press('Control+s');
    await review.getByRole('button', { name: 'Confirmar gravação' }).click();
    await expect(outcome(page)).toContainText('Salvo · +2 −2');
    expect(readFileSync(file, 'utf8')).toBe('# Notas\n\nUm.\nDois, meu.\nTrês.\n');

    await outcome(page).getByRole('button', { name: 'Desfazer' }).click();
    await expect(outcome(page)).toContainText('Gravação desfeita');
    expect(readFileSync(file, 'utf8')).toBe('# Notas\n\nUm.\nDois.\nTrês, deles.\n');
    expect(errors).toEqual([]);
  } finally {
    await cleanup();
  }
});

test('edit conflict: "Discard my text" in the conflict dialog (the confirmation, Decidir depois focused) takes the version on disk; a file deleted is never created again and its text stays in the unsaved list', async ({
  page,
}) => {
  const { file, root, cleanup } = await editing(page);
  try {
    await retype(page, '# Notas\n\nMeu texto.\n');
    writeFileSync(file, '# Notas\n\nDo disco.\n');
    await page.getByRole('button', { name: 'Salvar', exact: true }).click();
    await expect(conflict(page).getByRole('button', { name: 'Decidir depois' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(conflict(page)).toHaveCount(0);
    await expect(editorText(page, 'notas.md')).toHaveValue('# Notas\n\nMeu texto.\n');
    await outcome(page).getByRole('button', { name: 'Resolver…' }).click();
    await conflict(page).getByRole('button', { name: 'Descartar meu texto' }).click();
    await expect(conflict(page)).toHaveCount(0);
    await expect(editorText(page, 'notas.md')).toHaveValue('# Notas\n\nDo disco.\n');
    expect(readFileSync(file, 'utf8')).toBe('# Notas\n\nDo disco.\n');
    await expect(page.locator('.status-bar [data-key="editing"]')).toHaveText(
      'Edição ligada: projeto',
    );

    await retype(page, '# Notas\n\nDe novo.\n');
    rmSync(file);
    await page.getByRole('button', { name: 'Salvar', exact: true }).click();
    await expect(outcome(page)).toContainText('O arquivo não existe mais');
    await expect(outcome(page).locator('.editor-status-text')).toHaveAttribute(
      'title',
      'O arquivo não existe mais no disco. O app não o recria; seu texto fica na lista de documentos não salvos.',
    );
    expect(() => readFileSync(file)).toThrow();
    const bar = page.locator('.status-bar');
    await expect(bar.locator('[data-key="editing"]')).toHaveText(
      'Edição ligada: projeto · 1 não salvo',
    );
    await bar.getByRole('button', { name: 'Edição ligada: projeto · 1 não salvo' }).click();
    await page.getByRole('menuitem', { name: '1 documento não salvo' }).click();
    const list = page.getByRole('dialog', { name: 'Documentos não salvos' });
    await expect(list.locator('.pending-item')).toHaveCount(1);
    await expect(list.locator('.pending-head strong')).toHaveText('projeto/notas.md');
    await expect(list.locator('.pending-state')).toHaveText('Não existe mais no disco');
    await page.keyboard.press('Escape');
    expect(() => readFileSync(file)).toThrow();
    void root;
  } finally {
    await cleanup();
  }
});

test('edit conflict: a conflict of metadata only is tried again once, without the dialog; repeated, it says so (simulated answers)', async ({
  page,
}) => {
  const { file, cleanup } = await editing(page);
  try {
    await retype(page, '# Notas\n\nMetadados.\n');
    let refused = 0;
    const once = async (route: Route) => {
      if (refused++ === 0)
        return route.fulfill({
          status: 409,
          json: {
            error: 'O arquivo mudou no disco depois de aberto para edição. Nada foi salvo.',
            code: 'conflict',
          },
        });
      return route.continue();
    };
    await page.route('**/api/edit/save', once);
    await page.getByRole('button', { name: 'Salvar', exact: true }).click();
    await expect(outcome(page)).toContainText('Salvo · +1 −3');
    expect(refused).toBe(2);
    await expect(conflict(page)).toHaveCount(0);
    expect(readFileSync(file, 'utf8')).toBe('# Notas\n\nMetadados.\n');
    await page.unroute('**/api/edit/save', once);

    let attempts = 0;
    await page.route('**/api/edit/save', (route) => {
      attempts++;
      return route.fulfill({
        status: 409,
        json: {
          error: 'O arquivo mudou no disco depois de aberto para edição. Nada foi salvo.',
          code: 'conflict',
        },
      });
    });
    await retype(page, '# Notas\n\nOutra vez.\n');
    await page.getByRole('button', { name: 'Salvar', exact: true }).click();
    await expect(outcome(page)).toContainText('Outro programa está mudando o arquivo');
    await expect(outcome(page).locator('.editor-status-text')).toHaveAttribute(
      'title',
      'Outro programa está mexendo neste arquivo sem mudar o conteúdo; tente de novo.',
    );
    await expect(conflict(page)).toHaveCount(0);
    expect(attempts).toBe(2);
    expect(readFileSync(file, 'utf8')).toBe('# Notas\n\nMetadados.\n');
  } finally {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await cleanup();
  }
});

test('edit outcome unknown: unconfirmed, a server error or no answer are checked by reading the file again, and never shown as "not saved" without looking (simulated answers)', async ({
  page,
}) => {
  const { file, cleanup } = await editing(page);
  const original = readFileSync(file, 'utf8');
  try {
    await retype(page, '# Notas\n\nGravado de fato.\n');
    await page.route('**/api/edit/save', async (route) => {
      await route.fetch();
      await route.fulfill({
        status: 409,
        json: {
          error:
            'Não foi possível confirmar se o arquivo foi trocado. Releia o arquivo antes de salvar de novo.',
          code: 'unconfirmed',
        },
      });
    });
    await page.getByRole('button', { name: 'Salvar', exact: true }).click();
    await expect(outcome(page)).toContainText('Salvo · +1 −3 · conferido relendo o arquivo');
    await expect(outcome(page).getByRole('button', { name: 'Desfazer' })).toHaveCount(0);
    expect(readFileSync(file, 'utf8')).toBe('# Notas\n\nGravado de fato.\n');
    await page.unrouteAll();

    await retype(page, '# Notas\n\nNão chegou.\n');
    await page.route('**/api/edit/save', (route) =>
      route.fulfill({ status: 500, json: { error: 'Falha interna do leitor (KeyError).' } }),
    );
    await page.getByRole('button', { name: 'Salvar', exact: true }).click();
    await expect(outcome(page)).toContainText('Não salvo; o disco não mudou');
    await expect(outcome(page).locator('.editor-status-text')).toHaveAttribute(
      'title',
      'Não salvo: o arquivo no disco ainda é o que você abriu.',
    );
    expect(readFileSync(file, 'utf8')).toBe('# Notas\n\nGravado de fato.\n');
    await page.unrouteAll();
    await outcome(page).getByRole('button', { name: 'Salvar' }).click();
    await expect(outcome(page)).toContainText('Salvo · ');
    expect(readFileSync(file, 'utf8')).toBe('# Notas\n\nNão chegou.\n');

    await retype(page, '# Notas\n\nResposta perdida.\n');
    await page.route('**/api/edit/save', async (route) => {
      await route.fetch();
      await route.abort('connectionreset');
    });
    await page.getByRole('button', { name: 'Salvar', exact: true }).click();
    await expect(outcome(page)).toContainText('conferido relendo o arquivo');
    await expect(outcome(page)).toContainText('Salvo · ');
    expect(readFileSync(file, 'utf8')).toBe('# Notas\n\nResposta perdida.\n');
    await page.unrouteAll();

    await retype(page, '# Notas\n\nMeu.\n');
    await page.route('**/api/edit/save', async (route) => {
      writeFileSync(file, '# Notas\n\nDe outro programa.\n');
      await route.fulfill({
        status: 409,
        json: {
          error: 'Não foi possível confirmar se o arquivo foi trocado.',
          code: 'unconfirmed',
        },
      });
    });
    await page.getByRole('button', { name: 'Salvar', exact: true }).click();
    await saysConflict(page);
    await expect(conflict(page)).toBeVisible();
    await expect(outcome(page)).not.toContainText('Salvo');
    expect(readFileSync(file, 'utf8')).toBe('# Notas\n\nDe outro programa.\n');
    void original;
  } finally {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await cleanup();
  }
});

test('edit outcome unknown: with the server unreachable the screen never says "saved", the text stays, and when it answers again the window checks the disk (simulated)', async ({
  page,
}) => {
  const { file, cleanup } = await editing(page);
  try {
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await retype(page, '# Notas\n\nSem servidor.\n');
    await page.route('**/api/**', (route) => route.abort('connectionrefused'));
    await page.getByRole('button', { name: 'Salvar', exact: true }).click();
    await expect(outcome(page)).toContainText('Sem resposta do servidor');
    await expect(outcome(page).locator('.editor-status-text')).toHaveAttribute(
      'title',
      'Sem resposta do servidor. Seu texto continua nesta janela.',
    );
    await expect(outcome(page)).not.toContainText('Salvo');
    await expect(editorText(page, 'notas.md')).toHaveValue('# Notas\n\nSem servidor.\n');
    await outcome(page).getByRole('button', { name: 'Copiar' }).click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
      '# Notas\n\nSem servidor.\n',
    );
    await outcome(page).getByRole('button', { name: 'Tentar de novo' }).click();
    await expect(outcome(page)).toContainText('Sem resposta do servidor');
    expect(readFileSync(file, 'utf8')).toBe(files['notas.md']);
    await page.unrouteAll();
    await expect(outcome(page)).toContainText('Não salvo; o disco não mudou', {
      timeout: 10000,
    });
    await outcome(page).getByRole('button', { name: 'Salvar' }).click();
    await expect(outcome(page)).toContainText('Salvo · ');
    expect(readFileSync(file, 'utf8')).toBe('# Notas\n\nSem servidor.\n');
  } finally {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await cleanup();
  }
});

test('edit conflict: two windows on the same file, the second to save gets the conflict; an undo after another program changed the file is refused as a conflict', async ({
  page,
  context,
}) => {
  const { file, cleanup } = await editing(page);
  const other = await context.newPage();
  try {
    await other.goto('/');
    await selectFile(other, file);
    await startEditing(other, 'notas.md');
    await retype(page, '# Notas\n\nPrimeira janela.\n');
    await page.getByRole('button', { name: 'Salvar', exact: true }).click();
    await expect(outcome(page)).toContainText('Salvo · ');
    await editorText(other, 'notas.md').fill('# Notas\n\nSegunda janela.\n');
    await other.getByRole('button', { name: 'Salvar', exact: true }).click();
    await saysConflict(other);
    await expect(conflict(other)).toBeVisible();
    await expect(
      conflict(other)
        .getByRole('group', { name: 'O que mudou no disco' })
        .locator('.diff-added code'),
    ).toHaveText(['Primeira janela.']);
    expect(readFileSync(file, 'utf8')).toBe('# Notas\n\nPrimeira janela.\n');

    writeFileSync(file, '# Notas\n\nOutro programa.\n');
    await outcome(page).getByRole('button', { name: 'Desfazer' }).click();
    await saysConflict(page);
    await expect(conflict(page)).toBeVisible();
    expect(readFileSync(file, 'utf8')).toBe('# Notas\n\nOutro programa.\n');
  } finally {
    await other.close();
    await cleanup();
  }
});

test('edit conflict: after a reading, a draft whose file changed on disk says the conflict before any save, in the state line only; Resolver… shows it', async ({
  page,
}) => {
  const { file, cleanup } = await editing(page);
  try {
    await retype(page, '# Notas\n\nAinda não salvo.\n');
    writeFileSync(file, '# Notas\n\nMudou por fora.\n');
    await page.getByRole('button', { name: 'Reler projetos' }).click();
    await saysConflict(page);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await outcome(page).getByRole('button', { name: 'Resolver…' }).click();
    await expect(conflict(page)).toBeVisible();
    await expect(
      conflict(page)
        .getByRole('group', { name: 'O que mudou no disco' })
        .locator('.diff-added code'),
    ).toHaveText(['Mudou por fora.']);
    await expect(editorText(page, 'notas.md')).toHaveValue('# Notas\n\nAinda não salvo.\n');
    expect(readFileSync(file, 'utf8')).toBe('# Notas\n\nMudou por fora.\n');
  } finally {
    await cleanup();
  }
});

test('edit conflict: after "Descartar meu texto", from the dialog of the save or later by Resolver…, closing the editor shows the file as it is on disk, with what the other program wrote', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const { root, file, cleanup } = await editing(page);
  try {
    await retype(page, '# Notas\n\nUm, meu.\nDois.\nTrês.\n');
    appendFileSync(file, 'Quatro, de fora.\n');
    const disk = readFileSync(file, 'utf8');
    await page.getByRole('button', { name: 'Salvar', exact: true }).click();
    await conflict(page).getByRole('button', { name: 'Decidir depois' }).click();
    await expect(conflict(page)).toHaveCount(0);
    await outcome(page).getByRole('button', { name: 'Resolver…' }).click();
    await conflict(page).getByRole('button', { name: 'Descartar meu texto' }).click();
    await expect(editorText(page, 'notas.md')).toHaveValue(disk);
    await closeEditor(page);
    await expect.poll(() => readOnly(page)).toBe(disk);
    const lines = await page.locator('.inspector .file-lines').textContent();
    expect(await reselected(page, file, root)).toEqual({ text: disk, lines });

    await startEditing(page, 'notas.md');
    await retype(page, '# Notas\n\nOutra vez, meu.\n');
    appendFileSync(file, 'Cinco, de fora.\n');
    const again = readFileSync(file, 'utf8');
    await page.getByRole('button', { name: 'Salvar', exact: true }).click();
    await conflict(page).getByRole('button', { name: 'Descartar meu texto' }).click();
    await expect(editorText(page, 'notas.md')).toHaveValue(again);
    await closeEditor(page);
    await expect.poll(() => readOnly(page)).toBe(again);
    expect(readFileSync(file, 'utf8')).toBe(again);
    expect(errors).toEqual([]);
  } finally {
    await cleanup();
  }
});

test('edit conflict: after "Manter meu texto", or with the conflict left for later, closing the editor shows the version on disk, neither the one from before nor the unsaved text', async ({
  page,
}) => {
  const { root, file, cleanup } = await editing(page);
  try {
    const mine = '# Notas\n\nUm, meu.\nDois.\nTrês.\n';
    await retype(page, mine);
    appendFileSync(file, 'Quatro, de fora.\n');
    const disk = readFileSync(file, 'utf8');
    await page.getByRole('button', { name: 'Salvar', exact: true }).click();
    await conflict(page).getByRole('button', { name: 'Manter meu texto' }).click();
    await closeEditor(page);
    await expect.poll(() => readOnly(page)).toBe(disk);
    await expect(page.locator('.status-bar [data-key="editing"]')).toHaveText(
      'Edição ligada: projeto · 1 não salvo',
    );
    await startEditing(page, 'notas.md');
    await expect(editorText(page, 'notas.md')).toHaveValue(mine);

    appendFileSync(file, 'Cinco, de fora.\n');
    const again = readFileSync(file, 'utf8');
    await page.getByRole('button', { name: 'Salvar', exact: true }).click();
    await conflict(page).getByRole('button', { name: 'Decidir depois' }).click();
    await saysConflict(page);
    await closeEditor(page);
    await expect.poll(() => readOnly(page)).toBe(again);
    expect((await reselected(page, file, root)).text).toBe(again);
    expect(readFileSync(file, 'utf8')).toBe(again);
  } finally {
    await cleanup();
  }
});

test('edit conflict: Desfazer after "Descartar meu texto" gives the text back in the editor and closing shows the disk; a file deleted during a conflict is not created again and its text stays unsaved', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const { root, file, cleanup } = await editing(page);
  try {
    const mine = '# Notas\n\nUm, meu.\nDois.\nTrês.\n';
    await retype(page, mine);
    appendFileSync(file, 'Quatro, de fora.\n');
    const disk = readFileSync(file, 'utf8');
    await page.getByRole('button', { name: 'Salvar', exact: true }).click();
    await conflict(page).getByRole('button', { name: 'Descartar meu texto' }).click();
    await expect(outcome(page)).toContainText('Seu texto foi descartado');
    await outcome(page).getByRole('button', { name: 'Desfazer' }).click();
    await expect(editorText(page, 'notas.md')).toHaveValue(mine);
    await closeEditor(page);
    await expect.poll(() => readOnly(page)).toBe(disk);

    await startEditing(page, 'notas.md');
    appendFileSync(file, 'Cinco, de fora.\n');
    await page.getByRole('button', { name: 'Salvar', exact: true }).click();
    await expect(conflict(page)).toBeVisible();
    rmSync(file);
    await conflict(page).getByRole('button', { name: 'Manter meu texto' }).click();
    await page.getByRole('button', { name: 'Salvar', exact: true }).click();
    await page
      .getByRole('dialog', { name: 'Salvar sobre a versão do disco?' })
      .getByRole('button', { name: 'Confirmar gravação' })
      .click();
    await expect(outcome(page)).toContainText('O arquivo não existe mais');
    await expect(editorText(page, 'notas.md')).toHaveValue(mine);
    await closeEditor(page);
    await expect(fileTabNote(page)).toHaveText('O caminho informado não existe.');
    await expect(page.locator('.inspector .source-code')).toHaveCount(0);
    await selectFile(page, join(root, 'AGENTS.md'));
    await selectFile(page, file);
    await expect(fileTabNote(page)).toHaveText('O caminho informado não existe.');
    await expect(page.locator('.status-bar [data-key="editing"]')).toHaveText(
      'Edição ligada: projeto · 1 não salvo',
    );
    expect(() => readFileSync(file)).toThrow();
    expect(errors).toEqual([]);
  } finally {
    await cleanup();
  }
});

test('edit: the editor opened after another program changed the file, also back to the text of the reading, and closed with nothing typed, leaves the read-only text as the editor read it', async ({
  page,
}) => {
  const root = editProject(files);
  const file = join(root, 'notas.md');
  const cleanup = await openForEditing(page, root);
  try {
    await enableEditing(page, root);
    await page.reload();
    await selectFile(page, file);
    await expect.poll(() => readOnly(page)).toBe(files['notas.md']);
    appendFileSync(file, 'Quatro, de fora.\n');
    const disk = readFileSync(file, 'utf8');
    await startEditing(page, 'notas.md');
    await expect(editorText(page, 'notas.md')).toHaveValue(disk);
    await closeEditor(page);
    await expect.poll(() => readOnly(page)).toBe(disk);
    expect(readFileSync(file, 'utf8')).toBe(disk);

    writeFileSync(file, files['notas.md']);
    await startEditing(page, 'notas.md');
    await expect(editorText(page, 'notas.md')).toHaveValue(files['notas.md']);
    await closeEditor(page);
    await expect.poll(() => readOnly(page)).toBe(files['notas.md']);
    expect(readFileSync(file, 'utf8')).toBe(files['notas.md']);
  } finally {
    await cleanup();
  }
});

test('edit: a save or a conflict of another document from the list of unsaved documents leaves the File tab of the file shown as it was, without reading it again', async ({
  page,
}) => {
  const long =
    '# Longo\n' + Array.from({ length: 300 }, (_, i) => `Linha ${i + 2}.`).join('\n') + '\n';
  const root = editProject({ ...files, 'longo.md': long });
  const file = join(root, 'notas.md');
  const cleanup = await openForEditing(page, root);
  const asked: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('/api/content?')) asked.push(decodeURIComponent(request.url()));
  });
  const scrollTop = () =>
    page.evaluate(() => document.querySelector('.inspector-scroll')!.scrollTop);
  const draftAndScroll = async (text: string) => {
    await selectFile(page, file);
    await startEditing(page, 'notas.md');
    await retype(page, text);
    await closeEditor(page);
    await selectFile(page, join(root, 'longo.md'));
    await expect(page.locator('.inspector .source-code')).toBeVisible();
    await page.evaluate(() => {
      document.querySelector('.inspector-scroll')!.scrollTop = 2000;
    });
    await expect.poll(() => scrollTop()).toBe(2000);
    asked.length = 0;
  };
  const saveFromList = async () => {
    await page
      .locator('.status-bar')
      .getByRole('button', { name: 'Edição ligada: projeto · 1 não salvo' })
      .click();
    await page.getByRole('menuitem', { name: '1 documento não salvo' }).click();
    await page
      .getByRole('dialog', { name: 'Documentos não salvos' })
      .locator('.pending-item')
      .getByRole('button', { name: 'Salvar' })
      .click();
  };
  try {
    await enableEditing(page, root);
    await page.reload();
    await page.route('**/api/refresh', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1300));
      await route.continue();
    });
    await Promise.all([
      page.waitForResponse((response) => response.url().includes('/api/refresh')),
      page.getByRole('button', { name: 'Reler projetos' }).click(),
    ]);
    await page.unroute('**/api/refresh');

    await draftAndScroll('# Notas\n\nGravado pela lista.\n');
    await saveFromList();
    await expect(page.getByRole('dialog', { name: 'Documentos não salvos' })).toContainText(
      'Nenhum documento não salvo.',
    );
    expect(readFileSync(file, 'utf8')).toBe('# Notas\n\nGravado pela lista.\n');
    await page.keyboard.press('Escape');
    await expect(page.locator('.inspector .inspector-head h2')).toHaveAttribute(
      'title',
      join(root, 'longo.md'),
    );
    await page.waitForTimeout(500);
    expect(asked).toEqual([]);
    expect(await scrollTop()).toBe(2000);
    await expect(page.locator('.inspector .source-code')).toContainText('Linha 300.');

    await draftAndScroll('# Notas\n\nMeu, pela lista.\n');
    appendFileSync(file, 'Quatro, de fora.\n');
    await saveFromList();
    await expect(conflict(page)).toBeVisible();
    await page.waitForTimeout(500);
    await conflict(page).getByRole('button', { name: 'Decidir depois' }).click();
    await page.keyboard.press('Escape');
    await expect(page.locator('.inspector .inspector-head h2')).toHaveAttribute(
      'title',
      join(root, 'longo.md'),
    );
    expect(asked).toEqual([]);
    expect(await scrollTop()).toBe(2000);
    await expect(page.locator('.inspector .source-code')).toContainText('Linha 300.');
    await selectFile(page, file);
    await expect.poll(() => readOnly(page)).toBe(readFileSync(file, 'utf8'));
  } finally {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await cleanup();
  }
});

test('edit: Editar on a file another program deleted shows the refusal and, in place of the old text, what selecting the file again shows', async ({
  page,
}) => {
  const root = editProject(files);
  const file = join(root, 'notas.md');
  const cleanup = await openForEditing(page, root);
  const refusal = page.locator('.inspector .edit-note');
  try {
    await enableEditing(page, root);
    await page.reload();
    await selectFile(page, file);
    await expect.poll(() => readOnly(page)).toBe(files['notas.md']);
    rmSync(file);
    await page.locator('.inspector .edit-button').click();
    await expect(refusal).toHaveText(
      'O arquivo, ou uma pasta do caminho, não existe mais no disco.',
    );
    await expect(fileTabNote(page)).toHaveText('O caminho informado não existe.');
    await expect(page.locator('.inspector .source-code')).toHaveCount(0);
    await expect(page.locator('.file-editor')).toHaveCount(0);
    await selectFile(page, join(root, 'AGENTS.md'));
    await selectFile(page, file);
    await expect(refusal).toHaveText(
      'O arquivo, ou uma pasta do caminho, não existe mais no disco.',
    );
    await expect(fileTabNote(page)).toHaveText('O caminho informado não existe.');
    expect(() => readFileSync(file)).toThrow();
  } finally {
    await cleanup();
  }
});
