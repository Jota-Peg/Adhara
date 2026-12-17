import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { lstatSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { auditRow, showAudit } from './audit-list';
import { openObservations, readable, scanDone, selectFile, summaryTool } from './helpers';
import { runMoreAction } from './more-menu';
import {
  closeEditor,
  editProject,
  editorText,
  enableEditing,
  openForEditing,
  openLine,
  pickFile,
  outcome,
  outcomeText,
  permissionDialog,
  selection,
  startEditing,
  still,
} from './edit-helpers';

const files = {
  'AGENTS.md': '# Projeto\n[Guia](docs/guia.md)\n[Config](config.json)\n',
  'docs/guia.md': '# Guia\n\nPrimeiro passo.\n\nLeia [o anexo](anexo-ausente.md) depois.\n\nFim.\n',
  'docs/certo.md': '# Certo\n',
  'config.json': '{"a": 1}\n',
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

test('edit: the permission once per project, the editor at the observation, a direct save that resolves it, the differences and the undo', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const root = editProject(files);
  const guide = join(root, 'docs/guia.md');
  const cleanup = await openForEditing(page, root);
  try {
    const bar = page.locator('.status-bar');
    await expect(bar.locator('[data-key="editing"]')).toHaveCount(0);
    await expect(page.locator('.file-editor')).toHaveCount(0);

    await selectFile(page, join(root, 'config.json'));
    const edit = page.locator('.inspector .edit-button');
    await expect(edit).toHaveAttribute('aria-disabled', 'true');
    await expect(edit).toHaveAttribute(
      'title',
      'config.json não é editável aqui: dos arquivos JSON, o app edita .mcp.json, hooks.json, mcp.json, mcp_config.json, permissions.json, sandbox.json, settings.json, settings.local.json',
    );
    await edit.click({ force: true });
    await expect(permissionDialog(page)).toHaveCount(0);

    await page.getByRole('button', { name: 'Auditoria', exact: true }).click();
    await showAudit(page, 'Problemas');
    await auditRow(page, 'anexo-ausente.md').first().locator('.file-observation-line').click();
    await expect(page.locator('.inspector .highlight-line')).toHaveAttribute('data-line', '5');
    const center = await page.locator('.breadcrumbs').textContent();
    const mode = await page.locator('#top-view-mode [aria-pressed="true"]').textContent();

    await expect(edit).not.toHaveAttribute('aria-disabled');
    await edit.click();
    const dialog = permissionDialog(page);
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText(
      'Em projeto, você pode editar 3 arquivos Markdown ou JSON. Alterar instruções, skills ou hooks pode levar agentes a executar comandos.',
    );
    await expect(dialog).toContainText(
      'A permissão fica ligada neste projeto. Você pode desfazer o último salvamento nesta janela. O Adhara não mantém histórico de versões.',
    );
    await expect(dialog.getByRole('button', { name: 'Cancelar', exact: true })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(summaryTool(page)).toBeVisible();
    await expect(bar.locator('[data-key="editing"]')).toHaveCount(0);
    await expect(page.locator('.file-editor')).toHaveCount(0);

    const text = await startEditing(page, 'guia.md', { allow: true });
    await expect(text).toBeFocused();
    expect(await selection(page, 'guia.md')).toEqual({
      text: 'anexo-ausente.md',
      start: readFileSync(guide, 'utf8').indexOf('anexo-ausente.md'),
      end: readFileSync(guide, 'utf8').indexOf('anexo-ausente.md') + 'anexo-ausente.md'.length,
    });
    await expect(page.locator('.status-bar [data-key="cursor"]')).toHaveText('Linha 5, coluna 16');
    await expect(page.locator('.breadcrumbs')).toHaveText(center!);
    await expect(bar.locator('[data-key="editing"]')).toHaveText('Edição ligada: projeto');

    await page.keyboard.type('certo.md');
    await expect(bar.locator('[data-key="editing"]')).toHaveText(
      'Edição ligada: projeto · 1 não salvo',
    );
    await page.keyboard.press('Control+s');
    await expect(outcome(page)).toContainText('Salvo · +1 −1');
    await expect(outcome(page).getByRole('button', { name: 'Desfazer' })).toBeVisible();
    expect(readFileSync(guide, 'utf8')).toBe(
      '# Guia\n\nPrimeiro passo.\n\nLeia [o anexo](certo.md) depois.\n\nFim.\n',
    );
    await expect(outcomeText(page)).toContainText('Salvo · +1 −1 · L5 resolvida');
    const list = await openObservations(page);
    await expect(list.locator('.file-observation-resolved')).toHaveText('resolvida');
    await expect(outcomeText(page)).toContainText('Salvo · +1 −1');
    await expect(outcomeText(page)).not.toContainText('L5 resolvida');
    await expect(outcome(page).locator('svg.lucide-check')).toHaveCount(0);
    await expect(list.locator('.file-observation-resolved svg')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(list).toBeHidden();
    await expect(auditRow(page, 'anexo-ausente.md')).toHaveCount(0);
    await expect(text).toBeVisible();
    await expect(bar.locator('[data-key="editing"]')).toHaveText('Edição ligada: projeto');
    await expect(page.locator('.breadcrumbs')).toHaveText(center!);
    await expect(page.locator('#top-view-mode [aria-pressed="true"]')).toHaveText(mode!);
    await page.getByRole('button', { name: 'Comparar leituras', exact: true }).click();
    await expect(
      page
        .getByRole('region', { name: 'Arquivos' })
        .or(page.locator('section[aria-label="Arquivos"]')),
    ).toContainText('docs/guia.md');
    await page.getByRole('button', { name: 'Comparar leituras', exact: true }).click();

    await outcome(page).getByRole('button', { name: 'Desfazer' }).click();
    await expect(outcome(page)).toContainText('Gravação desfeita · Texto anterior restaurado');
    await expect(text).toHaveValue(files['docs/guia.md']);
    expect(readFileSync(guide, 'utf8')).toBe(files['docs/guia.md']);
    await expect(outcome(page).getByRole('button', { name: 'Desfazer' })).toHaveCount(0);
    await expect((await openObservations(page)).locator('.file-observation-resolved')).toHaveCount(
      0,
    );
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: 'Fechar editor', exact: true }).click();
    await expect(page.locator('.file-editor')).toHaveCount(0);
    await expect(page.locator('.inspector .source-code')).toContainText('anexo-ausente.md');

    await bar.getByRole('button', { name: 'Edição ligada: projeto' }).click();
    await page.getByRole('menuitem', { name: 'Desligar edição em projeto', exact: true }).click();
    await expect(summaryTool(page)).toBeVisible();
    await expect(bar.locator('[data-key="editing"]')).toHaveCount(0);
    expect(errors).toEqual([]);
  } finally {
    await cleanup();
  }
});

function tree(root: string) {
  const files: Record<string, string> = {};
  const walk = (folder: string) => {
    for (const name of readdirSync(folder)) {
      const path = join(folder, name);
      const info = lstatSync(path);
      if (info.isDirectory()) walk(path);
      else
        files[path.slice(root.length + 1)] = `${info.mode}:${info.ino}:${
          info.isSymbolicLink() ? 'link' : readFileSync(path).toString('base64')
        }`;
    }
  };
  walk(root);
  return files;
}

test('edit limits: Markdown up to the size the server gives opens and saves; one byte more, a symbolic link or another type is unavailable with the reason', async ({
  page,
}) => {
  const limit = 256 * 1024;
  const line = 'linha de texto sem referencias, so ASCII\n';
  const fill = (size: number) =>
    `# T\n${line.repeat(Math.ceil(size / line.length))}`.slice(0, size - 1) + '\n';
  const root = editProject({
    'AGENTS.md': '# Projeto\n[L](limite.md) [E](exato.md) [G](grande.md) [N](notas.txt)\n',
    'limite.md': fill(limit - 1),
    'exato.md': fill(limit),
    'grande.md': fill(limit + 1),
    'notas.txt': 'texto\n',
  });
  symlinkSync(join(root, 'limite.md'), join(root, 'atalho.md'));
  const cleanup = await openForEditing(page, root);
  await enableEditing(page, root);
  try {
    await page.reload();
    const edit = page.locator('.inspector .edit-button');
    for (const [name, title] of [
      ['grande.md', 'Arquivo acima de 256 KiB: não é editável aqui'],
      ['notas.txt', '.txt ainda não é editável aqui: o app edita Markdown e alguns JSON'],
      ['atalho.md', 'Link simbólico: não é editável aqui'],
    ]) {
      await selectFile(page, join(root, name));
      await expect(edit).toHaveAttribute('aria-disabled', 'true');
      await expect(edit).toHaveAttribute('title', title);
    }
    await selectFile(page, join(root, 'atalho.md'));
    await expect(page.locator('.inspector .inspector-meta .type-label')).toHaveText(
      'Link simbólico',
    );
    await expect(page.locator('.inspector .inspector-meta .file-status')).toHaveCount(0);
    await expect(page.locator('.inspector .panel-empty')).toHaveCount(0);
    await selectFile(page, join(root, 'exato.md'));
    await expect(edit).not.toHaveAttribute('aria-disabled');
    await selectFile(page, join(root, 'limite.md'));
    const text = await startEditing(page, 'limite.md');
    await text.press('Control+Home');
    await text.press('Delete');
    await text.press('Delete');
    await page.keyboard.type('X');
    await text.press('Control+s');
    await expect(outcome(page)).toContainText('Salvo · +1 −1');
    const saved = readFileSync(join(root, 'limite.md'));
    expect(saved.length).toBe(limit - 2);
    expect(saved.subarray(0, 4).toString()).toBe('XT\nl');
  } finally {
    await cleanup();
  }
});

test('edit bytes: CRLF and the BOM are kept on save; a pasted carriage return never reaches the file, and a pasted BOM at the start is refused with the server message and the draft stays', async ({
  page,
}) => {
  const root = editProject({
    'AGENTS.md': '# Projeto\n[W](windows.md) [U](unix.md)\n',
    'windows.md': '\ufeff# Windows\r\n\r\nUm.\r\nDois.\r\n',
    'unix.md': '# Unix\n\nUm.\n',
  });
  const cleanup = await openForEditing(page, root);
  await enableEditing(page, root);
  try {
    await page.reload();
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await selectFile(page, join(root, 'windows.md'));
    const text = await startEditing(page, 'windows.md');
    await expect(text).toHaveValue('# Windows\n\nUm.\nDois.\n');
    await expect(page.locator('.status-bar [data-key="cursor"]')).toContainText('CRLF · BOM');
    await text.fill('# Windows\n\nUm.\nDois, mudado.\n');
    await text.press('Control+s');
    await expect(outcome(page)).toContainText('Salvo · +1 −1');
    expect(readFileSync(join(root, 'windows.md'))).toEqual(
      Buffer.from('\ufeff# Windows\r\n\r\nUm.\r\nDois, mudado.\r\n'),
    );

    await selectFile(page, join(root, 'unix.md'));
    const unix = await startEditing(page, 'unix.md');
    await page.evaluate(() => navigator.clipboard.writeText('colado\rsolto'));
    await unix.press('Control+End');
    await unix.press('Control+v');
    expect(await unix.inputValue()).not.toContain('\r');
    await unix.press('Control+s');
    await expect(outcome(page)).toContainText('Salvo · ');
    expect(readFileSync(join(root, 'unix.md'), 'utf8')).toBe('# Unix\n\nUm.\ncolado\nsolto');

    await page.evaluate(() => navigator.clipboard.writeText('\ufeff'));
    await unix.press('Control+Home');
    await unix.press('Control+v');
    expect((await unix.inputValue()).startsWith('\ufeff')).toBe(true);
    await unix.press('Control+s');
    await expect(outcome(page)).toContainText('Caractere que não se grava');
    expect(await outcome(page).locator('.editor-status-text').getAttribute('title')).toContain(
      'O texto enviado não pode ser salvo: começa com um BOM (U+FEFF) ou tem byte nulo ou um caractere que não existe em UTF-8.',
    );
    expect((await unix.inputValue()).startsWith('\ufeff#')).toBe(true);
    expect(readFileSync(join(root, 'unix.md'), 'utf8')).toBe('# Unix\n\nUm.\ncolado\nsolto');
    await expect(page.locator('.status-bar [data-key="editing"]')).toContainText('1 não salvo');
  } finally {
    await cleanup();
  }
});

test('edit reading: after a slow reading a save says the reading is stale and offers Reler; a node without hash is "not verified"; a file changed again after the save is said', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const root = editProject(files);
  const guide = join(root, 'docs/guia.md');
  const cleanup = await openForEditing(page, root);
  await enableEditing(page, root);
  try {
    await page.reload();
    await page.route('**/api/refresh', async (route) => {
      await new Promise((done) => setTimeout(done, 1300));
      await route.continue();
    });
    await page.getByRole('button', { name: 'Reler projetos' }).click();
    await scanDone(page);
    await page.unrouteAll();
    await selectFile(page, guide);
    const text = await startEditing(page, 'guia.md');
    await text.fill(files['docs/guia.md'].replace('anexo-ausente.md', 'certo.md'));
    await text.press('Control+s');
    await expect(outcome(page)).toContainText('Salvo · +1 −1');
    await expect(outcome(page)).not.toContainText('leitura desatualizada');
    await expect(outcome(page).getByRole('button', { name: 'Desfazer' })).toBeVisible();
    await expect(outcome(page).getByRole('button', { name: 'Reler' })).toHaveCount(0);
    expect(readFileSync(guide, 'utf8')).toContain('(certo.md)');
    const notice = page.locator('.stale-notice');
    await expect(notice).toContainText(
      /^Leitura desatualizada: 1 arquivo salvo depois da leitura de \d\d:\d\dReler$/,
    );
    await page.getByRole('button', { name: 'Auditoria', exact: true }).click();
    await showAudit(page, 'Problemas');
    await expect(auditRow(page, 'anexo-ausente.md')).toHaveCount(1);
    await notice.getByRole('button', { name: 'Reler' }).click();
    await expect(outcome(page)).toContainText('1 resolvida');
    await expect(notice).toHaveCount(0);
    await expect(auditRow(page, 'anexo-ausente.md')).toHaveCount(0);

    await page.route('**/api/refresh', async (route) => {
      const response = await route.fetch();
      const model = await response.json();
      for (const node of model.nodes) if (node.id === guide) delete node.sha256;
      await route.fulfill({ response, json: model });
    });
    await text.fill(
      files['docs/guia.md'].replace('anexo-ausente.md', 'certo.md').replace('Fim.', 'Fim!'),
    );
    await text.press('Control+s');
    await expect(outcome(page)).toContainText('não verificado nesta leitura');
    await page.unrouteAll();

    await page.route('**/api/refresh', async (route) => {
      writeFileSync(guide, '# Guia\n\nDe outro programa.\n');
      await route.continue();
    });
    await text.fill('# Guia\n\nMeu.\n');
    await text.press('Control+s');
    await expect(outcome(page)).toContainText('Mudou no disco desde que você abriu');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await outcome(page).getByRole('button', { name: 'Resolver…' }).click();
    const versions = page.getByRole('dialog', { name: 'O arquivo mudou no disco' });
    await expect(
      versions.getByRole('group', { name: 'O que mudou no disco' }).locator('.diff-added code'),
    ).toHaveText(['De outro programa.']);
    await expect(text).toHaveValue('# Guia\n\nMeu.\n');
    await versions.getByRole('button', { name: 'Recarregar do disco' }).click();
    await expect(versions).toHaveCount(0);
    await expect(text).toHaveValue('# Guia\n\nDe outro programa.\n');
    await page.unrouteAll();
    expect(errors).toEqual([]);
  } finally {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await cleanup();
  }
});

for (const size of [
  { width: 1536, height: 960 },
  { width: 749, height: 396 },
])
  test(`edit layout ${size.width}×${size.height}: the inspector keeps its width while editing, the bar keeps what writes whole, and both themes are readable`, async ({
    page,
  }) => {
    await page.setViewportSize(size);
    const root = editProject(files);
    const cleanup = await openForEditing(page, root);
    try {
      await pickFile(page, join(root, 'docs/guia.md'));
      const saved = await page.evaluate(() => localStorage.getItem('aae-layout'));
      const inspector = page.locator('aside.inspector');
      const before = (await inspector.boundingBox())!.width;
      const text = await startEditing(page, 'guia.md', { allow: true });
      expect((await inspector.boundingBox())!.width).toBe(before);
      expect(await page.evaluate(() => localStorage.getItem('aae-layout'))).toBe(saved);
      await expect(text).toBeInViewport();
      await text.fill(files['docs/guia.md'].replace('Fim.', 'Fim, mudado.'));
      await expect(page.getByRole('button', { name: 'Salvar', exact: true })).toBeInViewport();
      await text.press('Control+s');
      await expect(outcome(page)).toContainText('Salvo · +1 −1');
      writeFileSync(join(root, 'docs/guia.md'), '# Guia\n\nDe outro programa.\n');
      await text.press('Control+End');
      await page.keyboard.type('Meu.\n');
      await text.press('Control+s');
      const versions = page.getByRole('dialog', { name: 'O arquivo mudou no disco' });
      await expect(versions).toBeVisible();
      await page.keyboard.press('Escape');
      const bar = page.locator('.status-bar');
      const narrow = size.width < 1024;
      const editingOn = bar.getByRole('button', {
        name: narrow ? /^Edição ligada · / : /^Edição ligada: projeto/,
      });
      for (const part of [editingOn, bar.locator('[data-key="cursor"]'), summaryTool(page)])
        await expect(part).toBeInViewport({ ratio: 1 });
      if (narrow)
        await expect(bar.locator('[data-key="cursor"]')).toHaveAttribute(
          'title',
          'Cursor no fim do arquivo · Linha 9, coluna 1',
        );
      for (const [theme, next] of [
        ['dark', 'claro'],
        ['light', 'escuro'],
      ]) {
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        for (const selector of [
          '.status-bar .status-cursor',
          '.inspector .editor-status .editor-status-text',
          '.inspector .editor-status .text-button',
          '.file-editor .editor-code',
          '.status-editing span',
          narrow
            ? '.inspector .editor-status .editor-status-more'
            : '.inspector .editor-status .editor-status-close',
        ])
          expect(
            await readable(page.locator(selector).first()),
            `${selector} (${theme}, ${size.width})`,
          ).toBeGreaterThanOrEqual(4.5);
        await outcome(page).getByRole('button', { name: 'Resolver…' }).click();
        await expect(versions).toBeVisible();
        for (const selector of [
          '.diff-list .diff-added code',
          '.diff-list .diff-removed code',
          '.diff-list .diff-number',
        ])
          expect(
            await readable(versions.locator(selector).first()),
            `${selector} (${theme}, ${size.width})`,
          ).toBeGreaterThanOrEqual(4.5);
        await page.screenshot({
          path: test.info().outputPath(`editor-${size.width}-${theme}.png`),
        });
        await versions.getByRole('button', { name: 'Decidir depois' }).click();
        await expect(versions).toHaveCount(0);
        await runMoreAction(page, `Ativar tema ${next}`);
      }
      await versions.waitFor({ state: 'detached' });
      await outcome(page).getByRole('button', { name: 'Resolver…' }).click();
      await versions.getByRole('button', { name: 'Descartar meu texto' }).click();
      await closeEditor(page);
      expect((await inspector.boundingBox())!.width).toBe(before);
      await page.locator('.inspector .edit-button').focus();
      await page.keyboard.press('Enter');
      await expect(text).toBeFocused();
      // The newline hint can move Close into More. Follow the visible focus order.
      const focused = page.locator('.inspector .editor-status button:focus-visible');
      await page.keyboard.press('Tab');
      await expect(focused).toHaveCount(1);
      await page.keyboard.press('Shift+Tab');
      await expect(text).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(focused).toHaveCount(1);
      expect(await focused.evaluate((element) => getComputedStyle(element).outlineStyle)).not.toBe(
        'none',
      );
    } finally {
      await cleanup();
    }
  });

test('editing an audit target keeps the selected line in sight even after a slow layout', async ({
  page,
}) => {
  const lines = Array.from({ length: 1200 }, (_, index) =>
    index === 899 ? 'Veja [o fim](fim-ausente.md) aqui.' : 'Texto.',
  );
  const root = editProject({ 'longo.md': lines.join('\n') });
  const cleanup = await openForEditing(page, root);
  try {
    await selectFile(page, join(root, 'longo.md'));
    await openLine(page, 900);
    const number = page.locator('.inspector .highlight-line[data-line="900"] > span').first();
    await expect(number).toBeInViewport();
    await still(page);
    const top = (await number.boundingBox())!.y;
    await page.evaluate(() => {
      // Simulate time spent laying out the entire document after the shorter preview.
      const now = performance.now.bind(performance);
      const delay = (event: FocusEvent) => {
        if (!(event.target instanceof HTMLTextAreaElement)) return;
        document.removeEventListener('focus', delay, true);
        performance.now = () => now() + 500;
      };
      document.addEventListener('focus', delay, true);
    });
    await startEditing(page, 'longo.md', { allow: true });
    expect((await selection(page, 'longo.md')).text).toBe('fim-ausente.md');
    const current = page.locator('.editor-gutter > span').filter({ hasText: /^900$/ });
    await expect(current).toBeInViewport();
    await still(page);
    expect(Math.abs((await current.boundingBox())!.y - top)).toBeLessThan(0.51);
  } finally {
    await cleanup();
  }
});

test('edit a long file: 5,000 lines, opened at line 4,000 from the Auditoria, edited and saved without blocking the page (measured)', async ({
  page,
}) => {
  const lines = Array.from({ length: 5000 }, (_, index) =>
    index + 1 === 4000
      ? 'Veja [o fim](fim-ausente.md) aqui.'
      : `Linha ${index + 1} do documento longo.`,
  );
  const root = editProject({
    'AGENTS.md': '# Projeto\n[Longo](longo.md)\n',
    'longo.md': lines.join('\n') + '\n',
  });
  const cleanup = await openForEditing(page, root);
  await enableEditing(page, root);
  try {
    await page.reload();
    await page.getByRole('button', { name: 'Auditoria', exact: true }).click();
    await showAudit(page, 'Problemas');
    await auditRow(page, 'fim-ausente.md').first().locator('.file-observation-line').click();
    await expect(page.locator('.inspector .highlight-line')).toHaveAttribute('data-line', '4000');
    let started = Date.now();
    const text = await startEditing(page, 'longo.md');
    const openMs = Date.now() - started;
    expect((await selection(page, 'longo.md')).text).toBe('fim-ausente.md');
    const placed = await text.evaluate((area: HTMLTextAreaElement) => ({
      scroll: area.closest('.inspector-scroll')!.scrollTop,
      own: area.scrollHeight - area.clientHeight,
      lineHeight: parseFloat(getComputedStyle(area).lineHeight),
    }));
    expect(placed.scroll).toBeGreaterThan(placed.lineHeight * 3000);
    expect(placed.own).toBe(0);
    started = Date.now();
    await page.keyboard.type('fim.md');
    const typeMs = Date.now() - started;
    await expect(page.locator('.status-bar [data-key="cursor"]')).toContainText('Linha 4000');
    started = Date.now();
    await text.press('Control+s');
    await expect(outcome(page)).toContainText('L4000 resolvida');
    const saveMs = Date.now() - started;
    expect(readFileSync(join(root, 'longo.md'), 'utf8').split('\n')[3999]).toBe(
      'Veja [o fim](fim.md) aqui.',
    );
    test.info().annotations.push({
      type: 'medida',
      description: `5.000 linhas: abrir o editor na linha 4.000 ${openMs} ms; digitar 6 caracteres ${typeMs} ms; salvar e reler ${saveMs} ms`,
    });
    expect(openMs).toBeLessThan(3000);
    expect(typeMs).toBeLessThan(3000);
    expect(saveMs).toBeLessThan(5000);
  } finally {
    await cleanup();
  }
});

test('edit session: on, two files edited, a conflict, an undo, off; every other file is byte for byte the same, no temporary is left, and the app state has no document text', async ({
  page,
}) => {
  const root = editProject({
    'AGENTS.md': '# Projeto\n[A](a.md)\n[B](docs/b.md)\n',
    'a.md': '# A\n\nTexto único de A.\n',
    'docs/b.md': '# B\n\nTexto único de B.\n',
    'docs/c.md': '# C\n',
    'outros/d.txt': 'D\n',
  });
  const before = tree(root);
  const cleanup = await openForEditing(page, root);
  try {
    await selectFile(page, join(root, 'a.md'));
    const a = await startEditing(page, 'a.md', { allow: true });
    await a.fill('# A\n\nSegredo editado de A.\n');
    await a.press('Control+s');
    await expect(outcome(page)).toContainText('Salvo · ');
    await outcome(page).getByRole('button', { name: 'Desfazer' }).click();
    await expect(outcome(page)).toContainText('Gravação desfeita');
    await selectFile(page, join(root, 'docs/b.md'));
    const b = await startEditing(page, 'b.md');
    await b.fill('# B\n\nSegredo editado de B.\n');
    writeFileSync(join(root, 'docs/b.md'), '# B\n\nDe outro programa.\n');
    await b.press('Control+s');
    const versions = page.getByRole('dialog', { name: 'O arquivo mudou no disco' });
    await expect(versions.getByRole('button', { name: 'Decidir depois' })).toBeFocused();
    await versions.getByRole('button', { name: 'Descartar meu texto' }).click();
    await expect(b).toHaveValue('# B\n\nDe outro programa.\n');
    const bar = page.locator('.status-bar');
    await bar.getByRole('button', { name: 'Edição ligada: projeto' }).click();
    await page.getByRole('menuitem', { name: 'Desligar edição em projeto' }).click();
    await expect(summaryTool(page)).toBeVisible();
    await expect(bar.locator('[data-key="editing"]')).toHaveCount(0);

    const after = tree(root);
    expect(Buffer.from(after['a.md'].split(':')[2], 'base64').toString()).toBe(
      '# A\n\nTexto único de A.\n',
    );
    expect(Buffer.from(after['docs/b.md'].split(':')[2], 'base64').toString()).toBe(
      '# B\n\nDe outro programa.\n',
    );
    for (const name of ['a.md', 'docs/b.md']) {
      delete before[name];
      delete after[name];
    }
    expect(after).toEqual(before);
    expect(Object.keys(tree(root)).filter((name) => name.includes('.aae-edit-'))).toEqual([]);
    const state = readFileSync(
      join(process.env.AAE_UI_RUN_DIR!, 'state', 'workspace.json'),
      'utf8',
    );
    for (const secret of ['Segredo editado', 'Texto único', 'De outro programa'])
      expect(state).not.toContain(secret);
    expect(JSON.parse(state).editing?.[root]).toBeUndefined();
  } finally {
    await cleanup();
  }
});

test('edit save: "Salvando…" while it runs, one save for a double click, the undo asks when text was typed after the save, and a line of an observation moves the cursor in the editor', async ({
  page,
}) => {
  const root = editProject(files);
  const guide = join(root, 'docs/guia.md');
  const cleanup = await openForEditing(page, root);
  await enableEditing(page, root);
  try {
    await page.reload();
    await selectFile(page, guide);
    const text = await startEditing(page, 'guia.md');
    expect(await selection(page, 'guia.md')).toEqual({ text: '', start: 0, end: 0 });
    await text.press('Control+s');
    await expect(outcomeText(page)).toHaveText('Nada novo para salvar');
    await expect(page.locator('.status-bar [data-key="editing"]')).toHaveText(
      'Edição ligada: projeto',
    );
    await text.fill(files['docs/guia.md'].replace('Primeiro passo.', 'Primeiro passo, revisto.'));
    const saves: string[] = [];
    page.on('request', (request) => {
      if (request.url().endsWith('/api/edit/save')) saves.push(request.postData() ?? '');
    });
    await page.route('**/api/edit/save', async (route) => {
      await new Promise((done) => setTimeout(done, 800));
      await route.continue();
    });
    const save = page.locator('.inspector .inspector-edit .edit-save');
    await expect(page.locator('.inspector .inspector-edit button')).toHaveText(['Salvar']);
    for (const name of ['Ver mudanças', 'Fechar editor'])
      await expect(outcome(page).getByRole('button', { name, exact: true })).toBeVisible();
    await save.dblclick();
    await expect(outcomeText(page)).toHaveText('Salvando…');
    await expect(save).toHaveText('Salvar');
    await expect(save).toHaveAttribute('aria-disabled', 'true');
    await text.press('Control+s');
    await expect(outcome(page)).toContainText('Salvo · +1 −1');
    await expect(save).not.toHaveAttribute('aria-disabled');
    expect(saves).toHaveLength(1);
    await page.unrouteAll();

    await text.press('Control+End');
    await page.keyboard.type('Depois.\n');
    await outcome(page).getByRole('button', { name: 'Desfazer' }).click();
    const question = page.getByRole('dialog', { name: 'Desfazer a última gravação?' });
    await expect(question).toContainText(
      'Desfazer volta o arquivo ao texto anterior e descarta o que você digitou depois de salvar.',
    );
    await expect(question.getByRole('button', { name: 'Cancelar' })).toBeFocused();
    await question.getByRole('button', { name: 'Cancelar' }).click();
    await expect(text).toHaveValue(/Depois\.\n$/);
    expect(readFileSync(guide, 'utf8')).toContain('Primeiro passo, revisto.');
    await outcome(page).getByRole('button', { name: 'Desfazer' }).click();
    await question.getByRole('button', { name: 'Desfazer' }).click();
    await expect(outcome(page)).toContainText('Gravação desfeita');
    await expect(text).toHaveValue(files['docs/guia.md']);
    expect(readFileSync(guide, 'utf8')).toBe(files['docs/guia.md']);

    await openLine(page, 5);
    await expect
      .poll(() => selection(page, 'guia.md').then((value) => value.text))
      .toBe('anexo-ausente.md');
    await expect(text).toBeFocused();
  } finally {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await cleanup();
  }
});

test('edit reading: the reading after a save keeps the traced path and the history, and raises no notice under the bar', async ({
  page,
}) => {
  const root = editProject(files);
  const guide = join(root, 'docs/guia.md');
  const cleanup = await openForEditing(page, root);
  await enableEditing(page, root);
  try {
    await page.reload();
    await page.getByRole('button', { name: 'Caminho', exact: true }).click();
    await page.getByLabel('Arquivo de origem A').fill('projeto/AGENTS.md');
    await page.getByLabel('Arquivo de destino B').fill('projeto/docs/guia.md');
    await page.getByLabel('Arquivo de destino B').press('Enter');
    const summary = page.locator('.trace-summary');
    await expect(summary).toHaveText('1 passo');
    await selectFile(page, guide);
    const back = page.getByRole('button', { name: 'Voltar seleção' });
    await expect(back).toBeEnabled();
    const text = await startEditing(page, 'guia.md');
    await text.fill(files['docs/guia.md'].replace('anexo-ausente.md', 'certo.md'));
    await text.press('Control+s');
    await expect(outcome(page)).toContainText('1 resolvida');
    await expect(summary).toHaveText('1 passo');
    await expect(page.getByLabel('Arquivo de origem A')).toHaveValue('projeto/AGENTS.md');
    await expect(back).toBeEnabled();
    await expect(page.locator('.breadcrumbs [aria-current="location"]')).toHaveText('guia.md');
    await expect(page.locator('.bar-notices')).toHaveCount(0);
  } finally {
    await cleanup();
  }
});
