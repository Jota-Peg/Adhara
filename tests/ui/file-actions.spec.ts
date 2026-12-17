import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { openAllAuditFiles } from './audit-list';
import { runMoreAction } from './more-menu';
import {
  editProject,
  editorText,
  enableEditing,
  pickFile,
  startEditing,
  still,
} from './edit-helpers';
import {
  contrast,
  enterProject,
  openOnly,
  sessionHeaders,
  showFileMap,
  showMap,
  writeTree,
} from './helpers';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const remove = async (page: Page) => {
  await page.locator('#inspector-file-menu-button').click();
  await page.getByRole('menuitem', { name: 'Excluir arquivo…' }).click();
};
const screenshot = async (page: Page, name: string) => {
  await page.screenshot({ path: test.info().outputPath(name + '.png'), animations: 'disabled' });
};

test('deleting an open draft shows broken links, keeps unrelated drafts and repairs history and the scan', async ({
  page,
}) => {
  const root = editProject({
    'AGENTS.md': '[guide](docs/guide.md)\n',
    'docs/guide.md': 'Guide\n',
    'docs/other.md': 'Other\n',
  });
  const guide = join(root, 'docs/guide.md');
  const close = await openOnly(page, [root]);
  try {
    await page.goto('/');
    await enterProject(page);
    await expect(page.locator('.dock-tools .git-unavailable')).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    await pickFile(page, join(root, 'docs/other.md'));
    const other = await startEditing(page, 'other.md', { allow: true });
    await other.fill('Keep me');
    await pickFile(page, guide);
    const area = await startEditing(page, 'guide.md');
    await area.fill('Not saved');
    await remove(page);
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('AGENTS.md');
    await expect(dialog).toContainText('não salvas');
    await expect(button(page, 'Cancelar')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(area).toHaveValue('Not saved');
    expect(readFileSync(guide, 'utf-8')).toBe('Guide\n');
    await remove(page);
    await expect(button(page, 'Excluir arquivo')).toBeEnabled();
    await screenshot(page, 'delete');
    await button(page, 'Excluir arquivo').click();
    await expect(dialog).toHaveCount(0);
    await expect(page.locator('.breadcrumbs [aria-current="location"]')).toHaveText('docs');
    await expect(page.locator('.inspector')).toHaveCount(0);
    await expect(page.locator('.explorer .tree-item', { hasText: 'guide.md' })).toHaveCount(0);
    await expect(page.locator('.bar-notices')).toContainText('guide.md excluído');
    expect(existsSync(guide)).toBeFalsy();
    await page.keyboard.press('Alt+ArrowLeft');
    await expect(page.locator('.breadcrumbs [aria-current="location"]')).not.toHaveText('guide.md');
    await page.keyboard.press('Alt+ArrowRight');
    await expect(page.locator('.breadcrumbs [aria-current="location"]')).toHaveText('docs');
    await button(page, 'Comparar leituras').click();
    await expect(page.locator('.tool-changes')).toContainText('guide.md');
    await pickFile(page, join(root, 'docs/other.md'));
    await expect(other).toHaveValue('Keep me');
  } finally {
    await close();
  }
});

test('tree file actions are accessible from the keyboard and describe split desktop panels', async ({
  page,
}) => {
  const root = editProject({ 'AGENTS.md': '[Link](guide.md)', 'guide.md': 'Guide' });
  const close = await openOnly(page, [root]);
  try {
    await page.goto('/');
    await enterProject(page);
    const file = page.locator('.tree-file-row .tree-item', { hasText: 'guide.md' });
    const actions = button(page, 'Ações do arquivo guide.md');
    await expect(actions).toBeInViewport();
    expect(
      await actions.evaluate((el) => {
        const { x, y, width, height } = el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(x + width / 2, y + height / 2));
      }),
    ).toBe(true);
    await file.focus();
    await file.press('Tab');
    await expect(actions).toBeFocused();
    await actions.press('Enter');
    const del = page.getByRole('menuitem', { name: 'Excluir arquivo…' });
    await expect(del).toBeVisible();
    await screenshot(page, 'file-actions-tree');
    await del.click();
    await expect(page.getByRole('dialog')).toContainText('guide.md');
    await expect(button(page, 'Cancelar')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(actions).toBeFocused();
    await expect(page.locator('.inspector')).toHaveCount(0);
    await expect(file).not.toHaveAttribute('aria-current', 'true');
    await file.click();
    await expect(file).toHaveAttribute('aria-current', 'true');
    // Start wide with the inspector explicitly closed. A stale wide preference must
    // not hide the document the user opens later in the split window.
    await page.locator('.inspector-close').click();
    await expect(page.locator('.inspector')).toHaveCount(0);
    await page.setViewportSize({ width: 749, height: 396 });
    const toggle = page.locator('.explorer-toggle');
    await toggle.click();
    await expect(actions).toBeInViewport({ ratio: 1 });
    const inspect = page.locator('.tree-inspect');
    await expect(inspect).toBeInViewport({ ratio: 1 });
    await screenshot(page, 'split-tree-actions');
    const more = page.locator('.app-header').getByRole('button', { name: 'Mais', exact: true });
    await more.click();
    const showInspector = page.getByRole('menuitem', { name: 'Mostrar inspetor', exact: true });
    await expect(showInspector).toHaveAccessibleDescription('Recolhe o explorador');
    await screenshot(page, 'split-show-inspector');
    await showInspector.click();
    await expect(toggle).toHaveAccessibleDescription('Recolhe o inspetor');
    await more.click();
    const showExplorer = page.getByRole('menuitem', { name: 'Mostrar explorador', exact: true });
    await expect(showExplorer).toHaveAccessibleDescription('Recolhe o inspetor');
    await expect(showExplorer.locator('.menu-description')).toBeInViewport({ ratio: 1 });
    expect(await showExplorer.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBeTruthy();
    await screenshot(page, 'split-show-explorer');
    await showExplorer.click();
    await actions.click();
    await expect(del).toBeVisible();
    await screenshot(page, 'split-tree-menu');
    await del.click();
    await button(page, 'Permitir uma vez').click();
    await expect(page.getByRole('dialog')).toContainText('AGENTS.md');
    await page.keyboard.press('Escape');
    expect(readFileSync(join(root, 'guide.md'), 'utf8')).toBe('Guide');
    await expect(actions).toBeFocused();
    await expect(inspect).toBeVisible();
    await inspect.click();
    await expect(button(page, 'Editar')).toBeVisible();
    await page.setViewportSize({ width: 1280, height: 720 });
    await still(page);
    await expect(button(page, 'Editar')).toBeInViewport();
    await expect(page.locator('.inspector .source-code')).toContainText('Guide');
    await screenshot(page, 'kept-inspector');
  } finally {
    await close();
  }
});

for (const saved of [false, true]) {
  test(`deleting a different file in the tree keeps the ${saved ? 'saved editor' : 'open draft'} and review shortcuts`, async ({
    page,
  }) => {
    const { root, git } = repository();
    const guide = join(root, 'guide.md');
    writeFileSync(guide, 'Original');
    writeFileSync(join(root, 'AGENTS.md'), '[Old](old.md)');
    const close = await openOnly(page, [root]);
    try {
      await enableEditing(page, root);
      await page.goto('/');
      await enterProject(page, 'demo-git');
      if (saved) await showMap(page);
      await pickFile(page, guide);
      const area = await startEditing(page, 'guide.md');
      await area.fill('Keep this text');
      if (saved) {
        await area.press('Control+s');
        await expect(button(page, 'Desfazer')).toBeVisible();
      }
      await area.press('Home');
      await area.press('Shift+Control+ArrowRight');
      const selection = () =>
        area.evaluate((text: HTMLTextAreaElement) =>
          text.value.slice(text.selectionStart, text.selectionEnd),
        );
      const before = await selection();
      expect(before.trim()).toBe('Keep');
      const item = page.locator('.tree-item', { hasText: 'old.md' });
      await item.click({ button: 'right' });
      await page.getByRole('menuitem', { name: 'Excluir arquivo…' }).click();
      await button(page, 'Excluir arquivo').click();
      const notice = page.locator('.action-notice');
      await expect(notice).toContainText('old.md excluído');
      await expect(page.locator('.tree-deletion del')).toHaveText('old.md');
      await expect(page.locator('.tree-item[aria-current=true]')).toHaveAttribute('title', guide);
      await expect(area).toBeVisible({ timeout: 2500 });
      await expect(area).toHaveValue('Keep this text');
      expect(await selection()).toBe(before);
      await expect(button(page, 'Abrir AGENTS.md na linha 1')).toBeFocused();
      if (saved) await expect(button(page, 'Desfazer')).toBeVisible();
      else await expect(page.locator('.status-editing')).toContainText('1 não salvo');
      const markedRow = page.locator('.tree-file-row', { hasText: 'AGENTS.md' });
      const actionBox = await markedRow.locator('.tree-actions').boundingBox();
      const markerBox = await markedRow.locator('.tree-marker').boundingBox();
      expect(markerBox!.x + markerBox!.width).toBeLessThanOrEqual(actionBox!.x);
      await screenshot(page, saved ? 'retained-saved' : 'retained-draft');
      expect(readFileSync(guide, 'utf8')).toBe(saved ? 'Keep this text' : 'Original');
      expect(git('diff', '--cached', '--name-only').trim()).toBe('README.md');
      await button(page, 'Revisar no Git').click();
      await expect(page.getByRole('checkbox', { name: /old.md/ })).toBeChecked();
      await page.keyboard.press('Escape');
      await expect(notice).toHaveCount(0);
      await expect(area).toHaveValue('Keep this text');
      expect(await selection()).toBe(before);
    } finally {
      await close();
    }
  });
}

test('tree actions preserve the current file until confirmation and use the target project for Git', async ({
  page,
}) => {
  const { root, git } = repository();
  const other = editProject({ 'old.md': 'Keep this document' }, 'other');
  const close = await openOnly(page, [other, root]);
  try {
    await enableEditing(page, root);
    await page.goto('/');
    await enterProject(page, 'other');
    await pickFile(page, join(other, 'old.md'));
    const current = page.locator('.tree-item[aria-current=true]');
    const file = page.locator(`.tree-item[title="${join(root, 'old.md')}"]`);
    const del = page.getByRole('menuitem', { name: 'Excluir arquivo…' });
    await file.click({ button: 'right' });
    await expect(current).toHaveAttribute('title', join(other, 'old.md'));
    await expect(page.locator('.source-code')).toContainText('Keep this document');
    await expect(page.getByRole('menuitem', { name: 'Criar commit no Git…' })).toBeVisible();
    await screenshot(page, 'tree-menu-other');
    await del.click();
    await expect(page.getByRole('dialog')).toContainText('demo-git/old.md');
    await button(page, 'Cancelar').click();
    await expect(file).toBeFocused();
    await expect(current).toHaveAttribute('title', join(other, 'old.md'));
    await expect(page.locator('.source-code')).toContainText('Keep this document');
    await file.press('Shift+F10');
    await del.click();
    await button(page, 'Excluir arquivo').click();
    await expect(page.locator('.tree-deletion del')).toHaveText('old.md');
    await button(page, 'Revisar no Git').click();
    await expect(page.getByRole('dialog')).toContainText('demo-git');
    await expect(page.getByRole('checkbox', { name: /old.md/ })).toBeChecked();
    expect(git('diff', '--name-only').trim()).toBe('old.md');
    expect(readFileSync(join(other, 'old.md'), 'utf8')).toBe('Keep this document');
  } finally {
    await close();
  }
});

test('deleting a trace endpoint clears its typed destination even if a link keeps the missing node', async ({
  page,
}) => {
  const root = editProject({ 'AGENTS.md': '[guide](guide.md)', 'guide.md': 'Guide' });
  const close = await openOnly(page, [root]);
  try {
    await enableEditing(page, root);
    await page.goto('/');
    await enterProject(page);
    await pickFile(page, join(root, 'guide.md'));
    await button(page, 'Caminho').click();
    const source = page.getByLabel('Arquivo de origem A');
    const target = page.getByLabel('Arquivo de destino B');
    await source.fill('AGENTS.md');
    await target.fill('guide.md');
    await target.press('Enter');
    await expect(page.locator('.trace-summary')).toHaveText('1 passo');
    await remove(page);
    await button(page, 'Excluir arquivo').click();
    await expect(page.locator('.bar-notices')).toContainText('guide.md excluído');
    await expect(page.locator('.trace-summary')).toHaveCount(0);
    await expect(source).toHaveValue('AGENTS.md');
    await expect(target).toHaveValue('');
    await expect(button(page, 'Traçar')).toBeDisabled();
    await screenshot(page, 'deleted-trace-endpoint');
  } finally {
    await close();
  }
});

test('delete permission, cancellation and a late disk change never remove the new version', async ({
  page,
}) => {
  const root = editProject({ 'old.txt': 'Initial' });
  const path = join(root, 'old.txt');
  const close = await openOnly(page, [root]);
  try {
    await page.goto('/');
    await enterProject(page);
    await pickFile(page, path);
    await remove(page);
    await expect(page.getByRole('dialog')).toHaveAccessibleName('Permitir uma única exclusão?');
    await expect(page.getByRole('dialog')).toContainText('A edição continua desligada.');
    await expect(button(page, 'Cancelar')).toBeFocused();
    await expect(page.locator('.breadcrumbs [aria-current="location"]')).toHaveAccessibleName(
      'old.txt',
    );
    await button(page, 'Cancelar').click();
    expect(existsSync(path)).toBeTruthy();
    await remove(page);
    await button(page, 'Permitir uma vez').click();
    await expect(button(page, 'Excluir arquivo')).toBeEnabled();
    await expect(page.locator('.file-deletion')).toContainText('O Adhara não guarda cópias');
    await expect(page.locator('.file-deletion')).not.toContainText('último commit');
    writeFileSync(path, 'Changed after confirmation opened');
    await button(page, 'Excluir arquivo').click();
    await expect(page.getByRole('dialog').getByRole('alert')).toContainText('mudou no disco');
    expect(readFileSync(path, 'utf8')).toBe('Changed after confirmation opened');
    await page.getByRole('dialog').getByText('Reler').click();
    await expect(page.locator('.source-code')).toContainText('Changed after confirmation opened');
  } finally {
    await close();
  }
});

test('one-time permission leaves the agent instruction warning to the final deletion review', async ({
  page,
}) => {
  const root = editProject({ 'AGENTS.md': '# Instructions\n' }, 'Atlas');
  const close = await openOnly(page, [root]);
  try {
    await page.goto('/');
    await enterProject(page);
    const path = join(root, 'AGENTS.md');
    await pickFile(page, path);
    await button(page, 'Editar').click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('A recuperação pelo Git não está disponível neste projeto.');
    await expect(dialog).not.toContainText('commit');
    await screenshot(page, 'no-git-edit');
    await button(page, 'Cancelar').click();
    await remove(page);
    await expect(dialog).not.toContainText('Este arquivo contém instruções para os agentes.');
    await expect(dialog).toContainText('A permissão vale só para este arquivo.');
    await expect(dialog).not.toContainText('commit');
    await screenshot(page, 'instructions-grant');
    await button(page, 'Permitir uma vez').click();
    await expect(dialog).toContainText('Este arquivo contém instruções para os agentes.');
    await expect(dialog).toContainText('A recuperação pelo Git não está disponível');
    await expect(button(page, 'Cancelar')).toBeFocused();
    await screenshot(page, 'instructions-delete');
    await expect(button(page, 'Excluir arquivo')).toBeEnabled();
    const revoked = page.waitForResponse((response) =>
      response.url().endsWith('/api/edit/delete/cancel'),
    );
    await dialog.getByRole('button', { name: 'Cancelar', exact: true }).click();
    expect((await revoked).ok()).toBeTruthy();
    await expect(dialog).toBeHidden();
    await expect(page.locator('.inspector-more')).toBeFocused();
    expect(readFileSync(path, 'utf8')).toBe('# Instructions\n');
    await expect(page.locator('.status-editing')).toBeHidden();
    await remove(page);
    await button(page, 'Permitir uma vez').click();
    await button(page, 'Excluir arquivo').click();
    await expect(page.locator('.bar-notices')).toContainText('AGENTS.md excluído');
    await expect(page.locator('.status-editing')).toBeHidden();
    expect(existsSync(path)).toBeFalsy();
  } finally {
    await close();
  }
});

test('the project map includes only its own Claude memory, including after the last file is deleted', async ({
  page,
}) => {
  const root = editProject({ 'AGENTS.md': '# A\n', 'docs/one.md': 'Doc' }, 'map-project');
  const other = editProject({ 'AGENTS.md': '# Other' }, 'elsewhere');
  const home = join(process.env.AAE_UI_RUN_DIR!, 'home');
  const memory = join(home, '.claude', 'projects', root.replace(/[^A-Za-z0-9]/g, '-'), 'memory');
  writeTree(memory, { 'MEMORY.md': '[A](a.md)', 'a.md': 'One' });
  const close = await openOnly(page, [root, other]);
  try {
    await page.goto('/');
    await enterProject(page, 'map-project');
    await showMap(page);
    const card = page.locator('.memory-box');
    await expect(card).toBeInViewport({ ratio: 0.99 });
    await expect(card.locator('.memory-subtitle')).toContainText('Automática · externa');
    await expect(card.locator('.memory-subtitle > span')).toHaveAttribute(
      'title',
      'O Claude Code associa esta memória a map-project automaticamente, mesmo sem um link nos arquivos.\n' +
        memory,
    );
    await expect(card.locator('.memory-heading')).toHaveAccessibleDescription(memory);
    await page.locator('.app-header').getByRole('button', { name: 'Resumo', exact: true }).click();
    const summary = page.getByRole('dialog', { name: /^Resumo/ });
    await expect(summary).toContainText(
      'A memória externa do Claude Code aparece à parte no mapa.',
    );
    await screenshot(page, 'summary-memory');
    await page.keyboard.press('Escape');
    await expect(card.locator('.memory-location')).toHaveText('…/memory');
    const details = card.getByRole('button', { name: 'Pasta e caminho da memória' });
    await details.click();
    const info = page.getByRole('dialog', { name: 'Pasta e caminho da memória' });
    const shownMemory = '~' + memory.slice(home.length);
    await expect(info.locator('.memory-name')).toHaveText('Memória do Claude Code · map-project');
    await expect(info.locator('code')).toBeHidden();
    await screenshot(page, 'memory-project-name');
    await info.getByText('Caminho no disco', { exact: true }).click();
    await expect(info.locator('code')).toBeVisible();
    await expect(info.locator('code')).toHaveText(shownMemory);
    await expect(info.locator('code')).toHaveAttribute('title', memory);
    await expect(info).toContainText('map-project');
    await page.context().grantPermissions(['clipboard-write', 'clipboard-read']);
    await info.getByRole('button', { name: 'Copiar caminho' }).click();
    await expect(info.getByRole('status')).toHaveText('Caminho copiado');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(memory);
    await screenshot(page, 'memory-path');
    await page.keyboard.press('Escape');
    await expect(details).toBeFocused();
    await card.getByRole('button', { name: 'Links internos (1)' }).click();
    const relation = card.getByRole('group', { name: 'MEMORY.md aponta para a.md' });
    await expect(relation.getByRole('button')).toHaveText(['MEMORY.md', 'a.md']);
    await card.getByRole('button', { name: 'Arquivos (2)' }).click();
    await expect(card.locator('.memory-leaves button')).toHaveText(['MEMORY.md', 'a.md']);
    await card.locator('.memory-heading').click();
    await expect(card.locator('.memory-leaves')).toHaveCount(0);
    await card.locator('.memory-heading').click();
    await screenshot(page, 'memory-map');
    await card.getByText('a.md', { exact: true }).click();
    const filePath = page
      .locator('.inspector')
      .getByRole('button', { name: 'Caminho do arquivo de memória' });
    await expect(filePath).toHaveAttribute('title', join(memory, 'a.md'));
    await filePath.click();
    const fileInfo = page.getByRole('dialog', { name: 'Caminho do arquivo de memória' });
    await expect(fileInfo.locator('.memory-name')).toHaveText(
      'Memória do Claude Code · map-project',
    );
    await expect(fileInfo.locator('.memory-leaf-name')).toHaveText('a.md');
    await expect(fileInfo.locator('code')).toHaveText(join(shownMemory, 'a.md'));
    await expect(fileInfo.locator('code')).toHaveAttribute('title', join(memory, 'a.md'));
    await fileInfo.getByRole('button', { name: 'Copiar caminho' }).click();
    await expect(fileInfo.getByRole('status')).toHaveText('Caminho copiado');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(join(memory, 'a.md'));
    await screenshot(page, 'memory-file-path');
    await page.keyboard.press('Escape');
    await expect(filePath).toBeFocused();
    const linkedFolder = page.locator('.linked-root .linked-name').first();
    await expect(linkedFolder).toHaveAttribute('aria-expanded', 'true');
    await pickFile(page, join(root, 'AGENTS.md'));
    await expect(linkedFolder).toHaveAttribute('aria-expanded', 'true');
    await expect(card).toBeHidden();
    await page.locator('.linked-root .tree-file-row .tree-item', { hasText: 'MEMORY.md' }).click();
    await expect(page.locator('.inspector h2')).toHaveAttribute('title', join(memory, 'MEMORY.md'));
    await expect(card.getByRole('button', { name: 'MEMORY.md', exact: true })).toHaveAttribute(
      'aria-current',
      'true',
    );
    await expect(card).toBeInViewport({ ratio: 0.99 });
    await screenshot(page, 'memory-from-focus');
    await button(page, 'Voltar seleção').click();
    await expect(page.locator('.inspector h2')).toHaveAttribute('title', join(root, 'AGENTS.md'));
    await expect(card).toBeHidden();
    await linkedFolder.click();
    await expect(linkedFolder).toHaveAttribute('aria-expanded', 'false');
    await page.locator('.breadcrumbs button', { hasText: 'map-project' }).click();
    await showMap(page);
    for (const name of ['a.md', 'MEMORY.md']) {
      await card.getByText(name, { exact: true }).click();
      await expect(page.locator('.inspector h2')).toHaveAttribute('title', join(memory, name));
      await expect(page.locator('.breadcrumbs .breadcrumb-segments button')).toHaveText([
        'map-project',
        'Memória · Claude Code',
        name,
      ]);
      await expect(card.getByRole('button', { name, exact: true })).toHaveAttribute(
        'aria-current',
        'true',
      );
      if (name === 'a.md')
        await expect(page.locator('.linked-root .tree-file-row .tree-item')).toHaveText([
          'MEMORY.md',
          'a.md',
        ]);
      await remove(page);
      await expect(page.getByRole('dialog')).toContainText(memory);
      await button(page, 'Permitir uma vez').click();
      await button(page, 'Excluir arquivo').click();
      await expect(card.locator('.memory-leaves button', { hasText: name })).toHaveCount(0);
      await expect(page.locator('.inspector')).toHaveCount(0);
      expect(existsSync(join(memory, name))).toBeFalsy();
    }
    await expect(card).toContainText('Nenhum arquivo de memória');
    rmdirSync(memory);
    writeFileSync(join(memory, '..', 'private.md'), 'Do not read');
    await button(page, 'Reler projetos').click();
    await expect(card.locator('.memory-heading')).toHaveAttribute('title', join(memory, '..'));
    await expect(card).toContainText('Nenhum arquivo de memória');
    await expect(card).not.toContainText('private.md');
    await page.locator('.root-overview', { hasText: 'elsewhere' }).click();
    await showMap(page);
    await expect(card).toHaveCount(0);
  } finally {
    await close();
  }
});

test('a long memory list reveals the file selected through the explorer without moving the map', async ({
  page,
}) => {
  const root = editProject({ 'AGENTS.md': '# A' }, 'long-memory');
  const memory = join(
    process.env.AAE_UI_RUN_DIR!,
    'home',
    '.claude',
    'projects',
    root.replace(/[^A-Za-z0-9]/g, '-'),
    'memory',
  );
  writeTree(memory, {
    'MEMORY.md': '# Index',
    ...Object.fromEntries(
      Array.from({ length: 12 }, (_, i) => ['note-' + String(i).padStart(2, '0') + '.md', 'Note']),
    ),
  });
  const close = await openOnly(page, [root]);
  try {
    await page.goto('/');
    await enterProject(page);
    await showMap(page);
    const card = page.locator('.memory-box');
    await card.getByRole('button', { name: 'MEMORY.md', exact: true }).click();
    const folder = page.locator('.linked-root .linked-name').first();
    await expect(folder).toHaveAttribute('aria-expanded', 'true');
    const row = (name: string) =>
      page.locator('.linked-root .tree-file-row .tree-item', { hasText: name });
    const selected = card.locator('.memory-leaf button[aria-current]');
    await row('note-11.md').click();
    await expect(selected).toHaveText('note-11.md');
    await expect(selected).toBeInViewport({ ratio: 0.98 });
    await expect(card).toBeInViewport({ ratio: 0.98 });
    await screenshot(page, 'memory-long-selection');
    await row('MEMORY.md').click();
    await expect(selected).toHaveAccessibleName('MEMORY.md');
    await expect(selected).toHaveAccessibleDescription('Título do documento · Index');
    await expect(selected).toHaveAttribute('title', /^Título do documento · Index\n/);
    await expect(selected.locator('.memory-title')).toHaveText('Index');
    await expect(selected.locator('.memory-title')).toBeVisible();
    await expect(selected).toBeInViewport({ ratio: 0.98 });
  } finally {
    await close();
  }
});

test('opening the memory folder as its own project preserves the map shortcut and uses the owning inspector', async ({
  page,
}) => {
  const root = editProject({ 'CLAUDE.md': 'Instructions' }, 'linked');
  const memory = join(
    process.env.AAE_UI_RUN_DIR!,
    'home',
    '.claude',
    'projects',
    root.replace(/[^A-Za-z0-9]/g, '-'),
    'memory',
  );
  writeTree(memory, {
    'MEMORY.md': '[Choices](choice.md)',
    'choice.md': 'Use a local database',
    'subfolder/other.md': 'Other',
  });
  const close = await openOnly(page, [root, memory]);
  try {
    await page.setViewportSize({ width: 760, height: 570 });
    await page.goto('/');
    await enterProject(page, 'linked');
    await showMap(page);
    const card = page.locator('.memory-box');
    await expect(card.locator('.memory-leaves button')).toHaveText(['MEMORY.md', 'choice.md']);
    await card.getByRole('button', { name: 'choice.md' }).click();
    await expect(page.locator('.inspector .source-code')).toContainText('Use a local database');
    await expect(page.locator('.breadcrumbs')).toContainText('memory');
    await expect(page.locator('.breadcrumbs')).toContainText('choice.md');
    await screenshot(page, 'memory-owner');
  } finally {
    await close();
  }
});

function repository(name = 'demo-git') {
  const root = editProject(
    { 'AGENTS.md': 'Initial\n', 'old.md': 'Legacy', 'README.md': 'Read' },
    name,
  );
  const git = (...args: string[]) =>
    execFileSync('git', ['-C', root, ...args], {
      encoding: 'utf8',
      env: {
        ...process.env,
        HOME: join(process.env.AAE_UI_RUN_DIR!, 'home'),
        GIT_CONFIG_NOSYSTEM: '1',
      },
    });
  git('init', '-q', '-b', 'main');
  git('config', 'user.name', 'Example');
  git('config', 'user.email', 'test@example.invalid');
  git('add', '.');
  git('commit', '-qm', 'Initial');
  writeFileSync(join(root, 'README.md'), 'Keep staged');
  git('add', 'README.md');
  return { root, git };
}

test('the split explorer keeps the project map through a nested selection and a visit to Context', async ({
  page,
}) => {
  const root = editProject(
    {
      'CLAUDE.md': '@AGENTS.md\n',
      'AGENTS.md': '[Guide](docs/guide.md)',
      'docs/guide.md': 'Guide',
      'docs/old.md': 'Old',
      'README.md': '[Start](AGENTS.md)',
    },
    'Aurora',
  );
  writeMapMemory(root);
  const close = await openOnly(page, [root]);
  try {
    await page.setViewportSize({ width: 749, height: 396 });
    await page.goto('/');
    await enterProject(page, 'Aurora');
    await showMap(page);
    const map = page.locator('.folder-map');
    await expect(map.locator('.memory-box')).toBeVisible();
    await runMoreAction(page, 'Mostrar inspetor');
    await expect(page.locator('.inspector')).toBeVisible();
    const tree = page.locator('.explorer');
    await page.locator('.explorer-toggle').click();
    await expect(page.locator('.inspector')).toBeHidden();
    const guide = tree.locator('.tree-item', { hasText: 'guide.md' });
    if (!(await guide.isVisible()))
      await tree
        .locator('.tree-directory-row', { hasText: 'docs' })
        .locator('.tree-directory-toggle')
        .click();
    await guide.click();
    await expect(map.locator('.inspected-child')).toHaveText('guide.md', { timeout: 2000 });
    await expect(page.locator('.inspector .source-code')).toContainText('Guide');
    await screenshot(page, 'nested-from-split-tree');
    await button(page, 'Contexto de Aurora').click();
    await expect(page.locator('.context-session-folder')).toHaveText('Sessão em docs');
    const imported = page.locator('.context-row.is-import', { hasText: 'AGENTS.md' });
    await expect(imported).toContainText('Exige aprovação', { timeout: 2000 });
    const reason = imported.locator('.context-approval');
    await expect(reason).toBeInViewport({ ratio: 1 });
    expect(
      await reason.evaluate(
        (el) => el.getBoundingClientRect().right <= el.parentElement!.getBoundingClientRect().right,
      ),
    ).toBe(true);
    await screenshot(page, 'approval-in-context');
    await button(page, 'Mapa de Aurora').click();
    await expect(map.locator('.inspected-child')).toHaveText('guide.md');
    await expect(map.locator('.memory-box')).toBeVisible();
    await expect(page.locator('.inspector .source-code')).toContainText('Guide');
    await screenshot(page, 'map-after-context');
    await page.locator('.explorer-toggle').click();
    const reopen = page.locator('.crumb-inspect');
    await expect(reopen).toBeVisible();
    await still(page);
    for (const part of [page.locator('.breadcrumb-root'), page.locator('.crumb-file > span')]) {
      expect(await part.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    }
    await screenshot(page, 'split-file-return');
    await reopen.click();
    await expect(page.locator('.inspector .source-code')).toContainText('Guide');
  } finally {
    await close();
  }
});

test('the tree keeps a visible folder map while inspecting nested files until focus is requested', async ({
  page,
}) => {
  const root = editProject({
    'CLAUDE.md': '@AGENTS.md\n[Legacy](docs/legacy.md)',
    'AGENTS.md': '[Guide](docs/guide.md)',
    'docs/guide.md': 'Guide',
    'docs/legacy.md': 'Legacy',
    'README.md': '[Start](AGENTS.md)',
    '.claude/rules/style.md': 'Style',
  });
  writeMapMemory(root);
  const close = await openOnly(page, [root]);
  try {
    await page.setViewportSize({ width: 1512, height: 806 });
    await page.goto('/');
    const count = page.locator('.home-row .structure-count').nth(1);
    await expect(count.locator('[aria-hidden]')).toHaveText('2');
    await expect(count).toHaveAttribute('title', /AGENTS\.md\nCLAUDE\.md\n.*Contexto/);
    await expect(count).toContainText('As regras em .claude/rules/');
    await expect(
      page.locator('.home-list .structure-heading', { hasText: 'Instruções' }),
    ).toHaveAttribute('title', /nome do arquivo/);
    await screenshot(page, 'home-instruction-count');
    await enterProject(page);
    await showMap(page);
    const map = page.locator('.folder-map');
    const inspector = page.locator('.inspector .source-code');
    await map.locator('.memory-box').getByText('decisions.md', { exact: true }).click();
    await expect(inspector).toContainText('Decisions');
    const tree = page.locator('.explorer');
    const guide = tree.locator('.tree-item', { hasText: 'guide.md' });
    if (!(await guide.isVisible()))
      await tree
        .locator('.tree-directory-row', { hasText: 'docs' })
        .locator('.tree-directory-toggle')
        .click();
    await guide.click();
    await expect(inspector).toContainText('Guide');
    await expect(map.locator('.item-tile.focused')).toContainText('docs');
    await expect(map.locator('.memory-box')).toBeVisible();
    const child = map.locator('.item-tile.focused > .inspected-child');
    await expect(child).toHaveText('guide.md', { timeout: 1500 });
    await expect(map.locator('.item-tile.focused .tile-name')).toHaveText('docs');
    await expect(map.locator('.item-tile.focused .item-facts')).toContainText('2 arquivos');
    await expect(button(page, 'Focar seleção')).toHaveAccessibleDescription(
      join(root, 'docs/guide.md'),
    );
    const counts = map.locator('.item-tile.focused .tile-foot > span:last-child');
    await expect(counts).toHaveAttribute('title', /2 arquivos/);
    await screenshot(page, 'retained-overview');
    for (const [width, height] of [
      [1280, 720],
      [1030, 670],
      [749, 396],
    ]) {
      await page.setViewportSize({ width, height });
      await still(page);
      await expect(inspector).toBeVisible();
      await expect(map.locator('.item-tile, .memory-box')).toHaveCount(6);
      await expect
        .poll(() =>
          map.evaluate((el) => {
            const area = el.getBoundingClientRect();
            return [
              ...el.querySelectorAll(
                '.item-tile, .memory-box, .map-controls, .react-flow__edge-path',
              ),
            ].every((element) => {
              const r = element.getBoundingClientRect();
              return (
                r.left >= area.left &&
                r.right <= area.right &&
                r.bottom <= area.bottom &&
                (element.matches('.map-controls') || r.top >= area.top + 32)
              );
            });
          }),
        )
        .toBeTruthy();
      await expect(child).toBeInViewport({ ratio: 1 });
      expect(
        await child.evaluate((el) => {
          const title = el.previousElementSibling!.getBoundingClientRect();
          const row = el.getBoundingClientRect();
          const foot = el.nextElementSibling!.getBoundingClientRect();
          const file = el.querySelector('bdi')!;
          return (
            row.top >= title.bottom &&
            row.bottom <= foot.top &&
            file.clientWidth >= file.scrollWidth &&
            file.clientHeight >= file.scrollHeight
          );
        }),
      ).toBe(true);
      await screenshot(page, 'retained-' + width);
    }
    await page.setViewportSize({ width: 1512, height: 806 });
    await tree.locator('.tree-item', { hasText: 'legacy.md' }).click();
    await expect(inspector).toContainText('Legacy');
    await expect(map.locator('.item-tile.focused')).toContainText('docs');
    await button(page, 'Focar seleção').click();
    await expect(page.locator('.map-file-focus')).toContainText('legacy.md');
    await expect(map).toHaveCount(0);
    await button(page, 'Contexto de projeto').click();
    await expect(page.locator('.context-session-folder')).toHaveText('Sessão em docs');
    await expect(page.locator('.context-session-folder')).toHaveAttribute(
      'title',
      join(root, 'docs'),
    );
    await expect(page.locator('.context-list')).toBeVisible();
    await expect(page.locator('.context-row.is-import .context-approval')).toHaveText(
      'Exige aprovação',
      { timeout: 2000 },
    );
    await screenshot(page, 'context-session');
    await button(page, 'Mapa de projeto').click();
    await expect(map.locator('.map-notes')).toHaveText('Pasta · docs');
    await guide.click();
    await expect(map.locator('.item-tile.focused')).toContainText('guide.md');
    await expect(inspector).toContainText('Guide');
    await expect(map.locator('.memory-box')).toHaveCount(0);
    await screenshot(page, 'retained-subfolder');
  } finally {
    await close();
  }
});

test('a folder map with a file selected names the folder and can reopen its inspector without entering focus', async ({
  page,
}) => {
  const root = editProject({ 'AGENTS.md': '[Read](docs/guide.md)', 'docs/guide.md': 'Guide' });
  const close = await openOnly(page, [root]);
  try {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/');
    await enterProject(page);
    await pickFile(page, join(root, 'docs/guide.md'));
    await showMap(page);
    const map = page.locator('.folder-map');
    await expect(map.locator('.map-notes')).toHaveText('Pasta · docs');
    await page.locator('.inspector-close').click();
    const open = map.getByRole('button', { name: 'Abrir guide.md no inspetor' });
    await expect(open).toBeVisible();
    await screenshot(page, 'selected-file-in-folder');
    await open.press('Enter');
    await expect(page.locator('.inspector .source-code')).toContainText('Guide');
    await expect(map.locator('.map-notes')).toHaveText('Pasta · docs');
    await expect(page.locator('.map-file-focus')).toHaveCount(0);
  } finally {
    await close();
  }
});

test('the inspector exposes its active panel and switches tabs by keyboard without losing the draft', async ({
  page,
}) => {
  const root = editProject({ 'AGENTS.md': 'Read me' });
  const close = await openOnly(page, [root]);
  try {
    await page.goto('/');
    await enterProject(page);
    await pickFile(page, join(root, 'AGENTS.md'));
    const area = await startEditing(page, 'AGENTS.md', { allow: true });
    await area.fill('Kept draft');
    const inspector = page.getByRole('complementary', { name: 'Inspetor' });
    const tabs = inspector.getByRole('tablist', { name: 'Detalhes do arquivo' });
    await expect(tabs.getByRole('tab')).toHaveText([
      'Arquivo',
      'Relações',
      'Evidências',
      'Anotações',
    ]);
    const active = tabs.getByRole('tab', { selected: true });
    await expect(active).toHaveText('Arquivo');
    await active.focus();
    for (const [key, name] of [
      ['ArrowLeft', 'Anotações'],
      ['ArrowRight', 'Arquivo'],
      ['ArrowRight', 'Relações'],
      ['ArrowRight', 'Evidências'],
      ['End', 'Anotações'],
      ['Home', 'Arquivo'],
    ]) {
      await page.keyboard.press(key);
      await expect(active).toHaveText(name);
      await expect(active).toBeFocused();
      await expect(tabs.locator('[tabindex="0"]')).toHaveCount(1);
      await expect(inspector.getByRole('tabpanel', { name, exact: true })).toBeVisible();
    }
    await expect(area).toHaveValue('Kept draft');
    expect(readFileSync(join(root, 'AGENTS.md'), 'utf8')).toBe('Read me');
  } finally {
    await close();
  }
});

test('a save refreshes Git status and a deletion keeps the remaining verified labels', async ({
  page,
}) => {
  const { root, git } = repository();
  const path = join(root, 'AGENTS.md');
  const extra = join(root, 'EXTRA.md');
  writeFileSync(extra, 'Before review');
  const close = await openOnly(page, [root]);
  let reads = 0;
  page.on('request', (req) => {
    if (req.url().endsWith('/api/git/status')) reads++;
  });
  try {
    await enableEditing(page, root);
    await page.goto('/');
    await enterProject(page, 'demo-git');
    await button(page, 'Commit no Git em demo-git').click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('checkbox', { name: /README/ })).not.toBeChecked();
    await page.keyboard.press('Escape');
    const labels = page.locator('.tree-file-row .git-file-status');
    await expect(labels).toHaveText(['Novo', 'Preparado']);
    writeFileSync(extra, 'After review');
    await pickFile(page, path);
    const area = await startEditing(page, 'AGENTS.md');
    await area.fill('Change');
    await area.press('Control+s');
    await expect(labels).toHaveText(['Modificado', 'Novo', 'Preparado']);
    await expect(page.locator('.structure-row .git-file-status')).toHaveText([
      'Modificado',
      'Novo',
      'Preparado',
    ]);
    await screenshot(page, 'staged-with-saved');
    await pickFile(page, join(root, 'old.md'));
    await remove(page);
    await button(page, 'Excluir arquivo').click();
    await expect(page.locator('.action-notice')).toContainText('old.md excluído');
    await expect(labels).toHaveText(['Modificado', 'Novo', 'Preparado']);
    await expect(page.locator('.tree-deletion del')).toHaveText('old.md');
    await expect(page.locator('.tree-deletion small')).toHaveText('Excluído');
    expect(reads).toBe(3);
    expect(git('diff', '--cached', '--name-only').trim()).toBe('README.md');
    await screenshot(page, 'staged-after-delete');
    await button(page, 'Reler projetos').click();
    await expect(labels).toHaveText(['Modificado', 'Novo', 'Preparado']);
    await expect.poll(() => reads).toBe(4);
  } finally {
    await close();
  }
});

test('opening a project shows pre-existing Git changes before editing or opening review', async ({
  page,
}) => {
  const { root, git } = repository();
  writeFileSync(join(root, 'old.md'), 'Changed before this edit');
  const close = await openOnly(page, [root]);
  const queries: string[] = [];
  page.on('request', (req) => {
    if (req.url().endsWith('/api/git/status')) queries.push(req.postDataJSON().root);
  });
  try {
    await page.goto('/');
    await enterProject(page, 'demo-git');
    await pickFile(page, join(root, 'AGENTS.md'));
    await expect(page.locator('.inspector .file-lines')).toHaveText('1 linha');
    await expect(page.locator('.source-code > [data-line]')).toHaveCount(1);
    await button(page, 'Editar').click();
    await button(page, 'Cancelar').click();
    expect(queries).toEqual([root]);
    const area = await startEditing(page, 'AGENTS.md', { allow: true, project: 'demo-git' });
    const labels = page.locator('.tree-file-row .git-file-status');
    await expect(labels).toHaveText(['Modificado', 'Preparado']);
    await expect(page.locator('.structure-row .git-file-status')).toHaveText([
      'Modificado',
      'Preparado',
    ]);
    await screenshot(page, 'staging-before-typing');
    await area.fill('Updated here');
    await area.press('Control+s');
    await expect(labels).toHaveText(['Modificado', 'Modificado', 'Preparado']);
    await screenshot(page, 'staging-after-save');
    await pickFile(page, join(root, 'README.md'));
    await startEditing(page, 'README.md');
    await expect(labels).toHaveText(['Modificado', 'Modificado', 'Preparado']);
    expect(queries).toEqual([root, root]);
    expect(git('diff', '--cached', '--name-only').trim()).toBe('README.md');
    await button(page, 'Commit no Git em demo-git').click();
    await expect(page.getByRole('checkbox', { checked: true })).toHaveCount(1);
    await expect(page.getByRole('checkbox', { name: /AGENTS/ })).toBeChecked();
    await expect(page.getByRole('checkbox', { name: /README/ })).not.toBeChecked();
    await expect(page.locator('.commit-scope-summary')).toHaveText('3 alterações no projeto');
    expect(queries).toEqual([root, root]);
  } finally {
    await close();
  }
});

test('a slow project status check cannot overwrite newer staging from an explicit review', async ({
  page,
}) => {
  const { root, git } = repository();
  const close = await openOnly(page, [root]);
  let proceed!: () => void;
  const gate = new Promise<void>((resolve) => {
    proceed = resolve;
  });
  let checks = 0;
  await page.route('**/api/git/status', async (route) => {
    if (checks) return route.continue();
    const response = await route.fetch();
    checks++;
    await gate;
    await route.fulfill({ response });
  });
  try {
    await enableEditing(page, root);
    await page.goto('/');
    await enterProject(page);
    await pickFile(page, join(root, 'AGENTS.md'));
    const area = await startEditing(page, 'AGENTS.md');
    await area.fill('Draft');
    await expect.poll(() => checks).toBe(1);
    git('restore', '--staged', 'README.md');
    await button(page, 'Commit no Git em demo-git').click();
    await expect(page.getByRole('checkbox', { name: /README/ })).toBeVisible();
    await page.keyboard.press('Escape');
    const labels = page.locator('.tree-file-row .git-file-status');
    await expect(labels).toHaveText(['Modificado']);
    const late = page.waitForResponse('**/api/git/status');
    proceed();
    await (await late).finished();
    await area.press('End');
    await expect(labels).toHaveText(['Modificado']);
    await expect(area).toHaveValue('Draft');
  } finally {
    proceed();
    await close();
  }
});

test('Git status failure leaves the editor usable and an explicit review can retry', async ({
  page,
}) => {
  const { root } = repository();
  const close = await openOnly(page, [root]);
  try {
    await enableEditing(page, root);
    await page.goto('/');
    await page.route('**/api/git/status', (route) => route.abort('connectionfailed'), {
      times: 1,
    });
    const failed = page.waitForEvent('requestfailed', {
      predicate: (req) => req.url().endsWith('/api/git/status'),
    });
    await enterProject(page);
    await pickFile(page, join(root, 'AGENTS.md'));
    const area = await startEditing(page, 'AGENTS.md');
    await failed;
    await area.fill('Safe draft');
    await expect(page.locator('.tree-file-row .git-file-status')).toHaveCount(0);
    await expect(page.getByRole('alert')).toHaveCount(0);
    await button(page, 'Commit no Git em demo-git').click();
    await expect(page.getByRole('checkbox', { name: /README/ })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('.tree-file-row .git-file-status')).toHaveText(['Preparado']);
    await expect(area).toHaveValue('Safe draft');
  } finally {
    await close();
  }
});

test('a failed status refresh after saving keeps the local confirmation and unrelated staging', async ({
  page,
}) => {
  const { root, git } = repository();
  const path = join(root, 'AGENTS.md');
  const close = await openOnly(page, [root]);
  try {
    await enableEditing(page, root);
    await page.goto('/');
    await enterProject(page);
    await pickFile(page, path);
    const area = await startEditing(page, 'AGENTS.md');
    const labels = page.locator('.tree-file-row .git-file-status');
    await expect(labels).toHaveText(['Preparado']);
    await page.route('**/api/git/status', (route) => route.abort('connectionfailed'), {
      times: 1,
    });
    const failed = page.waitForEvent('requestfailed', {
      predicate: (req) => req.url().endsWith('/api/git/status'),
    });
    await area.fill('Saved without status');
    await area.press('Control+s');
    await failed;
    await expect(page.locator('.tree-saved')).toHaveText('Salvo');
    await expect(labels).toHaveText(['Preparado']);
    expect(readFileSync(path, 'utf8')).toBe('Saved without status');
    expect(git('diff', '--cached', '--name-only').trim()).toBe('README.md');
    await button(page, 'Commit no Git em demo-git').click();
    await expect(page.getByRole('checkbox', { name: /AGENTS/ })).toBeChecked();
    await expect(page.getByRole('checkbox', { name: /README/ })).not.toBeChecked();
    await page.keyboard.press('Escape');
    await expect(labels).toHaveText(['Modificado', 'Preparado']);
  } finally {
    await close();
  }
});

test('entering a project checks status only for that project and a rescan refreshes labels', async ({
  page,
}) => {
  const { root, git } = repository();
  writeFileSync(join(root, 'AGENTS.md'), 'Modified text');
  const close = await openOnly(page, [root]);
  const statuses: string[] = [];
  let reviews = 0;
  page.on('request', (request) => {
    if (request.url().endsWith('/api/git/changes')) reviews++;
    if (request.url().endsWith('/api/git/status')) statuses.push(request.postDataJSON().root);
  });
  try {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/');
    await expect(page.locator('.home-list')).toBeVisible();
    expect(statuses).toEqual([]);
    await enterProject(page, 'demo-git');
    const tree = page.locator('.tree-file-row .git-file-status');
    const table = page.locator('.structure-row .git-file-status');
    await expect(page.locator('.structure-open', { hasText: 'README.md' })).toBeVisible();
    await expect(tree).toHaveText(['Modificado', 'Preparado']);
    await expect(table).toHaveText(['Modificado', 'Preparado']);
    for (const tag of [tree.last(), table.last()]) {
      await expect(tag).toHaveAttribute('title', /Preparado.*desmarcado/);
      expect(await tag.evaluate((el) => getComputedStyle(el).cursor)).toBe('help');
    }
    expect(statuses).toEqual([root]);
    expect(reviews).toBe(0);
    await screenshot(page, 'git-on-entry');
    await button(page, 'Commit no Git em demo-git').click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('checkbox', { name: /README/ })).not.toBeChecked();
    await page.keyboard.press('Escape');
    await expect(tree).toHaveText(['Modificado', 'Preparado']);
    await expect(table).toHaveText(['Modificado', 'Preparado']);
    for (const selector of ['.tree-item', '.structure-open']) {
      const file = page.locator(selector, { hasText: 'README.md' });
      await expect(file).toHaveAccessibleName('README.md, Preparado');
      await expect(file).toHaveAccessibleDescription(/o Git já separou a mudança/);
      await expect(page.locator(selector, { hasText: 'AGENTS.md' })).toHaveAccessibleName(
        'AGENTS.md, Modificado',
      );
    }
    await screenshot(page, 'git-status');
    git('restore', '--staged', 'README.md');
    await button(page, 'Reler projetos').click();
    await expect(tree).toHaveText(['Modificado', 'Modificado']);
    await expect(table).toHaveText(['Modificado', 'Modificado']);
    expect(statuses).toEqual([root, root]);
    expect(reviews).toBe(1);
    await button(page, 'Commit no Git em demo-git').click();
    await expect(dialog.getByRole('checkbox', { name: /README/ })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(tree).toHaveText(['Modificado', 'Modificado']);
    await expect(table).toHaveText(['Modificado', 'Modificado']);
  } finally {
    await close();
  }
});

test('the explorer keeps the last status of each visited project and rechecks only on entry', async ({
  page,
}) => {
  const first = repository('Aurora');
  const second = repository('Atlas');
  const plain = editProject({ 'AGENTS.md': 'Other' }, 'Plain');
  unlinkSync(join(first.root, 'old.md'));
  second.git('restore', '--staged', 'README.md');
  const checked: string[] = [];
  const close = await openOnly(page, [first.root, second.root, plain]);
  page.on('request', (req) => {
    if (req.url().endsWith('/api/git/status')) checked.push(req.postDataJSON().root);
  });
  try {
    await page.goto('/');
    const project = (name: string) => page.locator('.root-overview', { hasText: name });
    const status = page.locator('.tree-file-row .git-file-status');
    const removed = page.locator('.tree-deletion del');
    await enterProject(page, 'Aurora');
    await expect(status).toHaveText(['Preparado']);
    await expect(removed).toHaveText(['old.md']);
    expect(checked).toEqual([first.root]);
    await project('Atlas').click();
    await expect(page.locator('.structure-row .git-file-status')).toHaveText(['Modificado']);
    await expect(page.locator('.structure-deletion')).toHaveCount(0);
    await expect(status).toHaveText(['Preparado', 'Modificado'], { timeout: 2500 });
    await expect(removed).toHaveText(['old.md']);
    await project('Plain').click();
    await expect(page.locator('.git-unavailable')).toBeVisible();
    await expect(status).toHaveText(['Preparado', 'Modificado']);
    await screenshot(page, 'git-across-projects');
    expect(checked).toEqual([first.root, second.root]);
    first.git('restore', '--staged', 'README.md');
    first.git('restore', 'old.md');
    await project('Aurora').click();
    await expect(status).toHaveText(['Modificado', 'Modificado']);
    await expect(removed).toHaveCount(0);
    expect(checked).toEqual([first.root, second.root, first.root]);
    await button(page, 'Reler projetos').click();
    await expect(status).toHaveText(['Modificado']);
    expect(checked).toEqual([first.root, second.root, first.root, first.root]);
    await project('Plain').click();
    await expect(page.locator('.git-unavailable')).toBeVisible();
    await expect(status).toHaveText(['Modificado']);
    await page.route('**/api/git/status', (route) => route.abort('connectionfailed'), { times: 1 });
    await project('Aurora').click();
    await expect(status).toHaveCount(0);
    expect(checked).toEqual([first.root, second.root, first.root, first.root, first.root]);
  } finally {
    await close();
  }
});

test('background status stays with the active project and checks again on return', async ({
  page,
}) => {
  const { root, git } = repository();
  const plain = editProject({ 'AGENTS.md': 'No Git' }, 'plain');
  const close = await openOnly(page, [root, plain]);
  const checked: string[] = [];
  let proceed!: () => void;
  const gate = new Promise<void>((resolve) => {
    proceed = resolve;
  });
  await page.route('**/api/git/status', async (route) => {
    const response = await route.fetch();
    const payload = await response.json();
    expect(Object.keys(payload)).toEqual(['files']);
    checked.push(route.request().postDataJSON().root);
    if (checked.length === 1) await gate;
    await route.fulfill({ response });
  });
  try {
    await page.goto('/');
    await enterProject(page, 'plain');
    await expect(page.locator('.git-unavailable')).toBeVisible();
    expect(checked).toEqual([]);
    const project = (name: string) => page.locator('.root-overview', { hasText: name });
    await project('demo-git').click();
    await expect.poll(() => checked).toEqual([root]);
    await project('plain').click();
    await expect(page.locator('.git-unavailable')).toBeVisible();
    const late = page.waitForResponse('**/api/git/status');
    proceed();
    await (await late).finished();
    const labels = page.locator('.tree-file-row .git-file-status');
    await expect(labels).toHaveCount(0);
    git('restore', '--staged', 'README.md');
    await project('demo-git').click();
    await expect(labels).toHaveText(['Modificado']);
    await showMap(page);
    await pickFile(page, join(root, 'README.md'));
    await expect(page.locator('.inspector h2')).toHaveText('README.md');
    expect(checked).toEqual([root, root]);
    await screenshot(page, 'git-on-return');
  } finally {
    proceed();
    await close();
  }
});

test('the review counts omitted Git changes without disclosing their paths, even when the list is empty', async ({
  page,
}) => {
  const { root, git } = repository();
  const excluded = 'private.txt';
  writeFileSync(join(root, excluded), 'Local change');
  git('add', excluded);
  const close = await openOnly(page, [root]);
  try {
    await page.goto('/');
    await enterProject(page, 'demo-git');
    await button(page, 'Commit no Git em demo-git').click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('1 outra alteração do projeto fica fora deste commit.');
    await expect(dialog.locator('.commit-scope-summary')).toHaveText(
      'Lista com 1 de 2 alterações no projeto',
    );
    await expect(dialog.locator('.commit-scope-summary')).toHaveAttribute(
      'title',
      /1 outra alteração/,
    );
    await expect(dialog.getByRole('checkbox')).toHaveCount(1);
    await expect(dialog).not.toContainText(excluded);
    await screenshot(page, 'omitted-git-changes');
    git('restore', '--source=HEAD', '--staged', '--worktree', 'README.md');
    writeFileSync(join(root, 'more.txt'), 'Another change');
    await button(page, 'Atualizar alterações').click();
    await expect(dialog).toContainText('2 outras alterações do projeto ficam fora deste commit.');
    await expect(dialog.locator('.commit-scope-summary')).toHaveCount(0);
    await expect(dialog.getByRole('checkbox')).toHaveCount(0);
    await expect(dialog).not.toContainText(excluded);
    await expect(dialog).not.toContainText('more.txt');
    await screenshot(page, 'only-omitted-git-changes');
  } finally {
    await close();
  }
});

test('deletion explains what stays staged, and a short Changes panel shows both files with the inspector', async ({
  page,
}) => {
  const { root, git } = repository();
  const other = editProject({ 'AGENTS.md': 'Other' }, 'plain');
  const close = await openOnly(page, [root, other]);
  try {
    await enableEditing(page, root);
    await page.goto('/');
    await enterProject(page, 'demo-git');
    await pickFile(page, join(root, 'README.md'));
    await remove(page);
    await expect(page.locator('.file-deletion')).toContainText('continuarão preparadas');
    await expect(page.locator('.file-deletion')).not.toContainText('último commit');
    await screenshot(page, 'staged-deletion');
    await button(page, 'Cancelar').click();
    expect(git('show', ':README.md')).toBe('Keep staged');
    await pickFile(page, join(root, 'AGENTS.md'));
    const editor = await startEditing(page, 'AGENTS.md');
    await editor.fill('Changed\n');
    await editor.press('Control+s');
    await expect.poll(() => readFileSync(join(root, 'AGENTS.md'), 'utf8')).toBe('Changed\n');
    await pickFile(page, join(root, 'old.md'));
    await remove(page);
    await button(page, 'Excluir arquivo').click();
    await expect(page.locator('.action-notice')).toBeVisible();
    await page.setViewportSize({ width: 749, height: 396 });
    await page.locator('main .structure-open', { hasText: 'README.md' }).first().click();
    await expect(page.locator('.inspector h2')).toHaveText('README.md');
    const count = page.locator('.inspector .observations-open');
    await expect(count).toHaveAccessibleName('1 informativo');
    await expect(count).toHaveText(/1 info/);
    await expect(count).toHaveAttribute('title', /1 informativo|Mostrar observações/);
    await page.locator('[data-tool=changes]').click();
    await expect(page.locator('.inspector')).toBeVisible();
    const dates = button(page, 'Datas');
    await expect(dates).toHaveAttribute('aria-expanded', 'false');
    const rows = page.locator('.changes-section').first().locator('.change-row');
    await expect(rows).toHaveCount(2);
    for (const row of await rows.all()) await expect(row).toBeInViewport({ ratio: 0.99 });
    await screenshot(page, 'changes-short-inspector');
    await dates.click();
    await expect(page.locator('.changes-origin')).toBeVisible();
    await expect(dates).toHaveAttribute('aria-expanded', 'true');
    await dates.click();
    await expect(page.locator('.changes-origin')).toBeHidden();
  } finally {
    await close();
  }
});

test('returning to an editor with changes shown restores the text and a commit retires only its own undo', async ({
  page,
}) => {
  const { root, git } = repository();
  const close = await openOnly(page, [root]);
  try {
    await enableEditing(page, root);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/');
    await enterProject(page, 'demo-git');
    const select = (name: string) =>
      page.locator('.tree-file-row .tree-item', { hasText: name }).first().click();
    await select('AGENTS.md');
    const area = await startEditing(page, 'AGENTS.md');
    const line = 'Review the project guidelines before publishing. '.repeat(3).trim();
    const original = readFileSync(join(root, 'AGENTS.md'), 'utf8');
    await area.fill(original + line + '\nReady\n');
    await button(page, 'Ver mudanças').click();
    const added = page.locator('.editor-marks .marks-added');
    await expect(added.first()).toContainText(line);
    await select('README.md');
    const other = await startEditing(page, 'README.md');
    await other.fill('Keep staged\nLocal edits');
    await other.press('Control+s');
    await expect(button(page, 'Desfazer')).toBeVisible();
    await select('AGENTS.md');
    await expect(added.first()).toBeInViewport({ ratio: 0.9, timeout: 2500 });
    await expect(added.first()).toContainText(line);
    await expect(button(page, 'Voltar a editar')).toHaveAttribute('aria-expanded', 'true');
    await button(page, 'Salvar').click();
    await expect(button(page, 'Desfazer')).toBeVisible();
    await select('README.md');
    await select('AGENTS.md');
    await expect(added.first()).toBeInViewport({ ratio: 0.9 });
    await page.setViewportSize({ width: 640, height: 480 });
    await still(page);
    await expect(page.locator('.inspector')).toBeVisible();
    await page.locator('.dock-tools [data-tool=audit]').click();
    await expect(page.locator('.bottom-panel')).toBeVisible();
    await page.locator('.explorer-toggle').click();
    await select('AGENTS.md');
    await expect(page.locator('.bottom-panel')).toBeHidden();
    await expect(added.first()).toBeInViewport({ ratio: 0.9 });
    await expect(added).toHaveCount(2);
    await expect(button(page, 'Voltar a editar')).toBeVisible();
    await screenshot(page, 'editor-compact');
    const checkWrapping = () =>
      expect
        .poll(() =>
          added.evaluateAll(([first, last]) =>
            Math.abs(first.getBoundingClientRect().bottom - last.getBoundingClientRect().top),
          ),
        )
        .toBeLessThanOrEqual(1);
    await checkWrapping();
    await page.setViewportSize({ width: 1280, height: 800 });
    await expect(page.locator('.inspector')).toBeVisible();
    await checkWrapping();
    await screenshot(page, 'editor-return');
    await button(page, 'Voltar a editar').click();
    await expect(area).toBeFocused();
    await page.keyboard.insertText('Continue');
    await expect(area).toHaveValue(original + line + '\nReady\nContinue');
    await area.press('Control+z');
    await expect(area).toHaveValue(original + line + '\nReady\n');
    await button(page, 'Ver mudanças').click();
    await button(page, 'Commit no Git em demo-git').click();
    await page.getByLabel('Mensagem do commit').fill('Edit instructions');
    await button(page, 'Criar commit').click();
    await expect(page.locator('.commit-receipt')).toContainText('Edit instructions');
    await page.keyboard.press('Escape');
    await expect(button(page, 'Commit no Git em demo-git')).toBeFocused();
    await expect(button(page, 'Desfazer')).toHaveCount(0);
    await expect(page.locator('.inspector .source-code')).toContainText(line);
    await expect(added).toHaveCount(0);
    await button(page, 'Editar').click();
    await expect(button(page, 'Ver mudanças')).toBeDisabled();
    await expect(area).toHaveValue(original + line + '\nReady\n');
    expect(git('show', 'HEAD:AGENTS.md')).toBe(original + line + '\nReady\n');
    await select('README.md');
    await expect(button(page, 'Desfazer')).toBeVisible();
    expect(git('show', ':README.md')).toBe('Keep staged');
  } finally {
    await close();
  }
});

test('the last local commit and its verified scan count survive reload without preserving the draft', async ({
  page,
}) => {
  const { root, git } = repository();
  const path = join(root, 'AGENTS.md');
  const close = await openOnly(page, [root]);
  try {
    await enableEditing(page, root);
    await page.goto('/');
    await enterProject(page, 'demo-git');
    await pickFile(page, path);
    const area = await startEditing(page, 'AGENTS.md');
    await area.fill('Initial\n\nEnd\n');
    await area.press('Control+s');
    await expect(
      page.locator('.explorer .git-file-status').filter({ hasText: 'Modificado' }),
    ).toBeVisible();
    await button(page, 'Commit no Git em demo-git').click();
    await button(page, 'Ver mudanças de AGENTS.md').click();
    await expect(page.locator('.diff-added .diff-blank')).toHaveText('Linha em branco');
    await screenshot(page, 'blank-line-review');
    await button(page, 'Voltar ao commit').click();
    await page.getByLabel('Mensagem do commit').fill('Keep the result');
    await button(page, 'Criar commit').click();
    await expect(page.locator('.commit-receipt')).toContainText('Keep the result');
    const head = git('rev-parse', 'HEAD').trim();
    await page.reload();
    await enterProject(page, 'demo-git');
    const comparison = page.locator('.dock-tools [data-tool=changes]');
    await expect(comparison).toHaveAttribute('data-action-hint', /1 arquivo já no commit/);
    const latest = page.locator('.status-receipt');
    await expect(latest).toContainText(head.slice(0, 8));
    await page.setViewportSize({ width: 749, height: 396 });
    await expect(latest).toBeVisible({ timeout: 1800 });
    await expect(latest).toHaveAccessibleName('Último commit · ' + head.slice(0, 8));
    await screenshot(page, 'split-receipt-shortcut');
    await latest.click();
    await expect(page.locator('.commit-receipt')).toContainText(head);
    await expect(page.locator('.commit-files code')).toHaveText(['AGENTS.md']);
    await page.setViewportSize({ width: 1280, height: 720 });
    await screenshot(page, 'reloaded-commit');
    await page.keyboard.press('Escape');
    await button(page, 'Commit no Git em demo-git').click();
    await expect(page.getByLabel('Mensagem do commit')).toHaveValue('');
    await page.locator('.last-commit').click();
    await expect(page.locator('.commit-receipt')).toContainText('Keep the result');
    await expect(page.locator('.commit-receipt')).toContainText('README.md ficou preparado');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    writeFileSync(path, 'Initial\n\nNew\n');
    await button(page, 'Reler projetos').click();
    await expect(comparison).not.toHaveAttribute('data-action-hint', /no commit/);
    await expect(latest).toContainText(head.slice(0, 8));
    expect(git('show', ':README.md')).toBe('Keep staged');
  } finally {
    await close();
  }
});

test('Home identifies committed files only when one project accounts for every change', async ({
  page,
}) => {
  const { root } = repository();
  const other = editProject({ 'AGENTS.md': 'Other project' }, 'plain');
  const close = await openOnly(page, [root, other]);
  try {
    await enableEditing(page, root);
    await page.goto('/');
    await enterProject(page, 'demo-git');
    const comparison = page.locator('.dock-tools [data-tool=changes]');
    await comparison.click();
    await button(page, 'Salvar leitura de demo-git').click();
    await expect(comparison).not.toHaveAttribute('data-action-hint', /não comparadas/);
    await comparison.click();
    await pickFile(page, join(root, 'AGENTS.md'));
    const area = await startEditing(page, 'AGENTS.md');
    await area.fill('Updated');
    await area.press('Control+s');
    await expect(
      page.locator('.explorer .git-file-status').filter({ hasText: 'Modificado' }),
    ).toBeVisible();
    await button(page, 'Commit no Git em demo-git').click();
    await page.getByLabel('Mensagem do commit').fill('Update instructions');
    await button(page, 'Criar commit').click();
    await expect(page.locator('.commit-receipt')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(comparison).toHaveAttribute('data-action-hint', /1 arquivo já no commit/);
    await button(page, 'Início').click();
    await expect(comparison).toHaveAttribute('data-action-hint', /1 arquivo já no commit/);
    await expect(page.locator('.status-receipt')).toHaveCount(0);
    await expect(page.locator('.tool-scope')).toHaveText('demo-git', { timeout: 1800 });
    await screenshot(page, 'home-commit');
    await page.setViewportSize({ width: 756, height: 806 });
    await expect(page.locator('.tool-scope')).toBeInViewport({ ratio: 1 });
    await screenshot(page, 'home-commit-split');
    writeFileSync(join(other, 'AGENTS.md'), 'Changed outside Git');
    await button(page, 'Reler projetos').click();
    await expect(comparison).toHaveAttribute('data-action-hint', /2 arquivos/);
    await expect(comparison).not.toHaveAttribute('data-action-hint', /no commit/);
    await expect(page.locator('.tool-scope')).toHaveText('Todos os projetos');
    expect(
      await page.locator('.tool-scope').evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    ).toBe(true);
    await screenshot(page, 'home-several-projects');
    writeFileSync(join(other, 'AGENTS.md'), 'Other project');
    await button(page, 'Reler projetos').click();
    await expect(comparison).toHaveAttribute('data-action-hint', /1 arquivo já no commit/);
  } finally {
    await close();
  }
});

test('save, delete, commit just two changes, preserve the index and reject a stale Git review', async ({
  page,
}) => {
  const { root, git } = repository();
  const other = editProject({ 'AGENTS.md': 'Other project' }, 'plain');
  const close = await openOnly(page, [root, other]);
  try {
    await enableEditing(page, root);
    await page.goto('/');
    await enterProject(page, 'demo-git');
    await expect(page.locator('.tool-scope')).toHaveText('demo-git');
    const path = join(root, 'AGENTS.md');
    await pickFile(page, path);
    const area = await startEditing(page, 'AGENTS.md');
    await area.fill('Updated');
    await area.press('Control+s');
    await expect.poll(() => readFileSync(path, 'utf8')).toBe('Updated');
    const savedRow = page.locator('.tree-file-row .tree-item[title="' + path + '"]');
    const saved = savedRow.locator('.git-file-status');
    await expect(saved).toHaveText('Modificado');
    await expect(savedRow).toHaveAccessibleName('AGENTS.md, Modificado');
    await expect(savedRow).toHaveAccessibleDescription('Estado na última revisão do Git');
    await expect(page.locator('.dock-tools [data-tool="changes"]')).toHaveAccessibleName(
      /^Comparar leituras/,
    );
    await screenshot(page, 'saved-in-tree');
    await page
      .locator('.tree-file-row .tree-item', { hasText: 'old.md' })
      .click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Excluir arquivo…' }).click();
    await button(page, 'Excluir arquivo').click();
    await button(page, 'Revisar no Git').click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('main');
    const commit = button(page, 'Criar commit');
    await expect(commit).toBeDisabled();
    await expect(dialog.getByRole('checkbox', { name: /AGENTS.md/ })).toBeChecked();
    await expect(dialog.getByRole('checkbox', { name: /old.md/ })).toBeChecked();
    await expect(dialog.locator('.commit-scope-details')).toHaveCount(0);
    const scope = button(page, 'Quais arquivos aparecem?');
    await expect(scope).toHaveAttribute('aria-expanded', 'false');
    await scope.click();
    await expect(dialog).toContainText(
      'O total inclui também mudanças em outros tipos de arquivo.',
    );
    await expect(dialog).toContainText('Escolha os arquivos deste commit.');
    await screenshot(page, 'review-scope');
    await expect(dialog).toContainText('Marcamos as mudanças feitas aqui');
    await expect(dialog).toContainText(
      '“Preparado” indica que o Git já separou a mudança. Deixe o arquivo desmarcado para outro commit.',
    );
    await scope.click();
    await expect(commit).toBeDisabled();
    await dialog.getByLabel('Mensagem do commit').fill('Review docs');
    const staged = dialog.getByRole('checkbox', { name: /README/ });
    await expect(staged).not.toBeChecked();
    await expect(staged).toHaveAccessibleDescription(/O Git já separou esta versão para um commit/);
    await expect(dialog).toContainText('Modificado · preparado');
    await expect(dialog).toContainText('Fora deste commit');
    await expect(dialog.locator('.commit-selection')).not.toContainText('README.md');
    await staged.check();
    await expect(dialog).toContainText('Entra neste commit');
    await expect(dialog.locator('.commit-selection')).toContainText('README.md');
    await staged.uncheck();
    await expect(dialog.locator('.commit-selection')).not.toContainText('README.md');
    await expect(dialog.locator('.commit-selection')).toContainText('AGENTS.md');
    await button(page, 'Ver mudanças de README.md').click();
    await expect(dialog).toContainText('Alterações preparadas · idênticas ao arquivo no disco');
    await expect(dialog.locator('.diff-added')).toContainText('Keep staged');
    await button(page, 'Voltar ao commit').click();
    await button(page, 'Ver mudanças de AGENTS.md').click();
    await expect(dialog.locator('.diff-added')).toContainText('Updated');
    await expect(dialog.locator('.diff-removed')).toHaveCount(1);
    await expect(dialog.locator('.diff-range')).toHaveAttribute(
      'title',
      'Último commit · linha 1 → No disco · linha 1',
    );
    await expect(dialog.locator('.diff-range span')).toHaveText([
      'Alteração · linha 1',
      '+1',
      '−1',
    ]);
    await expect(dialog.locator('.diff-range')).toHaveAccessibleName('Alteração · linha 1');
    for (const line of await dialog.locator('.diff-line').all()) {
      await expect(line).toHaveAccessibleName('linha 1');
      await expect(line.locator('.diff-number')).toHaveAttribute('aria-hidden', 'true');
    }
    await expect(dialog.locator('.diff-removed').first()).toContainText('Initial');
    await expect(dialog).toContainText('Quebra de linha no fim removida');
    await screenshot(page, 'diff');
    await button(page, 'Voltar ao commit').click();
    await expect(dialog.getByLabel('Mensagem do commit')).toHaveValue('Review docs');
    await screenshot(page, 'commit');
    await commit.click();
    const receipt = dialog.locator('.commit-receipt');
    await expect(receipt).toContainText('criado em main');
    await expect(receipt).toContainText('README.md ficou preparado para outro commit');
    await expect(saved).toHaveCount(0);
    await expect(dialog.locator('..')).toHaveCSS('animation-name', 'none');
    await expect(receipt).toContainText('2 arquivos incluídos no commit');
    await expect(button(page, 'Comparar leituras')).toBeVisible();
    const comparison = page.locator('.dock-tools [data-tool="changes"]');
    await expect(comparison).toHaveAttribute(
      'data-action-hint',
      /Comparar leituras.*2 arquivos.*comparação parcial/,
    );
    await screenshot(page, 'commit-receipt');
    await expect(receipt).toContainText(git('rev-parse', 'HEAD').trim());
    await expect(receipt).toContainText('Review docs');
    await expect(receipt.locator('.commit-files code')).toHaveText(['AGENTS.md', 'old.md']);
    await expect(page.locator('.tree-file-row .git-file-status')).toHaveText(['Preparado']);
    expect(git('show', '--format=', '--name-only', 'HEAD').trim().split('\n')).toEqual([
      'AGENTS.md',
      'old.md',
    ]);
    expect(git('diff', '--cached', '--name-only').trim()).toBe('README.md');
    expect(git('show', 'HEAD:AGENTS.md')).toBe('Updated');
    await button(page, 'Comparar leituras').click();
    const shortHash = git('rev-parse', 'HEAD').trim().slice(0, 8);
    const recordedSummary = page.locator('.changes-git');
    await expect(recordedSummary).toContainText('2 de 2 arquivos no commit ' + shortHash);
    const reviewPending = button(page, 'Ver pendências no Git');
    await reviewPending.click();
    await expect(dialog.getByText('README.md', { exact: true })).toBeVisible();
    await expect(dialog.getByRole('checkbox')).toHaveCount(1);
    await expect(dialog.getByRole('checkbox')).not.toBeChecked();
    await page.keyboard.press('Escape');
    await expect(reviewPending).toBeFocused();
    await expect(page.locator('.change-commit')).toHaveText([
      `Salvo no commit ${shortHash}`,
      `Excluído no commit ${shortHash}`,
    ]);
    await expect(page.locator('.changes-adopt')).toBeEnabled();
    await expect(page.locator('.changes-times')).toContainText(' · automática');
    await screenshot(page, 'review-scan');
    await page.locator('.dock-tools [data-tool="changes"]').click();
    await expect(page.locator('.action-notice')).toHaveCount(0);
    const shortcut = page.locator('.status-receipt');
    await expect(shortcut).toBeVisible();
    await expect(shortcut).toContainText(git('rev-parse', 'HEAD').trim().slice(0, 8));
    await shortcut.click();
    await expect(receipt).toContainText('Review docs');
    await page.keyboard.press('Escape');
    await expect(shortcut).toBeFocused();
    await expect(comparison).toHaveAttribute('data-action-hint', /2 arquivos/);
    writeFileSync(path, 'Since commit');
    await button(page, 'Commit no Git em demo-git').click();
    await expect(page.getByRole('button', { name: /^Último commit · / })).toHaveCount(1);
    await dialog.locator('.last-commit').click();
    await expect(dialog).toContainText(git('rev-parse', 'HEAD').trim());
    await page.keyboard.press('Escape');
    await expect(dialog.getByLabel('Mensagem do commit')).toBeVisible();
    await dialog.getByText('AGENTS.md', { exact: true }).click();
    await dialog.getByLabel('Mensagem do commit').fill('Stale');
    writeFileSync(path, 'Change after review');
    await commit.click();
    await expect(dialog.getByRole('alert')).toBeVisible();
    await expect(page.locator('.git-file-status')).toHaveCount(0);
    expect(git('log', '-1', '--format=%s').trim()).toBe('Review docs');
    await button(page, 'Atualizar alterações').click();
    await expect(dialog.getByLabel('Mensagem do commit')).toHaveValue('Stale');
    await expect(commit).toBeDisabled();
    await page.keyboard.press('Escape');
    const savedHead = git('rev-parse', 'HEAD').trim();
    await page.locator('.root-overview', { hasText: 'plain' }).click();
    await expect(page.locator('.dock-tools .git-unavailable')).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    await expect(page.locator('.bar-notices')).toHaveCount(0);
    await expect(page.locator('.explorer-scope')).toContainText('Todos os projetos');
    await expect(page.locator('.dock-tools [data-tool=changes] .tool-count')).toHaveCount(0);
    await screenshot(page, 'other-project');
    await expect(page.locator('.status-bar')).not.toContainText('demo-git');
    await expect(shortcut).toHaveCount(0);
    await page.locator('.root-overview', { hasText: 'demo-git' }).click();
    await page.setViewportSize({ width: 640, height: 480 });
    await button(page, 'Commit no Git em demo-git').click();
    const previousCommit = dialog.locator('.last-commit');
    await expect(previousCommit).toHaveAttribute(
      'title',
      'Último commit criado nesta sessão do Adhara · Review docs',
    );
    await expect(previousCommit).toHaveText('Último commit · ' + savedHead.slice(0, 8));
    await expect(previousCommit).toHaveAccessibleDescription('Review docs');
    for (const [width, height] of [
      [1280, 720],
      [749, 396],
      [640, 480],
    ]) {
      await page.setViewportSize({ width, height });
      await expect(previousCommit).toBeInViewport({ ratio: 1 });
      expect(await previousCommit.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
      expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    }
    const branch = dialog.locator('.commit-heading strong');
    await expect(branch).toHaveText('main');
    expect(
      await branch.evaluate(
        (node) => node.clientHeight <= parseFloat(getComputedStyle(node).lineHeight) + 1,
      ),
    ).toBe(true);
    const heading = dialog.locator('.commit-heading');
    expect(
      await heading.evaluate((element) => {
        const centers = Array.from(element.children, (child) => {
          const box = child.getBoundingClientRect();
          return box.top + box.height / 2;
        });
        return Math.max(...centers) - Math.min(...centers);
      }),
    ).toBeLessThanOrEqual(1);
    await screenshot(page, 'commit-return');
    await previousCommit.click();
    await expect(dialog).toContainText('README.md ficou preparado para outro commit');
    await expect(dialog.locator('.commit-files code')).toHaveText(['AGENTS.md', 'old.md']);
    await button(page, 'Voltar ao commit').click();
    await expect(dialog.getByLabel('Mensagem do commit')).toHaveValue('');
    expect(git('rev-parse', 'HEAD').trim()).toBe(savedHead);
    await previousCommit.click();
    await dialog.getByRole('button', { name: 'Fechar diálogo' }).click();
    await expect(dialog).toHaveCount(0);
    await button(page, 'Commit no Git em demo-git').click();
    await button(page, 'Ver mudanças de README.md').click();
    await expect(dialog.locator('.commit-diff')).toBeVisible();
    await dialog.getByRole('button', { name: 'Fechar diálogo' }).click();
    await expect(dialog).toHaveCount(0);
    await page.setViewportSize({ width: 425, height: 540 });
    await page.locator('.dock-tools [data-tool=changes]').click();
    const lastRow = page.locator('.changes-section').first().locator('.change-row').nth(1);
    await expect(lastRow).toBeVisible();
    await expect(page.getByLabel('Projetos nesta comparação')).toHaveValue('current');
    await expect(page.locator('.changes-scope option:checked')).toHaveText('Só demo-git');
    await screenshot(page, 'compact-comparison');
    await expect
      .poll(async () => {
        const row = (await lastRow.boundingBox())!;
        const bounds = (await page.locator('.bottom-panel').boundingBox())!;
        return row.y + row.height <= bounds.y + bounds.height;
      })
      .toBe(true);
    // Later disk changes must not inherit the previous confirmation, even at the same byte size.
    await page.setViewportSize({ width: 1280, height: 720 });
    writeFileSync(path, 'Changed');
    await button(page, 'Reler projetos').click();
    await expect(page.locator('.change-commit')).toHaveText([`Excluído no commit ${shortHash}`]);
    await expect(recordedSummary).toContainText('1 de 2 arquivos no commit ' + shortHash);
    await expect(comparison).not.toHaveAttribute('data-action-hint', /no commit/);
    writeFileSync(join(root, 'old.md'), 'Recreated');
    await button(page, 'Reler projetos').click();
    await expect(page.locator('.change-commit')).toHaveCount(0);
    await expect(recordedSummary).not.toContainText(shortHash);
    await expect(reviewPending).toHaveCount(0);
  } finally {
    await close();
  }
});

test('the explorer distinguishes drafts from saves and clears the label on undo or external edits', async ({
  page,
}) => {
  const { root } = repository();
  const path = join(root, 'AGENTS.md');
  const close = await openOnly(page, [root]);
  try {
    await enableEditing(page, root);
    await page.goto('/');
    await enterProject(page, 'demo-git');
    await pickFile(page, path);
    const text = await startEditing(page, 'AGENTS.md');
    const row = page.locator('.tree-item', { hasText: 'AGENTS.md' });
    const saved = row.locator('.git-file-status');
    const draft = row.locator('.draft-dot');
    await text.fill('First edit');
    await expect(draft).toBeVisible();
    await expect(saved).toHaveCount(0);
    await text.press('Control+s');
    await expect(saved).toHaveText('Modificado');
    await expect(draft).toHaveCount(0);
    await button(page, 'Desfazer').click();
    await expect(saved).toHaveCount(0);
    await expect.poll(() => readFileSync(path, 'utf8')).toBe('Initial\n');
    await text.fill('New change');
    await text.press('Control+s');
    await expect(saved).toBeVisible();
    await text.fill('New draft');
    await expect(saved).toHaveCount(0);
    await expect(draft).toBeVisible();
    await text.fill('New change');
    await expect(saved).toBeVisible();
    writeFileSync(path, 'Initial\n');
    const reviewed = page.waitForResponse('**/api/git/status');
    await button(page, 'Reler projetos').click();
    await reviewed;
    await expect(saved).toHaveCount(0);
    await expect(draft).toHaveCount(0);
  } finally {
    await close();
  }
});

test('only uninterrupted saves in this window are preselected and refreshing clears the selection', async ({
  page,
}) => {
  const { root } = repository();
  const path = join(root, 'AGENTS.md');
  const close = await openOnly(page, [root]);
  try {
    await enableEditing(page, root);
    await page.goto('/');
    await enterProject(page, 'demo-git');
    await pickFile(page, path);
    const area = await startEditing(page, 'AGENTS.md');
    for (const value of ['First save', 'Second save']) {
      await area.fill(value);
      await area.press('Control+s');
      await expect.poll(() => readFileSync(path, 'utf8')).toBe(value);
      await expect(page.locator('.editor-status').first()).toContainText('Salvo');
    }
    const open = button(page, 'Commit no Git em demo-git');
    const dialog = page.getByRole('dialog');
    const file = dialog.getByRole('checkbox', { name: /AGENTS.md/ });
    await open.click();
    await expect(file).toBeChecked();
    await expect(dialog.getByRole('checkbox', { checked: true })).toHaveCount(1);
    await button(page, 'Atualizar alterações').click();
    await expect(file).toBeEnabled();
    await expect(file).not.toBeChecked();
    await button(page, 'Cancelar').click();
    writeFileSync(path, 'Changed in another program');
    await open.click();
    await expect(file).toBeVisible();
    await expect(file).not.toBeChecked();
    await button(page, 'Cancelar').click();
    writeFileSync(path, 'Second save');
    await page.reload();
    await enterProject(page, 'demo-git');
    await open.click();
    await expect(file).toBeVisible();
    await expect(file).not.toBeChecked();
  } finally {
    await close();
  }
});

test('reviewing Git changes needs an open project and only a commit needs a write grant', async ({
  page,
}) => {
  const { root, git } = repository();
  const close = await openOnly(page, [root]);
  try {
    const headers = await sessionHeaders(page);
    const head = git('rev-parse', 'HEAD');
    const index = readFileSync(join(root, '.git/index'));
    const list = await page.request.post('/api/git/changes', { headers, data: { root } });
    expect(list.status()).toBe(200);
    const { revision } = await list.json();
    const path = join(root, 'README.md');
    const preview = await page.request.post('/api/git/preview', {
      headers,
      data: { root, revision, path },
    });
    expect(preview.status()).toBe(200);
    expect(await preview.json()).toMatchObject({ before: 'Read', staged: 'Keep staged' });
    const commit = await page.request.post('/api/git/commit', {
      headers,
      data: { root, revision, paths: [path], message: 'No grant' },
    });
    expect(commit.status()).toBe(403);
    for (const route of ['changes', 'preview', 'commit']) {
      const response = await page.request.post('/api/git/' + route, {
        headers,
        data: { root: join(root, 'outside'), revision, path },
      });
      expect(response.ok()).toBeFalsy();
    }
    expect(git('rev-parse', 'HEAD')).toBe(head);
    expect(readFileSync(join(root, '.git/index')).equals(index)).toBeTruthy();
  } finally {
    await close();
  }
});

test('compact light map keeps the linked folder and related project cards in view while reading a long list', async ({
  page,
}) => {
  await page.setViewportSize({ width: 749, height: 396 });
  await page.addInitScript(() => localStorage.setItem('aae-theme', 'light'));
  const root = editProject(
    { 'AGENTS.md': '[read](docs/one.md)', 'docs/one.md': 'Document' },
    'paper',
  );
  const memory = join(
    process.env.AAE_UI_RUN_DIR!,
    'home',
    '.claude',
    'projects',
    root.replace(/[^A-Za-z0-9]/g, '-'),
    'memory',
  );
  writeTree(
    memory,
    Object.fromEntries(
      Array.from({ length: 12 }, (_, i) => [
        'page-' + String(i).padStart(2, '0') + '.md',
        'Leaf ' + i,
      ]),
    ),
  );
  const close = await openOnly(page, [root]);
  try {
    await page.goto('/');
    await enterProject(page);
    await showMap(page);
    const card = page.locator('.memory-box');
    const last = card.getByRole('button', { name: 'page-11.md' });
    await last.scrollIntoViewIfNeeded();
    await last.press('Enter');
    await expect(page.locator('.inspector')).toContainText('Leaf 11');
    await expect(last).toHaveAttribute('aria-current', 'true');
    await expect(card).toBeInViewport({ ratio: 0.98 });
    const canvas = page.locator('.folder-map .react-flow');
    await expect
      .poll(() =>
        canvas.evaluate((el) => {
          const rect = el.getBoundingClientRect();
          const cards = Array.from(el.querySelectorAll('.item-tile, .memory-box'));
          return cards.filter((card) => {
            const { left, right } = card.getBoundingClientRect();
            return left >= rect.left - 1 && right <= rect.right + 1;
          }).length;
        }),
      )
      .toBe(3);
    await screenshot(page, 'memory-compact');
  } finally {
    await close();
  }
});

test('a newly staged document deleted in Adhara can be reviewed but stays out of the selection', async ({
  page,
}) => {
  const { root, git } = repository();
  const path = join(root, 'draft.md');
  writeFileSync(path, 'Initial version');
  git('add', 'draft.md');
  const close = await openOnly(page, [root]);
  try {
    await enableEditing(page, root);
    await page.goto('/');
    await enterProject(page, 'demo-git');
    await pickFile(page, path);
    await remove(page);
    await expect(page.locator('.file-deletion')).toContainText('continuarão preparadas');
    await button(page, 'Excluir arquivo').click();
    await button(page, 'Revisar no Git').click();
    const dialog = page.getByRole('dialog');
    const file = dialog.getByRole('checkbox', { name: /draft.md/ });
    await expect(file).toBeDisabled();
    await expect(file).not.toBeChecked();
    await button(page, 'Ver mudanças de draft.md').click();
    await expect(dialog.getByRole('group', { name: 'Alterações preparadas' })).toContainText(
      'Initial version',
    );
    await expect(dialog.getByRole('group', { name: 'Alterações não preparadas' })).toContainText(
      'Initial version',
    );
    await screenshot(page, 'staged-addition-on-disk-deleted');
    expect(git('show', ':draft.md')).toBe('Initial version');
    expect(git('status', '--porcelain', '--', 'draft.md').trim()).toBe('AD draft.md');
  } finally {
    await close();
  }
});

test('small Git review explains partial staging and keeps actions accessible without including it', async ({
  page,
}) => {
  const { root, git } = repository();
  writeFileSync(join(root, 'README.md'), 'Two versions');
  writeFileSync(join(root, 'old.md'), 'Ready');
  writeFileSync(join(root, 'AGENTS.md'), 'New instruction');
  await page.setViewportSize({ width: 749, height: 396 });
  const close = await openOnly(page, [root]);
  try {
    await page.goto('/');
    await enterProject(page);
    const head = git('rev-parse', 'HEAD');
    await button(page, 'Commit no Git em demo-git').click();
    const help = button(page, 'Quais arquivos aparecem?');
    await help.click();
    await expect(page.getByRole('dialog')).toContainText(
      'revisar as alterações sem permitir a edição',
    );
    await help.press('Escape');
    await expect(help).toHaveAttribute('aria-expanded', 'false');
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('checkbox', { name: /README/ })).toBeDisabled();
    await expect(dialog).toContainText('Parcialmente preparado');
    await button(page, 'Ver mudanças de README.md').click();
    const staged = dialog.getByRole('group', { name: 'Alterações preparadas' });
    const later = dialog.getByRole('group', { name: 'Alterações não preparadas' });
    await expect(staged.locator('.diff-added')).toContainText('Keep staged');
    await expect(staged).not.toContainText('Two versions');
    await expect(later.locator('.diff-added')).toContainText('Two versions');
    await expect(later.locator('.diff-removed')).toContainText('Keep staged');
    await screenshot(page, 'git-partial');
    await button(page, 'Voltar ao commit').click();
    await dialog.getByRole('checkbox', { name: /old.md/ }).check();
    await dialog.getByLabel('Mensagem do commit').fill('Single file');
    const request = button(page, 'Permitir edição para o commit…');
    await expect(request).toBeInViewport({ ratio: 1 });
    await screenshot(page, 'git-read-only');
    await request.click();
    await button(page, 'Cancelar').click();
    await expect(dialog.getByLabel('Mensagem do commit')).toHaveValue('Single file');
    await expect(dialog.getByRole('checkbox', { name: /old.md/ })).toBeChecked();
    await request.click();
    await button(page, 'Permitir edição').click();
    await expect(dialog.getByRole('checkbox', { name: /old.md/ })).toBeChecked();
    expect(git('rev-parse', 'HEAD')).toBe(head);
    await expect(button(page, 'Criar commit')).toBeInViewport({ ratio: 1 });
    await screenshot(page, 'git-compact');
    await button(page, 'Criar commit').click();
    await expect(page.locator('.commit-receipt')).toContainText('criado em main');
    expect(git('show', '--format=', '--name-only', 'HEAD').trim()).toBe('old.md');
    expect(git('show', ':README.md')).toBe('Keep staged');
    expect(readFileSync(join(root, 'README.md'), 'utf8')).toBe('Two versions');
    await page.keyboard.press('Escape');
    const readme = page.locator('.structure-open', { hasText: 'README.md' });
    await expect(readme).toHaveAccessibleName('README.md, Parcialmente preparado');
    await expect(readme).toHaveAccessibleDescription('Estado na última revisão do Git');
    await expect(page.locator('.structure-row .git-file-status')).toHaveText([
      'Modificado',
      'Parcialmente preparado',
    ]);
    await screenshot(page, 'partial-after-commit');
  } finally {
    await close();
  }
});

test('a deletion marker represents a pending Git change, never a file or an untracked removal', async ({
  page,
}) => {
  const { root, git } = repository();
  const scratch = join(root, 'scratch.md');
  writeFileSync(scratch, 'Temporary');
  writeFileSync(
    join(root, 'AGENTS.md'),
    '# Intro\n[One](old.md) and [two](old.md)\n\n[Again](old.md)\n',
  );
  const close = await openOnly(page, [root]);
  try {
    await enableEditing(page, root);
    await page.goto('/');
    await enterProject(page);
    const marker = page.locator('.tree-deletion');
    const removed = page.locator('.structure-deletion');
    await pickFile(page, join(root, 'old.md'));
    await remove(page);
    await expect(page.locator('.impact-source span')).toHaveText('linha 2, linha 4');
    await screenshot(page, 'delete-many-links');
    await button(page, 'Cancelar').click();
    await expect(marker).toHaveCount(0);
    await remove(page);
    await button(page, 'Excluir arquivo').click();
    await expect(marker.locator('del')).toHaveText('old.md');
    await expect(marker.getByRole('button')).toHaveCount(0);
    await expect(removed.locator('del')).toHaveText('old.md');
    await expect(removed.locator('small')).toHaveText('Excluído');
    await expect(removed.getByRole('button')).toHaveCount(0);
    await screenshot(page, 'removed-in-both');
    await pickFile(page, scratch);
    await remove(page);
    const checked = page.waitForResponse('**/api/git/status');
    await button(page, 'Excluir arquivo').click();
    await checked;
    await expect(marker.locator('del')).toHaveText(['old.md']);
    await expect(removed.locator('del')).toHaveText(['old.md']);
    await expect(page.locator('.explorer')).not.toContainText('scratch.md');
    await button(page, 'Revisar no Git').click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('checkbox', { name: /old.md/ }).uncheck();
    await dialog.getByRole('checkbox', { name: /AGENTS.md/ }).check();
    await dialog.getByLabel('Mensagem do commit').fill('Only the index document');
    await button(page, 'Criar commit').click();
    await expect(dialog.locator('.commit-receipt')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(marker.locator('del')).toHaveText('old.md');
    await expect(removed.locator('del')).toHaveText('old.md');
    git('restore', 'old.md');
    await button(page, 'Reler projetos').click();
    await expect(removed).toHaveCount(0);
    await expect(page.locator('.tree-item', { hasText: 'old.md' })).toBeVisible();
    await expect(marker).toHaveCount(0);
  } finally {
    await close();
  }
});

test('Structure and the explorer put a removed folder’s pending files under the project', async ({
  page,
}) => {
  const { root, git } = repository();
  const dir = join(root, 'old');
  writeTree(dir, { 'obsolete.md': 'Archived\n' });
  git('add', 'old/obsolete.md');
  git('commit', '-qm', 'Old document', '--only', '--', 'old/obsolete.md');
  unlinkSync(join(dir, 'obsolete.md'));
  rmdirSync(dir);
  const close = await openOnly(page, [root]);
  try {
    await page.goto('/');
    await enterProject(page, 'demo-git');
    await button(page, 'Commit no Git em demo-git').click();
    await expect(page.getByRole('checkbox', { name: /obsolete\.md/ })).toBeVisible();
    await page.keyboard.press('Escape');
    for (const list of ['.tree-deletion', '.structure-deletion']) {
      await expect(page.locator(list).locator('del')).toHaveText('old/obsolete.md');
      await expect(page.locator(list).getByRole('button')).toHaveCount(0);
    }
    await expect(page.locator('.structure-open', { hasText: 'obsolete.md' })).toHaveCount(0);
    await screenshot(page, 'removed-folder');
    git('restore', 'old/obsolete.md');
    await button(page, 'Reler projetos').click();
    await expect(page.locator('.tree-deletion, .structure-deletion')).toHaveCount(0);
    await expect(page.locator('.structure-open', { hasText: /^old$/ })).toBeVisible();
  } finally {
    await close();
  }
});

test('a one-time deletion allows Git review but still requires permission to commit', async ({
  page,
}) => {
  const { root, git } = repository();
  const close = await openOnly(page, [root]);
  try {
    const before = git('rev-parse', 'HEAD');
    await page.goto('/');
    await enterProject(page);
    await pickFile(page, join(root, 'old.md'));
    await remove(page);
    await button(page, 'Permitir uma vez').click();
    await button(page, 'Excluir arquivo').click();
    await expect(page.locator('.bar-notices')).toContainText('old.md excluído');
    await expect(page.locator('.tree-deletion del')).toHaveText('old.md');
    await expect(page.locator('.tree-item', { hasText: 'old.md' })).toHaveCount(0);
    await expect(page.locator('.status-editing')).toBeHidden();
    await button(page, 'Commit no Git em demo-git').click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('checkbox', { name: /old.md/ })).toBeChecked();
    await expect(dialog.getByRole('checkbox', { name: /README.md/ })).not.toBeChecked();
    await expect(page.locator('.tree-deletion del')).toHaveText('old.md');
    await dialog.getByLabel('Mensagem do commit').fill('Drop old file');
    await screenshot(page, 'delete-once-before-commit');
    await button(page, 'Permitir edição para o commit…').click();
    await expect(dialog).toHaveAccessibleName('Permitir edição em demo-git?');
    await button(page, 'Cancelar').click();
    await expect(dialog.getByLabel('Mensagem do commit')).toHaveValue('Drop old file');
    expect(git('rev-parse', 'HEAD')).toBe(before);
    expect(git('diff', '--cached', '--name-only').trim()).toBe('README.md');
    await button(page, 'Permitir edição para o commit…').click();
    await button(page, 'Permitir edição').click();
    expect(git('rev-parse', 'HEAD')).toBe(before);
    await button(page, 'Criar commit').click();
    await expect(page.locator('.commit-receipt')).toContainText('criado em main');
    await expect(page.locator('.tree-deletion')).toHaveCount(0);
    await expect(page.locator('.structure-deletion')).toHaveCount(0);
    expect(git('show', '--format=', '--name-status', 'HEAD').trim()).toBe('D\told.md');
    expect(git('show', ':README.md')).toBe('Keep staged');
  } finally {
    await close();
  }
});

test('a rescan in another window invalidates one-time permission without deleting the file', async ({
  page,
  context,
}) => {
  const root = editProject({ 'AGENTS.md': 'Original' });
  const path = join(root, 'AGENTS.md');
  const close = await openOnly(page, [root]);
  const other = await context.newPage();
  try {
    for (const tab of [page, other]) {
      await tab.goto('/');
      await enterProject(tab);
    }
    await pickFile(page, path);
    await remove(page);
    await button(page, 'Permitir uma vez').click();
    await expect(button(page, 'Excluir arquivo')).toBeEnabled();
    const refreshed = other.waitForResponse((response) => response.url().endsWith('/api/refresh'));
    await button(other, 'Reler projetos').click();
    expect((await refreshed).ok()).toBeTruthy();
    await button(page, 'Excluir arquivo').click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('alert')).toContainText('A autorização expirou');
    await expect(button(page, 'Excluir arquivo')).toHaveCount(0);
    await screenshot(page, 'delete-permit-expired');
    await dialog.getByText('Reler', { exact: true }).click();
    await expect(dialog).toBeHidden();
    expect(readFileSync(path, 'utf8')).toBe('Original');
    await expect(page.locator('.status-editing')).toBeHidden();
  } finally {
    await other.close();
    await close();
  }
});

test('a lost delete response triggers a rescan without a second deletion or silent loss of the draft', async ({
  page,
}) => {
  const root = editProject({ 'AGENTS.md': 'Instructions', 'note.md': 'Contents' });
  const path = join(root, 'note.md');
  const close = await openOnly(page, [root]);
  try {
    await enableEditing(page, root);
    await page.goto('/');
    await enterProject(page);
    await pickFile(page, path);
    const editor = await startEditing(page, 'note.md');
    await editor.fill('Unsaved copy');
    let requests = 0;
    await page.route('**/api/edit/delete', async (route) => {
      requests++;
      const result = await route.fetch();
      expect(result.ok()).toBeTruthy();
      await route.abort('failed');
    });
    await remove(page);
    await button(page, 'Excluir arquivo').click();
    await expect(page.getByText(/Exclusão não confirmada/)).toBeVisible();
    await expect(page.locator('.explorer .tree-item', { hasText: 'note.md' })).toHaveCount(0);
    await expect(page.locator('.status-bar')).toContainText('1 não salvo');
    expect(existsSync(path)).toBe(false);
    expect(requests).toBe(1);
  } finally {
    await close();
  }
});

test('deletion in one window leaves the other window’s draft available for copying without recreating the file', async ({
  page,
  context,
}) => {
  const root = editProject(
    { 'AGENTS.md': '[Guide](guide.md)', 'guide.md': 'First edition' },
    'study',
  );
  const path = join(root, 'guide.md');
  const close = await openOnly(page, [root]);
  const other = await context.newPage();
  try {
    await enableEditing(page, root);
    for (const tab of [page, other]) {
      await tab.goto('/');
      await enterProject(tab);
      await pickFile(tab, path);
    }
    const editor = await startEditing(other, 'guide.md');
    await editor.fill('Revision in progress');
    await remove(page);
    await button(page, 'Excluir arquivo').click();
    await expect(page.locator('.bar-notices')).toContainText('guide.md excluído');
    await editor.press('Control+s');
    await expect(other.locator('.editor-status')).toContainText('Fora da leitura atual');
    await expect(editor).toHaveValue('Revision in progress');
    await button(other, 'Reler projetos').click();
    await expect(other.locator('.explorer .tree-item', { hasText: 'guide.md' })).toHaveCount(0);
    await other
      .locator('.status-bar')
      .getByRole('button', { name: /1 não salvo/ })
      .click();
    await other.getByRole('menuitem', { name: '1 documento não salvo' }).click();
    const list = other.getByRole('dialog', { name: 'Documentos não salvos' });
    await list.getByRole('button', { name: 'Mostrar texto' }).click();
    await expect(list.getByRole('textbox', { name: 'Texto de guide.md' })).toHaveValue(
      'Revision in progress',
    );
    await expect(list.getByRole('button', { name: 'Salvar' })).toHaveCount(0);
    expect(existsSync(path)).toBe(false);
  } finally {
    await other.close();
    await close();
  }
});

test('reviewing Git changes from an open draft distinguishes unsaved text from disk and keeps the draft on cancel', async ({
  page,
}) => {
  const { root, git } = repository();
  const path = join(root, 'AGENTS.md');
  writeFileSync(path, 'Saved revision');
  const close = await openOnly(page, [root]);
  try {
    await enableEditing(page, root);
    await page.goto('/');
    await enterProject(page);
    await pickFile(page, path);
    const editor = await startEditing(page, 'AGENTS.md');
    await editor.fill('One\nTwo\nThree\n');
    await expect(page.locator('.inspector .file-lines')).toHaveText('3 linhas');
    await editor.fill('One\nTwo\nThree\n\n');
    await expect(page.locator('.inspector .file-lines')).toHaveText('4 linhas');
    await editor.fill('Not yet saved');
    await expect(page.locator('.inspector .file-lines')).toHaveText('1 linha');
    await button(page, 'Commit no Git em demo-git').click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('checkbox', { name: /AGENTS.md/ })).toBeDisabled();
    await button(page, 'Ver mudanças de AGENTS.md').click();
    await expect(dialog.locator('.diff-added')).toContainText('Saved revision');
    await expect(dialog).not.toContainText('Not yet saved');
    await page.keyboard.press('Escape');
    await expect(dialog.getByLabel('Mensagem do commit')).toBeVisible();
    await dialog.getByLabel('Mensagem do commit').press('Control+s');
    await button(page, 'Cancelar').click();
    await expect(editor).toHaveValue('Not yet saved');
    expect(readFileSync(path, 'utf8')).toBe('Saved revision');
    expect(git('rev-list', '--count', 'HEAD').trim()).toBe('1');
    expect(git('diff', '--cached', '--name-only').trim()).toBe('README.md');
  } finally {
    await close();
  }
});

test('Git identifies unsaved documents even when the disk is clean and resumes the chosen draft', async ({
  page,
}) => {
  const { root, git } = repository();
  const close = await openOnly(page, [root]);
  try {
    await enableEditing(page, root);
    await page.goto('/');
    await enterProject(page, 'demo-git');
    for (const file of ['old.md', 'AGENTS.md']) {
      await pickFile(page, join(root, file));
      const area = await startEditing(page, file);
      await area.fill('Draft of ' + file);
    }
    const review = button(page, 'Commit no Git em demo-git');
    await review.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('checkbox')).toHaveCount(1);
    await expect(button(page, 'Abrir rascunho de AGENTS.md')).toBeVisible();
    await dialog.getByLabel('Mensagem do commit').fill('Review after saving');
    await screenshot(page, 'git-unsaved-documents');
    await button(page, 'Abrir rascunho de old.md').click();
    await expect(page.locator('.editor-text')).toHaveValue('Draft of old.md');
    await review.click();
    await expect(dialog.getByLabel('Mensagem do commit')).toHaveValue('Review after saving');
    await expect(button(page, 'Criar commit')).toBeDisabled();
    await button(page, 'Cancelar').click();
    expect(git('status', '--short').trim()).toBe('M  README.md');
    expect(git('rev-list', '--count', 'HEAD').trim()).toBe('1');
  } finally {
    await close();
  }
});

test('returning from a Git preview preserves the focused document and position in a long review', async ({
  page,
}) => {
  const { root } = repository();
  for (let i = 0; i < 20; i++)
    writeFileSync(join(root, 'file-' + String(i).padStart(2, '0') + '.md'), 'Review ' + String(i));
  const close = await openOnly(page, [root]);
  try {
    await page.setViewportSize({ width: 749, height: 396 });
    await enableEditing(page, root);
    await page.goto('/');
    await enterProject(page);
    await button(page, 'Commit no Git em demo-git').click();
    const list = page.locator('.commit-files');
    const compare = button(page, 'Ver mudanças de file-16.md');
    await compare.focus();
    const position = await list.evaluate((el) => el.scrollTop);
    expect(position).toBeGreaterThan(0);
    await compare.press('Enter');
    await expect(page.getByRole('dialog').locator('.diff-added')).toContainText('Review 16');
    await page.keyboard.press('Escape');
    await expect(compare).toBeFocused({ timeout: 1200 });
    expect(await list.evaluate((el) => el.scrollTop)).toBe(position);
    await page.keyboard.press('Shift+Tab');
    const checkbox = page.getByRole('checkbox', { name: /file-16/ });
    await expect(checkbox).toBeFocused();
    await page.keyboard.press('Space');
    await expect(checkbox).toBeChecked();
    await screenshot(page, 'review-keyboard');
  } finally {
    await close();
  }
});

test('the compact delete confirmation keeps the warning and choice visible for long duplicate link names', async ({
  page,
}) => {
  const name = 'revisão-de-instruções-'.repeat(6) + 'final.md';
  const origin = 'responsible-for-the-review-'.repeat(4) + 'index.md';
  const root = editProject({
    'AGENTS.md': '# Main',
    [name]: 'Important',
    ['a/' + origin]: '[verify](../' + name + ')',
    ['b/' + origin]: '[check](../' + name + ')',
  });
  const close = await openOnly(page, [root]);
  await page.setViewportSize({ width: 749, height: 396 });
  try {
    await enableEditing(page, root);
    await page.goto('/');
    await enterProject(page);
    await page.locator('.structure-open', { hasText: name }).click({ timeout: 3000 });
    await remove(page);
    const modal = page.getByRole('dialog');
    await expect(button(page, 'Excluir arquivo')).toBeEnabled();
    await expect(modal.getByRole('heading')).toBeInViewport({ ratio: 1 });
    await expect(modal.locator('.file-impact code')).toHaveText(['a/' + origin, 'b/' + origin]);
    await expect(modal.locator('.impact-source span')).toHaveText(['linha 1', 'linha 1']);
    await screenshot(page, 'delete-long');
    await expect(modal.getByText(/Não é possível desfazer/)).toBeInViewport({
      ratio: 1,
      timeout: 1000,
    });
    await expect(button(page, 'Cancelar')).toBeFocused();
    await expect(button(page, 'Excluir arquivo')).toBeInViewport({ ratio: 1 });
    expect(await modal.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    await page.keyboard.press('Escape');
    expect(existsSync(join(root, name))).toBe(true);
  } finally {
    await close();
  }
});

test('small file maps frame the other target and keep four cards clear of the controls beside the inspector', async ({
  page,
}) => {
  const root = editProject({
    'CLAUDE.md': '@AGENTS.md\n\n[Former guide](docs/old.md)\n',
    'AGENTS.md': '[Guide](docs/guide.md)\n',
    'README.md': '[Instructions](AGENTS.md)\n',
    'docs/guide.md': 'Guide',
    'docs/old.md': 'Former guide',
  });
  const close = await openOnly(page, [root]);
  const map = page.locator('.contextual-canvas');
  const checkCards = async (count: number) => {
    await expect(page.locator('.inspector')).toBeVisible();
    await expect(map.locator('.react-flow__node-file')).toHaveCount(count);
    await expect
      .poll(() =>
        map.evaluate((element) => {
          const bounds = element.getBoundingClientRect();
          return Array.from(element.querySelectorAll('.react-flow__node-file'), (node) => {
            const box = node.getBoundingClientRect();
            return (
              box.left >= bounds.left &&
              box.right <= bounds.right &&
              box.top >= bounds.top + 32 &&
              box.bottom <= bounds.bottom &&
              box.width >= 210
            );
          });
        }),
      )
      .toEqual(Array(count).fill(true));
  };
  try {
    await enableEditing(page, root);
    await page.setViewportSize({ width: 1512, height: 806 });
    await page.goto('/');
    await enterProject(page);
    await pickFile(page, join(root, 'docs/old.md'));
    await showFileMap(page);
    await checkCards(3);
    await screenshot(page, 'focus-siblings');
    await page.setViewportSize({ width: 1030, height: 670 });
    await checkCards(3);
    const arrows = map.locator('.react-flow__edge-path');
    await expect(arrows).toHaveCount(2);
    await expect
      .poll(() =>
        map.evaluate((element) => {
          const bounds = element.getBoundingClientRect();
          return Array.from(element.querySelectorAll('.react-flow__edge-path')).every((path) => {
            const box = path.getBoundingClientRect();
            return box.width > 0 && box.left >= bounds.left && box.right <= bounds.right;
          });
        }),
      )
      .toBe(true);
    await screenshot(page, 'focus-arrows');
    await page.setViewportSize({ width: 1512, height: 806 });
    await checkCards(3);
    await remove(page);
    await button(page, 'Excluir arquivo').click();
    await expect(page.locator('.open-broken')).toBeVisible();
    await page.locator('.tree-file-row .tree-item', { hasText: 'AGENTS.md' }).first().click();
    await checkCards(4);
    await expect(page.locator('.action-notice')).toHaveCount(0);
    await page.setViewportSize({ width: 1280, height: 720 });
    const compare = page.locator('.dock-tools [data-tool="changes"]');
    await compare.click();
    const review = page.locator('.tool-changes');
    await expect(review).toBeVisible();
    await expect(page.locator('.explorer')).toBeVisible();
    await expect.poll(async () => (await map.boundingBox())?.height).toBeGreaterThanOrEqual(376);
    await expect.poll(async () => (await review.boundingBox())?.height).toBeGreaterThanOrEqual(256);
    await checkCards(4);
    await screenshot(page, 'focus-with-changes');
    await compare.click();
    await page.setViewportSize({ width: 749, height: 396 });
    await still(page);
    await expect(page.locator('.inspector')).toBeVisible();
    await page.locator('.inspector-close').click();
    await expect(page.locator('.inspector')).toBeHidden();
    await map.locator('.focused .tile-inspect').click();
    await checkCards(4);
    await screenshot(page, 'focus-split');
  } finally {
    await close();
  }
});

test('file map keeps the missing target in view and routes around cards when the inspector and viewport change', async ({
  page,
}) => {
  const root = editProject(
    {
      'CLAUDE.md': '@AGENTS.md\n\n[Former guide](docs/old.md)\n',
      'AGENTS.md': 'Instructions',
      'docs/old.md': 'Former guide',
    },
    'narrow',
  );
  const close = await openOnly(page, [root]);
  try {
    await enableEditing(page, root);
    await page.setViewportSize({ width: 800, height: 560 });
    await page.goto('/');
    await enterProject(page, 'narrow');
    const open = (name: string) =>
      page.locator('main .structure-open').filter({ hasText: name }).first().click();
    await open('docs');
    await open('old.md');
    await remove(page);
    await button(page, 'Excluir arquivo').click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.locator('.breadcrumbs .breadcrumb-root').click();
    await open('CLAUDE.md');
    await showFileMap(page);
    const map = page.locator('.react-flow');
    const cards = map.locator('.react-flow__node-file');
    await expect(cards).toHaveCount(3);
    await expect(cards.filter({ hasText: 'old.md' })).toContainText('Destino ausente');
    const missingEdge = map.locator('.react-flow__edge-path[style*="stroke-dasharray"]');
    await expect(missingEdge).toHaveCount(1);
    await expect(missingEdge).toHaveCSS('stroke-dasharray', '4px, 3px');
    await expect(missingEdge).toHaveAttribute('style', /--tone-problem/);
    await expect(cards.locator('.focused .tile-foot > span:last-child')).toHaveAttribute(
      'aria-label',
      /aponta para 1 arquivo · 1 destino ausente/,
    );
    const check = async (stacked: boolean) => {
      await expect
        .poll(() =>
          map.evaluate((el, stacked) => {
            const bounds = el.getBoundingClientRect();
            const boxes = Array.from(el.querySelectorAll('.react-flow__node-file'), (n) =>
              n.getBoundingClientRect(),
            );
            const paths = Array.from(el.querySelectorAll<SVGPathElement>('.react-flow__edge-path'));
            if (boxes.length !== 3 || paths.length !== 2) return 'incomplete';
            if (
              boxes.some(
                (b) =>
                  b.left < bounds.left - 1 ||
                  b.top < bounds.top - 1 ||
                  b.right > bounds.right + 1 ||
                  b.bottom > bounds.bottom + 1,
              )
            )
              return 'clipped';
            if (boxes.every((b) => Math.abs(b.left - boxes[0].left) < 2) !== stacked)
              return 'layout';
            for (const path of paths) {
              const matrix = path.getScreenCTM()!;
              for (let i = 0; i <= 100; i++) {
                const { x, y } = path
                  .getPointAtLength((i * path.getTotalLength()) / 100)
                  .matrixTransform(matrix);
                if (
                  boxes.some(
                    (b) => x > b.left + 2 && x < b.right - 2 && y > b.top + 2 && y < b.bottom - 2,
                  )
                )
                  return 'intersection';
              }
            }
            return 'clear';
          }, stacked),
        )
        .toBe('clear');
    };
    await check(true);
    await screenshot(page, 'missing-focus');
    await button(page, 'Aproximar mapa').click();
    await page.locator('.inspector-close').click();
    await check(false);
    await screenshot(page, 'file-map-wide');
    await page.setViewportSize({ width: 760, height: 540 });
    const compare = page.locator('.dock-tools [data-tool="changes"]');
    await compare.click();
    await expect(page.locator('.tool-changes')).toBeVisible();
    await check(false);
    await screenshot(page, 'file-map-comparison');
    await compare.click();
    await page.setViewportSize({ width: 560, height: 480 });
    await check(true);
    await expect(page.locator('.map-file-focus')).toContainText('Foco · CLAUDE.md');
    await expect(button(page, 'Ver mapa da pasta')).toBeInViewport({ ratio: 1 });
    await screenshot(page, 'file-map-narrow');
    await cards
      .filter({ hasText: 'CLAUDE.md' })
      .getByRole('button', { name: 'Abrir inspetor' })
      .click();
    await expect(page.locator('.inspector h2')).toHaveText('CLAUDE.md');
    expect(
      await page.locator('.inspector h2').evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBe(true);
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(560);
    for (const target of [
      '#more-menu-button',
      '#inspector-file-menu-button',
      '.map-filter-button',
      '.inspector-close',
    ]) {
      await expect(page.locator(target)).toBeInViewport({ ratio: 1 });
    }
    await expect(button(page, 'Abrir CLAUDE.md na linha 3')).toBeVisible();
    await button(page, 'Dispensar aviso').click();
    await expect(page.locator('.action-notice')).toHaveCount(0);
    await expect(page.locator('.main-pane')).toHaveAttribute('inert', '');
    await screenshot(page, 'file-map-inspector');
    await page.locator('.inspector-close').click();
    await page.setViewportSize({ width: 800, height: 560 });
    await check(false);
    await button(page, 'Ver mapa da pasta').click();
    await expect(page.locator('.folder-map')).toBeVisible();
    await expect(page.locator('.map-file-focus')).toHaveCount(0);
    await expect(page.locator('.breadcrumbs [aria-current="location"]')).toHaveText('narrow');
  } finally {
    await close();
  }
});

test('the deletion shortcut never selects a recreated document, a staged file or a refreshed list', async ({
  page,
}) => {
  const { root, git } = repository();
  const path = join(root, 'old.md');
  const close = await openOnly(page, [root]);
  try {
    await enableEditing(page, root);
    await page.setViewportSize({ width: 560, height: 480 });
    await page.goto('/');
    await enterProject(page, 'demo-git');
    await page.locator('main .structure-open').filter({ hasText: 'old.md' }).click();
    await remove(page);
    await button(page, 'Excluir arquivo').click();
    const shortcut = button(page, 'Revisar no Git');
    await expect(shortcut).toBeVisible();
    writeFileSync(path, 'Recreated elsewhere');
    await shortcut.click();
    await expect(page.locator('.action-notice')).toHaveCount(0);
    const dialog = page.getByRole('dialog');
    const recreated = dialog.getByRole('checkbox', { name: /old.md/ });
    await expect(recreated).toBeEnabled();
    await expect(dialog.getByRole('checkbox', { checked: true })).toHaveCount(0);
    await recreated.check();
    await dialog.getByLabel('Mensagem do commit').fill('Local review');
    await expect(button(page, 'Criar commit')).toBeEnabled();
    await expect(button(page, 'Criar commit')).toBeInViewport({ ratio: 1 });
    await expect(
      page.locator('.modal').evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).resolves.toBeTruthy();
    await screenshot(page, 'small-git');
    await button(page, 'Atualizar alterações').click();
    await expect(recreated).toBeEnabled();
    await expect(dialog.getByRole('checkbox', { checked: true })).toHaveCount(0);
    await expect(button(page, 'Criar commit')).toBeDisabled();
    await button(page, 'Cancelar').click();
    await expect(button(page, 'Commit no Git em demo-git')).toBeFocused();
    expect(git('rev-list', '--count', 'HEAD').trim()).toBe('1');
    expect(git('diff', '--cached', '--name-only').trim()).toBe('README.md');
    expect(readFileSync(path, 'utf8')).toBe('Recreated elsewhere');
  } finally {
    await close();
  }
});

test('a linked memory counts once in both map filters and its references open on a narrow screen', async ({
  page,
}) => {
  const root = editProject(
    {
      'CLAUDE.md': '@AGENTS.md\n',
      'AGENTS.md': '[Read](docs/guide.md)',
      'docs/guide.md': 'Guide',
      'orphan.md': 'Unused',
    },
    'linked',
  );
  const base = join(
    process.env.AAE_UI_RUN_DIR!,
    'home',
    '.claude',
    'projects',
    root.replace(/[^A-Za-z0-9]/g, '-'),
    'memory',
  );
  writeTree(base, {
    'MEMORY.md': '[Plans](plans.md)\n[Notes](notes.md)',
    'plans.md': 'Use SQLite',
    'notes.md': 'Notes',
  });
  const close = await openOnly(page, [root]);
  try {
    await page.setViewportSize({ width: 520, height: 640 });
    await page.goto('/');
    await enterProject(page);
    await showMap(page);
    const map = page.locator('.folder-map');
    const items = map.locator('.item-tile,.memory-box');
    await expect(items).toHaveCount(5);
    await expect(button(page, 'Todos · 4 cartões + memória')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await button(page, 'Com setas · 3 + memória').click();
    await expect(items).toHaveCount(4);
    const toggleLinks = button(page, 'Links internos (2)');
    await toggleLinks.click();
    await expect(button(page, 'Arquivos (3)')).toHaveAttribute('aria-pressed', 'false');
    await expect(toggleLinks).toHaveAttribute('aria-pressed', 'true');
    await button(page, 'Arquivos (3)').press('Escape');
    await expect(toggleLinks).toBeFocused();
    await expect(button(page, 'Arquivos (3)')).toHaveAttribute('aria-pressed', 'true');
    await expect(toggleLinks).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('.memory-relations')).toHaveCount(0);
    await toggleLinks.click();
    const links = map.locator('.memory-pair');
    await expect(links).toHaveCount(2);
    for (const target of ['plans.md', 'notes.md']) {
      const pair = map.getByRole('group', { name: 'MEMORY.md aponta para ' + target });
      await expect(pair.getByRole('button')).toHaveText(['MEMORY.md', target]);
    }
    await expect(links.locator('button').first()).toHaveText('MEMORY.md');
    await screenshot(page, 'internal-links');
    await links.getByText('plans.md').click();
    await expect(page.locator('.inspector .source-code')).toContainText('Use SQLite');
    await expect(page.locator('.inspector')).toHaveCSS('width', '520px');
    await expect(page.locator('.main-pane')).toHaveAttribute('inert', '');
    await screenshot(page, 'memory-document');
    await page.locator('.inspector-close').click();
    await expect(links.first()).toBeInViewport({ ratio: 1 });
    await button(page, 'Arquivos (3)').click();
    const current = map.getByRole('button', { name: 'plans.md', exact: true });
    await expect(current).toHaveAttribute('aria-current', 'true');
    const reopen = button(page, 'Abrir plans.md no inspetor');
    await expect(reopen).toHaveText('Abrir');
    await current.focus();
    await page.keyboard.press('Tab');
    await expect(reopen).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('.inspector .source-code')).toContainText('Use SQLite');
    await page.locator('.inspector-close').click();
    await button(page, 'Todos · 4 cartões + memória').click();
    await expect(items).toHaveCount(5);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(520);
  } finally {
    await close();
  }
});

test('Context gives a folder less room than a document and keeps memory paths readable with both panels open', async ({
  page,
}) => {
  const { root } = repository();
  writeTree(root, { 'CLAUDE.md': '@AGENTS.md', '.claude/rules/check.md': 'Rule' });
  writeMapMemory(root);
  const close = await openOnly(page, [root]);
  try {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/');
    await enterProject(page, 'demo-git');
    await page.locator('#top-view-mode button').nth(2).click();
    await page.getByRole('tab', { name: 'Claude Code', exact: true }).click();
    if (!(await page.locator('.inspector').isVisible()))
      await runMoreAction(page, 'Mostrar inspetor');
    const review = page.locator('.directory-overview .project-git button');
    await expect(review.locator('svg')).toBeVisible();
    await page.locator('.dock-tools [data-tool="changes"]').click();
    const separator = page.getByRole('separator', { name: 'Largura do inspetor' });
    await expect(separator).toHaveAttribute('aria-valuenow', '360');
    await expect(page.locator('.context-view')).toBeVisible();
    const paths = page.locator('.context-path').filter({ has: page.locator('.context-memory') });
    await expect(paths).toHaveCount(3);
    await expect
      .poll(() => page.locator('.context-view').evaluate((node) => node.clientWidth))
      .toBeGreaterThan(640);
    await screenshot(page, 'context-folder-1280');
    await separator.press('ArrowLeft');
    await expect(separator).toHaveAttribute('aria-valuenow', '380');
    await page.setViewportSize({ width: 1030, height: 670 });
    await expect
      .poll(() =>
        paths.evaluateAll((nodes) =>
          nodes.every((el) => {
            const tail = el
              .querySelector('.context-memory > span:last-child')!
              .getBoundingClientRect();
            const head = el.querySelector('.context-memory')!.getBoundingClientRect();
            const name = el.querySelector('.context-name')!;
            return (
              tail.top >= head.top - 1 &&
              Math.abs(tail.left - head.left) <= 1 &&
              name.scrollWidth <= name.clientWidth + 1
            );
          }),
        ),
      )
      .toBe(true);
    await screenshot(page, 'context-folder-1030');
    await page.setViewportSize({ width: 1280, height: 720 });
    await paths.filter({ hasText: 'decisions.md' }).first().click();
    await expect(page.locator('.inspector .source-code')).toContainText('Decisions');
    await expect(separator).toHaveAttribute('aria-valuenow', '580');
    await screenshot(page, 'context-memory-1280');
    await page.locator('.dock-tools [data-tool="audit"]').click();
    const last = page.locator('.context-section[data-section="never"]');
    await expect(last).toBeInViewport({ ratio: 1, timeout: 2000 });
    await expect(page.locator('.context-bar .help-hint')).toHaveAccessibleDescription(/Estrutura/);
    await screenshot(page, 'context-with-audit');
    await page.locator('.dock-tools [data-tool="audit"]').click();
    await page.locator('.inspector-close').click();
    await page.setViewportSize({ width: 1512, height: 806 });
    await expect(page.locator('.inspector')).toHaveCount(0);
    await page.locator('.context-bar .help-hint').click();
    await expect(page.getByRole('tooltip')).toContainText('Estrutura');
    await screenshot(page, 'context-scope-wide');
  } finally {
    await close();
  }
});

test('the folder inspector opens its files and the exact incoming links from the scan', async ({
  page,
}) => {
  const { root, git } = repository();
  writeTree(root, {
    'AGENTS.md': '# Instructions\n[Read](docs/guide.md)',
    'CLAUDE.md': '[Old](docs/legacy.md)',
    'docs/guide.md': 'Keep',
    'docs/legacy.md': 'Old',
  });
  const before = git('status', '--short');
  const close = await openOnly(page, [root]);
  try {
    await page.setViewportSize({ width: 1512, height: 806 });
    await page.goto('/');
    await enterProject(page);
    await page.locator('main .structure-open', { hasText: 'docs' }).click();
    await showMap(page);
    await runMoreAction(page, 'Mostrar inspetor');
    const rows = page.locator('.directory-overview .folder-rows');
    await expect(rows.locator('h3')).toHaveText([
      'Arquivos e pastas · 2',
      'Links para esta pasta · 2',
    ]);
    await expect(rows.first().locator('bdi')).toHaveText(['guide.md', 'legacy.md']);
    await screenshot(page, 'folder-files');
    await rows
      .getByRole('button', { name: 'Abrir AGENTS.md na linha 2, que aponta para guide.md' })
      .click();
    await expect(page.locator('.inspector [data-line="2"].highlight-line')).toContainText(
      'docs/guide.md',
    );
    await screenshot(page, 'folder-link');
    await page.keyboard.press('Alt+ArrowLeft');
    await expect(rows).toHaveCount(2);
    await runMoreAction(page, 'Ativar tema claro');
    await page.setViewportSize({ width: 749, height: 396 });
    await expect(rows).toHaveCount(0);
    await runMoreAction(page, 'Mostrar inspetor');
    await still(page);
    await screenshot(page, 'folder-files-749');
    for (const card of await page.locator('.folder-map .file-tile').all())
      await expect(card).toBeInViewport({ ratio: 0.99 });
    await expect(rows.last().getByRole('button').last()).toBeInViewport({ ratio: 0.98 });
    await rows.getByRole('button', { name: 'Abrir guide.md', exact: true }).click();
    await expect(page.locator('.inspector .source-code')).toContainText('Keep');
    expect(git('status', '--short')).toBe(before);
  } finally {
    await close();
  }
});

test('paging through folder links and deleting a file refresh both inspector lists', async ({
  page,
}) => {
  const { root } = repository();
  const names = Array.from({ length: 10 }, (_, i) => 'note-' + i + '.md');
  writeTree(root, {
    ...Object.fromEntries(names.map((name) => ['docs/' + name, name])),
    'AGENTS.md': names.map((name) => '[Read](docs/' + name + ')').join('\n'),
  });
  const close = await openOnly(page, [root]);
  const groups = page.locator('.directory-overview .folder-rows');
  try {
    await enableEditing(page, root);
    await page.goto('/');
    await enterProject(page);
    await page.locator('main .structure-open', { hasText: 'docs' }).click();
    await showMap(page);
    await runMoreAction(page, 'Mostrar inspetor');
    for (const list of [groups.first(), groups.last()]) {
      await expect(list.locator('.folder-row')).toHaveCount(8);
      await list.getByRole('button', { name: 'Mostrar mais 2 · faltam 2' }).click();
      await expect(list.locator('.folder-row')).toHaveCount(10);
    }
    await groups.first().getByRole('button', { name: 'Abrir note-9.md' }).press('Enter');
    await expect(page.locator('.inspector .source-code')).toContainText('note-9.md');
    await remove(page);
    await button(page, 'Excluir arquivo').click();
    await expect(page.locator('.breadcrumbs [aria-current="location"]')).toHaveText('docs');
    await expect(page.locator('.inspector')).toBeHidden();
    await runMoreAction(page, 'Mostrar inspetor');
    await expect(groups.locator('h3')).toHaveText([
      'Arquivos e pastas · 9',
      'Links para esta pasta · 9',
    ]);
    for (const list of [groups.first(), groups.last()]) {
      await list.locator('.load-more').click();
      await expect(list.locator('.folder-row')).toHaveCount(9);
      await expect(list).not.toContainText('note-9.md');
    }
    await expect(page.locator('[data-tool="audit"]')).toContainText('1');
    await screenshot(page, 'folder-after-delete');
  } finally {
    await close();
  }
});

test('folder actions open the owning project summary and Git review without a write grant', async ({
  page,
}) => {
  const { root } = repository();
  writeTree(root, { 'docs/guide.md': 'Guide' });
  const other = editProject({ 'AGENTS.md': 'Other' }, 'plain');
  const close = await openOnly(page, [other, root]);
  try {
    await page.goto('/');
    await enterProject(page, 'demo-git');
    await page.locator('main .structure-open', { hasText: 'docs' }).click();
    await runMoreAction(page, 'Mostrar inspetor');
    const folder = page.locator('.directory-overview');
    await expect(folder.locator('h2')).toHaveText('docs');
    await screenshot(page, 'folder-actions');
    await button(page, 'Resumo de demo-git').click();
    await expect(page.getByLabel('Projeto do resumo')).toHaveValue(root);
    await page.keyboard.press('Escape');
    await button(page, 'Revisar no Git de demo-git').click();
    const review = page.getByRole('dialog', { name: 'Revisar e criar commit · demo-git' });
    await expect(review.getByRole('checkbox', { name: /README/ })).not.toBeChecked();
    await expect(review).toContainText('docs/guide.md');
    await page.keyboard.press('Escape');
    await expect(page.locator('.status-editing')).toHaveCount(0);
  } finally {
    await close();
  }
});

test('a split desktop window shows the staged file, both proposed changes, impact and message together', async ({
  page,
}) => {
  const { root, git } = repository();
  const guide = join(root, 'guide.md');
  writeTree(root, { 'CLAUDE.md': '[Old](old.md)', 'guide.md': 'Before' });
  git('add', 'CLAUDE.md', 'guide.md');
  git('commit', '-qm', 'Link to guide', '--', 'CLAUDE.md', 'guide.md');
  const other = editProject({ 'AGENTS.md': 'Other' }, 'second');
  const close = await openOnly(page, [root, other]);
  try {
    await enableEditing(page, root);
    await page.goto('/');
    await enterProject(page, 'demo-git');
    const compare = page.locator('.dock-tools [data-tool="changes"]');
    await compare.click();
    await button(page, 'Salvar leitura de demo-git').click();
    await expect(page.locator('.changes-context')).toHaveCount(0);
    await compare.click();
    await pickFile(page, guide);
    const area = await startEditing(page, 'guide.md');
    await area.fill('After');
    await area.press('Control+s');
    await expect.poll(() => readFileSync(guide, 'utf8')).toBe('After');
    await pickFile(page, join(root, 'old.md'));
    await remove(page);
    await button(page, 'Excluir arquivo').click();
    await page.setViewportSize({ width: 749, height: 396 });
    await button(page, 'Revisar no Git').click();
    const dialog = page.getByRole('dialog');
    const message = dialog.getByLabel('Mensagem do commit');
    await expect(dialog.getByRole('checkbox', { checked: true })).toHaveCount(2);
    await expect(dialog.getByRole('checkbox', { name: /README/ })).not.toBeChecked();
    await expect(dialog.locator('.commit-row')).toHaveCount(3);
    for (const row of await dialog.locator('.commit-row').all())
      await expect(row).toBeInViewport({ ratio: 1 });
    await expect(dialog.locator('.commit-impact')).toBeInViewport({ ratio: 1 });
    await expect(message).toBeInViewport({ ratio: 1 });
    await expect(message).toHaveAttribute('required', '');
    await expect(message).toHaveAttribute('placeholder', 'Digite uma mensagem para criar o commit');
    await message.fill('Update guide and remove legacy file');
    await expect(button(page, 'Criar commit')).toBeInViewport({ ratio: 1 });
    await screenshot(page, 'desktop-split-review');
    const scope = button(page, 'Quais arquivos aparecem?');
    await scope.click();
    for (const row of await dialog.locator('.commit-row').all())
      await expect(row).toBeInViewport({ ratio: 1 });
    await expect(message).toBeInViewport({ ratio: 1 });
    await expect(button(page, 'Criar commit')).toBeInViewport({ ratio: 1 });
    await screenshot(page, 'desktop-split-scope');
    await expect(dialog.locator('.commit-scope-summary')).toHaveText('3 alterações no projeto');
    await message.press('Escape');
    await expect(scope).toHaveAttribute('aria-expanded', 'false');
    await expect(scope).toBeFocused();
    await expect(message).toHaveValue('Update guide and remove legacy file');
    await expect(dialog.getByRole('checkbox', { checked: true })).toHaveCount(2);
    await expect(dialog.getByRole('checkbox', { name: /README/ })).not.toBeChecked();
    await dialog.getByRole('button', { name: 'Ir para a linha 1' }).click();
    const source = await startEditing(page, 'CLAUDE.md');
    await source.fill('New instructions');
    await expect(button(page, 'Descartar…')).toHaveText('Descartar…');
    await expect(compare).toHaveAttribute('data-action-hint', /2 arquivos · 1 observação/);
    const status = page.locator('.app-footer .status-editing');
    await expect(status).toContainText('1 não salvo', { useInnerText: true });
    await expect(status).toBeVisible();
    await expect(status).toBeInViewport({ ratio: 1 });
    await screenshot(page, 'desktop-split-draft');
  } finally {
    await close();
  }
});

test('a read-only review can inspect an external deletion without enabling an edit shortcut', async ({
  page,
}) => {
  const { root, git } = repository();
  const source = join(root, 'AGENTS.md');
  writeFileSync(source, '[Guide](old.md)');
  git('commit', '-qm', 'Link to guide', '--', 'AGENTS.md');
  unlinkSync(join(root, 'old.md'));
  const close = await openOnly(page, [root]);
  try {
    await page.goto('/');
    await enterProject(page, 'demo-git');
    await button(page, 'Commit no Git em demo-git').click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('checkbox', { name: /old.md/ }).check();
    const warning = dialog.locator('.commit-impact');
    await expect(warning).toContainText('AGENTS.md → old.md');
    await expect(warning.getByRole('button', { name: 'Editar link' })).toHaveCount(0);
    await screenshot(page, 'review-without-permission');
    await warning.getByRole('button', { name: 'Ir para a linha 1' }).click();
    await expect(page.locator('.inspector [data-line="1"].highlight-line')).toContainText('old.md');
    await expect(editorText(page, 'AGENTS.md')).toHaveCount(0);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(readFileSync(source, 'utf8')).toBe('[Guide](old.md)');
    expect(git('diff', '--cached', '--name-only').trim()).toBe('README.md');
  } finally {
    await close();
  }
});

for (const external of [false, true])
  test(`fixing a broken link during review retains the message and requires a fresh selection${external ? ' after an external edit' : ''}`, async ({
    page,
  }) => {
    const { root, git } = repository();
    const source = join(root, 'AGENTS.md');
    writeFileSync(source, '[Guide](old.md)');
    git('commit', '-qm', 'Link to guide', '--', 'AGENTS.md');
    const close = await openOnly(page, [root]);
    try {
      await enableEditing(page, root);
      await page.goto('/');
      await enterProject(page, 'demo-git');
      await pickFile(page, join(root, 'old.md'));
      await remove(page);
      await button(page, 'Excluir arquivo').click();
      await button(page, 'Revisar no Git').click();
      const dialog = page.getByRole('dialog');
      const warning = dialog.locator('.commit-impact');
      const message = dialog.getByLabel('Mensagem do commit');
      await expect(warning).toContainText('AGENTS.md → old.md');
      await message.fill('Remove legacy guide and update instructions');
      const openSource = warning.getByRole('button', { name: 'Ir para a linha 1' });
      await expect(openSource).toHaveAccessibleDescription(/Abrir .*AGENTS.md na linha 1/);
      const fix = warning.getByRole('button', { name: 'Editar link' });
      await expect(fix).toHaveText('Editar link antes do commit');
      await expect(fix).toHaveAccessibleDescription('Editar AGENTS.md na linha 1');
      await fix.click();
      const area = editorText(page, 'AGENTS.md');
      await expect(area).toBeFocused();
      await expect
        .poll(() =>
          area.evaluate((el: HTMLTextAreaElement) =>
            el.value.slice(el.selectionStart, el.selectionEnd),
          ),
        )
        .toBe('old.md');
      expect(readFileSync(source, 'utf8')).toBe('[Guide](old.md)');
      await screenshot(page, 'edit-link-review');
      await area.fill('Updated instructions');
      await area.press('Control+s');
      await expect(page.locator('.editor-status').first()).toContainText('Salvo');
      if (external) writeFileSync(source, 'Another edit');
      await button(page, 'Commit no Git em demo-git').click();
      await expect(dialog).toContainText('Selecione os arquivos de novo');
      await expect(message).toHaveValue('Remove legacy guide and update instructions');
      await expect(dialog.getByRole('checkbox', { checked: true })).toHaveCount(0);
      await expect(button(page, 'Criar commit')).toBeDisabled();
      await dialog.getByRole('checkbox', { name: /old.md/ }).check();
      const include = dialog.getByRole('button', { name: 'Incluir AGENTS.md' });
      await expect(dialog.getByRole('checkbox', { name: /AGENTS.md/ })).not.toBeChecked();
      if (external) {
        await expect(include).toHaveCount(0);
        await expect(dialog.getByRole('checkbox', { checked: true })).toHaveCount(1);
        await page.keyboard.press('Escape');
        expect(readFileSync(source, 'utf8')).toBe('Another edit');
        return;
      }
      await expect(include).toBeVisible({ timeout: 1500 });
      await screenshot(page, 'include-reviewed-source');
      await page.setViewportSize({ width: 749, height: 396 });
      await expect(include).toBeInViewport({ ratio: 1 });
      await screenshot(page, 'include-reviewed-small');
      await include.click();
      await expect(dialog.getByRole('checkbox', { name: /AGENTS.md/ })).toBeFocused();
      await expect(dialog.getByRole('checkbox', { name: /AGENTS.md/ })).toBeChecked();
      await expect(dialog.getByRole('checkbox', { name: /README.md/ })).not.toBeChecked();
      await expect(include).toHaveCount(0);
      await expect(warning).toHaveCount(0);
      await button(page, 'Criar commit').click();
      await expect(page.locator('.commit-receipt')).toContainText('criado em main');
      expect(git('show', 'HEAD:AGENTS.md')).toBe('Updated instructions');
      expect(git('diff', '--name-only', 'HEAD^', 'HEAD').trim().split('\n')).toEqual([
        'AGENTS.md',
        'old.md',
      ]);
      expect(git('diff', '--cached', '--name-only').trim()).toBe('README.md');
    } finally {
      await close();
    }
  });

test('deleting from Context keeps the session folder, its imported files and the byte count', async ({
  page,
}) => {
  const root = editProject(
    {
      'CLAUDE.md': '@AGENTS.md\n[Old](docs/legacy.md)',
      'AGENTS.md': 'Root instructions',
      'docs/legacy.md': 'Not an instruction',
      'docs/CLAUDE.md': 'Local instructions',
      'top.md': 'Not an instruction either',
    },
    'Context',
  );
  const close = await openOnly(page, [root]);
  try {
    await enableEditing(page, root);
    await page.goto('/');
    await enterProject(page);
    await page.locator('#top-view-mode button').nth(2).click();
    const current = page.locator('.breadcrumbs [aria-current="location"]');
    const start = page.locator('.context-section[data-section="start"]');
    const loaded = page.locator('.context-list[aria-busy="false"]');
    await expect(loaded).toBeVisible();
    await expect(start).toContainText('AGENTS.md');
    const removeFrom = async (folder: string, relative: string) => {
      await expect(current).toHaveText(folder);
      await expect(loaded).toBeVisible();
      const contents = start.locator('.context-heading, .context-row, .context-instructions');
      const before = await contents.allInnerTexts();
      if (relative.startsWith('docs/')) await button(page, 'Expandir pasta docs').click();
      const path = join(root, relative);
      await page.locator('.explorer .tree-item[title="' + path + '"]').click();
      await expect(page.locator('.inspector .inspector-head h2')).toHaveAttribute('title', path);
      await expect(current).toHaveText(folder);
      await remove(page);
      await button(page, 'Excluir arquivo').click();
      await expect(page.locator('.action-notice')).toContainText('excluído');
      await expect(loaded).toBeVisible();
      await expect(current).toHaveText(folder);
      await expect(contents).toHaveText(before, { useInnerText: true });
      await expect(start.locator('.observation-marker')).toHaveAccessibleName(
        /1 problema.*referência ausente/i,
      );
    };
    await removeFrom('Context', 'docs/legacy.md');
    await screenshot(page, 'context-after-delete');
    await page.locator('.explorer .tree-item', { hasText: /^docs$/ }).click();
    await expect(start).toContainText('docs/CLAUDE.md');
    await removeFrom('docs', 'top.md');
  } finally {
    await close();
  }
});

test('the structure and map separate missing targets after a deletion and recount after recovery', async ({
  page,
}) => {
  const root = editProject(
    {
      'CLAUDE.md': '@AGENTS.md\n[Legacy](docs/legacy.md)\n[Again](docs/legacy.md)',
      'AGENTS.md': 'Keep',
      'docs/legacy.md': 'Old',
    },
    'Counts',
  );
  const path = join(root, 'docs/legacy.md');
  const close = await openOnly(page, [root]);
  try {
    await enableEditing(page, root);
    await page.goto('/');
    await enterProject(page);
    const count = page
      .locator('.structure-row[data-structure-id$="/CLAUDE.md"] .structure-count')
      .first();
    const label = count.locator('.visually-hidden');
    await expect(label).toHaveText('aponta para 2 arquivos');
    await showMap(page);
    await pickFile(page, path);
    await remove(page);
    await button(page, 'Excluir arquivo').click();
    const tile = page.locator('.item-tile', { hasText: 'CLAUDE.md' });
    await expect(tile.locator('.tile-foot')).toContainText('↗ 1');
    await expect(tile.locator('.missing-count > span').first()).toHaveText('· 1 ausente');
    await button(page, 'Estrutura de Counts').click();
    await expect(label).toHaveText('aponta para 1 arquivo · 1 destino ausente');
    await expect(count.locator('.structure-missing > span').first()).toBeVisible();
    await expect(count.locator('.structure-missing > span').first()).toHaveText('· 1 ausente');
    await screenshot(page, 'structure-after-delete');
    writeFileSync(path, 'Restored');
    await page.getByRole('button', { name: /Reler projetos/i }).click();
    await expect(label).toHaveText('aponta para 2 arquivos');
    await expect(count.locator('.structure-missing')).toHaveCount(0);
    await showMap(page);
    await expect(tile.locator('.tile-foot')).toContainText('↗ 2');
    await expect(tile.locator('.missing-count')).toHaveCount(0);
  } finally {
    await close();
  }
});

test('deletion from a folder map returns to that folder and keeps its other files visible', async ({
  page,
}) => {
  const { root } = repository();
  writeTree(root, { 'docs/legacy.md': 'Old', 'docs/guide.md': 'Keep' });
  const close = await openOnly(page, [root]);
  try {
    await enableEditing(page, root);
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/');
    await enterProject(page);
    await page.locator('main .structure-open', { hasText: 'docs' }).click();
    await showMap(page);
    await expect(page.locator('.folder-map')).toContainText('guide.md');
    await pickFile(page, join(root, 'docs', 'guide.md'));
    await expect(page.locator('.inspector .source-code')).toContainText('Keep');
    await pickFile(page, join(root, 'docs', 'legacy.md'));
    await remove(page);
    await button(page, 'Excluir arquivo').click();
    await expect(page.locator('.breadcrumbs [aria-current="location"]')).toHaveText('docs');
    await expect(page.locator('.folder-map')).toContainText('guide.md');
    await expect(page.locator('.folder-map')).not.toContainText('legacy.md');
    await expect(button(page, 'Revisar no Git')).toBeFocused();
    await screenshot(page, 'return-to-folder');
  } finally {
    await close();
  }
});

test('a nested deletion returns to the project map and commit feedback leaves the scan panel unobstructed', async ({
  page,
}) => {
  const { root, git } = repository();
  const path = join(root, 'docs', 'legacy.md');
  writeTree(root, { 'CLAUDE.md': '[Old](docs/legacy.md)', 'docs/legacy.md': 'Old' });
  git('add', 'CLAUDE.md', 'docs/legacy.md');
  git('commit', '-qm', 'Add linked file', '--', 'CLAUDE.md', 'docs/legacy.md');
  const close = await openOnly(page, [root]);
  try {
    await enableEditing(page, root);
    await page.setViewportSize({ width: 1280, height: 713 });
    await page.goto('/');
    await enterProject(page);
    await showMap(page);
    await pickFile(page, path);
    await remove(page);
    await expect(page.getByRole('dialog')).toContainText(
      'O Git pode recuperar a versão deste arquivo',
    );
    await expect(page.locator('.impact-source code')).toHaveText('CLAUDE.md');
    await expect(page.locator('.impact-source code')).toHaveAttribute(
      'title',
      join(root, 'CLAUDE.md'),
    );
    await expect(page.locator('.impact-source span')).toHaveText('linha 1');
    await expect(page.locator('.file-deletion > code')).toHaveText('demo-git/docs/legacy.md');
    await expect(page.locator('.file-deletion > code')).toHaveAttribute('title', path);
    await screenshot(page, 'git-delete');
    await button(page, 'Excluir arquivo').click();
    await expect(page.locator('.breadcrumbs [aria-current="location"]')).toHaveText('demo-git');
    await expect(page.locator('.outside-box')).toContainText('legacy.md');
    await expect(page.locator('.outside-box')).toContainText('De CLAUDE.md');
    await expect(page.locator('.outside-box')).toContainText('linha 1');
    const audit = page.locator('[data-tool="audit"]');
    await audit.click();
    await expect(page.locator('.tool-audit')).toBeVisible();
    await expect(button(page, 'Abrir CLAUDE.md na linha 1')).toBeVisible();
    await expect(button(page, 'Revisar no Git')).toBeVisible();
    await screenshot(page, 'audit-keeps-links');
    await audit.click();
    const missing = page.locator('.outside-box');
    await expect(missing).toBeInViewport({ ratio: 1 });
    await expect
      .poll(() =>
        missing.evaluate((element) => {
          const box = element.getBoundingClientRect();
          const panel = element.closest('.react-flow')!.getBoundingClientRect();
          const notice = document.querySelector('.action-notice')!.getBoundingClientRect();
          return (
            box.left >= panel.left &&
            box.right <= panel.right &&
            box.bottom <= panel.bottom &&
            (box.top >= notice.bottom ||
              box.bottom <= notice.top ||
              box.left >= notice.right ||
              box.right <= notice.left)
          );
        }),
      )
      .toBe(true);
    await screenshot(page, 'map-after-delete');
    await button(page, 'Abrir pasta docs').click();
    await expect(page.locator('.breadcrumbs [aria-current="location"]')).toHaveText('docs');
    await button(page, 'Abrir CLAUDE.md na linha 1').click();
    await page.locator('.dock-tools [data-tool="changes"]').click();
    const panel = page.locator('.tool-changes');
    await expect(panel).toContainText('legacy.md');
    await expect(page.locator('.inspector .highlight-line')).toContainText('docs/legacy.md');
    await expect(page.locator('.action-notice')).toHaveCount(0, { timeout: 1800 });
    await screenshot(page, 'reviewed-link');
    await button(page, 'Commit no Git em demo-git').click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('checkbox', { name: /legacy.md/ }).check();
    await dialog.getByLabel('Mensagem do commit').fill('Remove old file');
    const warning = dialog.locator('.commit-impact');
    await expect(warning).toContainText('CLAUDE.md → docs/legacy.md');
    await dialog.getByRole('checkbox', { name: /legacy.md/ }).uncheck();
    await expect(warning).toHaveCount(0);
    await dialog.getByRole('checkbox', { name: /legacy.md/ }).check();
    await screenshot(page, 'commit-impact');
    await page.setViewportSize({ width: 390, height: 520 });
    await expect(warning.getByRole('button', { name: 'Ir para a linha 1' })).toBeInViewport({
      ratio: 1,
    });
    await expect(dialog.locator('.commit-preview').last()).toBeInViewport({ ratio: 1 });
    await screenshot(page, 'commit-impact-small');
    await page.setViewportSize({ width: 1280, height: 713 });
    await warning.getByRole('button', { name: 'Ir para a linha 1' }).click();
    await expect(page.locator('.inspector [data-line="1"].highlight-line')).toContainText(
      'docs/legacy.md',
    );
    await button(page, 'Commit no Git em demo-git').click();
    const panelBefore = await panel.boundingBox();
    await expect(dialog.getByLabel('Mensagem do commit')).toHaveValue('Remove old file');
    await expect(dialog.getByRole('checkbox', { name: /legacy.md/ })).toBeChecked();
    await expect(dialog.getByRole('checkbox', { name: /README/ })).not.toBeChecked();
    await button(page, 'Criar commit').click();
    const notice = dialog.locator('.commit-receipt');
    await expect(notice).toContainText('criado em main');
    await expect(notice).toContainText('1 link sem destino na leitura atual', { timeout: 1500 });
    await expect(dialog.locator('.modal-footer .primary')).toBeFocused();
    expect(await panel.boundingBox()).toEqual(panelBefore);
    await expect(page.locator('.dock-tools [data-tool="changes"]')).toHaveAccessibleName(
      /1 arquivo já no commit · 1 observação/,
    );
    for (const width of [1280, 760, 749, 560]) {
      await page.setViewportSize({ width, height: width > 1000 ? 713 : width === 749 ? 396 : 480 });
      await expect(panel).toBeVisible();
      const changesTool = page.locator('[data-tool="changes"]');
      await expect(changesTool).toHaveAttribute(
        'data-action-hint',
        /1 arquivo já no commit · 1 observação/,
      );
      await expect(changesTool.locator('.dock-count')).toHaveCount(0);
      await expect(changesTool.locator('.scan-difference')).toBeVisible();
      if (width >= 740) await expect(page.locator('.status-editing')).toBeVisible();
      await expect(
        dialog.getByRole('button', { name: 'Fechar', exact: true }).last(),
      ).toBeInViewport({ ratio: 1 });
      await screenshot(page, 'commit-with-panel-' + width);
    }
    await expect(page.locator('.status-editing-name')).toBeVisible();
    await expect(page.locator('.status-editing-name')).toHaveText('demo-git');
    await expect(notice.locator('.commit-files code')).toHaveText(['docs/legacy.md']);
    await dialog.locator('.modal-footer .primary').click();
    await expect(button(page, 'Commit no Git em demo-git')).toBeFocused();
    await expect(panel).toBeVisible();
    await expect(page.locator('.action-notice')).toHaveCount(0);
    expect(git('diff', '--cached', '--name-only').trim()).toBe('README.md');
    await page.setViewportSize({ width: 1280, height: 720 });
    const compare = page.locator('.dock-tools [data-tool="changes"]');
    await expect(compare).toHaveAttribute('data-action-hint', /1 arquivo já no commit/);
    await screenshot(page, 'counted-in-commit');
    writeFileSync(path, 'New');
    await button(page, 'Reler projetos').click();
    await expect(panel.locator('.change-commit')).toHaveCount(0);
    await expect(compare).not.toHaveAccessibleName(/no commit/);
    await expect(compare).toHaveAttribute('data-action-hint', /1 arquivo/);
    await screenshot(page, 'new-since-commit');
    await button(page, 'Commit no Git em demo-git').click();
    await dialog.locator('.last-commit').click();
    await expect(notice.locator('.commit-files code')).toHaveText(['docs/legacy.md']);
    await expect(notice.locator('.commit-impact')).toHaveCount(0);
    await screenshot(page, 'receipt-after-restoring-file');
  } finally {
    await close();
  }
});

test('a diagnosis on a folder card leaves the folder, its memory and the broken target in view', async ({
  page,
}) => {
  const root = editProject(
    { 'AGENTS.md': 'See [old](old.md)', 'README.md': '@AGENTS.md' },
    'Aurora',
  );
  writeMapMemory(root);
  const close = await openOnly(page, [root]);
  try {
    await page.goto('/');
    await enterProject(page, 'Aurora');
    await showMap(page);
    const folder = page.locator('.folder-map');
    const badge = folder.locator('.item-tile .tile-observations').first();
    await expect(badge).toBeVisible();
    await badge.click();
    const popover = page.locator('.inspector .observations-popover');
    await expect(popover).toContainText('old.md');
    for (const width of [1512, 749]) {
      await page.setViewportSize({ width, height: width === 749 ? 396 : 806 });
      await still(page);
      const reader = page.locator('.inspector .source-code');
      await expect(reader).toBeInViewport();
      const panel = (await popover.boundingBox())!;
      expect((await reader.boundingBox())!.y).toBeGreaterThanOrEqual(panel.y + panel.height - 1);
      await screenshot(page, 'inline-diagnosis-' + width);
    }
    await expect(folder.locator('.memory-box')).toBeVisible({ timeout: 1500 });
    await expect(folder.locator('.broken-links')).toBeInViewport();
    await screenshot(page, 'folder-diagnosis');
    await popover.locator('.file-observation-line').first().click();
    await expect(page.locator('.inspector .highlight-line')).toHaveAttribute('data-line', '1');
    await expect(folder.locator('.memory-box')).toBeVisible();
    await folder.getByRole('button', { name: 'Focar seleção' }).click();
    await expect(page.locator('.map-file-focus')).toBeVisible();
  } finally {
    await close();
  }
});

test('Context identifies the convention picked from the project and remembers an explicit choice', async ({
  page,
}) => {
  const root = editProject({ 'AGENTS.md': 'Guide' }, 'Atlas');
  const close = await openOnly(page, [root]);
  try {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/');
    await enterProject(page, 'Atlas');
    await button(page, 'Contexto de Atlas').click();
    const reason = page.locator('.context-bar .help-hint');
    await reason.hover();
    await expect(page.getByRole('tooltip')).toContainText('AGENTS.md encontrado neste projeto');
    await expect(reason).toBeVisible();
    await expect(page.locator('.context-list')).toBeVisible();
    await screenshot(page, 'context-auto');
    const tab = page.getByRole('tab', { name: 'Claude Code' });
    await tab.click();
    await expect(reason).not.toHaveAccessibleDescription(/AGENTS.md encontrado neste projeto/);
    await showMap(page);
    await button(page, 'Contexto de Atlas').click();
    await expect(tab).toHaveAttribute('aria-selected', 'true');
    await expect(reason).not.toHaveAccessibleDescription(/AGENTS.md encontrado neste projeto/);
  } finally {
    await close();
  }
});

test('Home offers a direct theme switch and split controls keep their meaning', async ({
  page,
}) => {
  const root = editProject({ 'AGENTS.md': '# Guide\n[old](old.md)' }, 'Aurora');
  const other = editProject({ 'AGENTS.md': '# Atlas' }, 'Atlas');
  const close = await openOnly(page, [root, other]);
  try {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto('/');
    const theme = page.locator('.home-theme');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(theme).toHaveAccessibleName('Ativar tema claro', { timeout: 1400 });
    await expect(theme).toBeInViewport({ ratio: 1 });
    await screenshot(page, 'home-appearance');
    await theme.click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await page.setViewportSize({ width: 749, height: 396 });
    await page.reload();
    await expect(theme).toHaveAccessibleName('Ativar tema escuro');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await screenshot(page, 'home-split-light');
    await enterProject(page, 'Atlas');
    await expect(theme).toHaveAccessibleName('Ativar tema escuro');
    await page.setViewportSize({ width: 1280, height: 720 });
    await expect(theme).toBeVisible();
    await expect(page.locator('.home-language')).toBeVisible();
    await theme.click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await screenshot(page, 'project-preferences');
    await theme.click();
    await page.setViewportSize({ width: 749, height: 396 });
    await expect(page.locator('.summary-button svg')).toBeVisible();
    await page.locator('.summary-button').hover();
    await expect(page.getByRole('tooltip')).toHaveText('Resumo');
    await expect(page.locator('.reread-button svg')).toBeVisible();
    await page.locator('.summary-button').focus();
    await page.keyboard.press('Tab');
    await expect(page.locator('.reread-button')).toBeFocused();
    await expect(page.getByRole('tooltip')).toHaveText('Reler projetos');
    await expect(page.getByRole('tooltip')).toBeInViewport({ ratio: 1 });
    await page.keyboard.press('Escape');
    await expect(page.getByRole('tooltip')).toHaveCount(0);
    await expect(page.locator('.reread-button')).toBeFocused();
    await page.locator('.structure-open', { hasText: 'AGENTS.md' }).first().click();
    await expect(page.locator('.inspector .source-code')).toContainText('Atlas');
    await page.locator('.explorer-toggle').click();
    await expect(page.locator('.class-observed')).toHaveText('1 obs.', { useInnerText: true });
    await expect(page.locator('.crumb-inspect')).toHaveAccessibleName(/no inspetor/);
    await expect(page.locator('.class-observed')).toBeInViewport({ ratio: 1 });
    const fileName = page.locator('.crumb-file > span');
    await expect
      .poll(() => fileName.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
      .toBe(true);
    await screenshot(page, 'named-observation-filter');
    await page.locator('.crumb-inspect').click();
    await expect(page.locator('.inspector .source-code')).toContainText('Atlas');
  } finally {
    await close();
  }
});

test('a low comparison beside the map keeps the affected line visible after a two-file commit', async ({
  page,
}) => {
  const { root, git } = repository('Aurora');
  const other = editProject({ 'AGENTS.md': '# Atlas' }, 'Atlas');
  writeTree(root, {
    'CLAUDE.md': '@AGENTS.md\n[Old](docs/legado.md)\n',
    'docs/legado.md': 'Old',
    'docs/guia.md': 'Guide',
  });
  git('add', 'CLAUDE.md', 'docs');
  git('commit', '-qm', 'Add links', '--', 'CLAUDE.md', 'docs');
  writeMapMemory(root);
  const close = await openOnly(page, [root, other]);
  try {
    await enableEditing(page, root);
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/');
    await enterProject(page, 'Aurora');
    await showMap(page);
    const comparison = page.locator('.dock-tools [data-tool="changes"]');
    await comparison.click();
    await button(page, 'Salvar leitura de Aurora').click();
    await expect(comparison).not.toHaveAttribute('data-action-hint', /não comparadas/);
    await comparison.click();
    await pickFile(page, join(root, 'docs/guia.md'));
    const area = await startEditing(page, 'guia.md');
    await area.fill('Guide\nNew');
    await button(page, 'Salvar').click();
    await expect(button(page, 'Desfazer')).toBeVisible();
    await pickFile(page, join(root, 'docs/legado.md'));
    await remove(page);
    await button(page, 'Excluir arquivo').click();
    await button(page, 'Revisar no Git').click();
    await page.getByLabel('Mensagem do commit').fill('Update the docs');
    await button(page, 'Criar commit').click();
    await expect(page.locator('.commit-receipt')).toContainText('2 arquivos incluídos');
    await page.keyboard.press('Escape');
    await page.locator('.root-overview', { hasText: 'Aurora' }).first().click();
    await showMap(page);
    if (!(await page.locator('.inspector').isVisible()))
      await runMoreAction(page, 'Mostrar inspetor');
    await page.locator('.dock-tools [data-tool="changes"]').click();
    await expect(page.locator('.changes-git')).toContainText('2 de 2 arquivos');
    const finding = page.locator('.changes-section[aria-label="Observações"] .change-row');
    await expect(finding).toContainText('CLAUDE.md');
    await still(page);
    await screenshot(page, 'map-compare-after-commit');
    await expect(finding).toBeInViewport({ ratio: 0.99, timeout: 1800 });
    await expect(page.locator('.changes-files .change-row')).toHaveCount(2);
    await expect(page.locator('.changes-files .change-row').first()).toBeInViewport({
      ratio: 0.99,
    });
    await button(page, 'Datas').click();
    await expect(page.locator('.changes-origin')).toBeVisible();
    await button(page, 'Datas').click();
    await expect(finding).toBeInViewport({ ratio: 0.99 });
  } finally {
    await close();
  }
});

test('a short desktop keeps Context and the map beside the review and can reopen the inspector from the path', async ({
  page,
}) => {
  const root = editProject(
    { 'CLAUDE.md': '@AGENTS.md\n[Old](old.md)', 'AGENTS.md': 'Guide', 'README.md': 'Read me' },
    'Aurora',
  );
  writeMapMemory(root);
  const close = await openOnly(page, [root]);
  try {
    await page.setViewportSize({ width: 1512, height: 806 });
    await page.goto('/');
    await enterProject(page, 'Aurora');
    await showMap(page);
    await page.locator('.memory-box').getByText('plans.md', { exact: true }).click();
    await expect(page.locator('.inspector .source-code')).toContainText('Plan');
    await page.setViewportSize({ width: 749, height: 396 });
    const explorer = page.locator('.explorer-toggle');
    await explorer.click();
    await expect(explorer).toHaveAttribute('aria-pressed', 'true');
    const more = page.locator('.app-header').getByRole('button', { name: 'Mais', exact: true });
    await more.click();
    await expect(
      page.getByRole('menuitem', { name: 'Recolher explorador', exact: true }),
    ).toBeVisible();
    await page.keyboard.press('Escape');
    const reopen = page.locator('.crumb-inspect');
    await expect(reopen).toBeInViewport({ ratio: 1, timeout: 1600 });
    await expect(reopen).toHaveAccessibleName('Abrir plans.md no inspetor');
    await reopen.hover();
    await expect(page.getByRole('tooltip')).toHaveText('Abrir plans.md no inspetor');
    await screenshot(page, 'inspect-from-path');
    await reopen.click();
    await expect(page.locator('.inspector .source-code')).toContainText('Plan');
    await expect(explorer).toHaveAttribute('aria-pressed', 'false');
    await expect(reopen).toHaveCount(0);
    const audit = page.locator('[data-tool="audit"]');
    await audit.click();
    await expect(page.locator('.main-pane[data-side-review]')).toBeVisible();
    await button(page, 'Contexto de Aurora').click();
    const context = page.locator('.context-view');
    await expect(context).toBeVisible();
    for (const tool of ['audit', 'changes']) {
      const panel = page.locator('.tool-' + tool);
      await expect(panel).toBeVisible();
      await expect.poll(async () => context.evaluate((e) => e.clientHeight)).toBeGreaterThan(275);
      await expect
        .poll(async () => panel.evaluate((e) => e.getBoundingClientRect().left))
        .toBeGreaterThan(390);
      expect(await panel.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
      expect(await context.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
      await screenshot(page, 'side-context-' + tool);
      if (tool === 'audit') await page.locator('[data-tool="changes"]').click();
    }
    await audit.click();
    await showMap(page);
    await expect(page.locator('.main-pane[data-side-review]')).toBeVisible();
  } finally {
    await close();
  }
});

test('a card moving under a stationary pointer never signals a change of focus', async ({
  page,
}) => {
  const root = editProject(
    {
      'CLAUDE.md': '@AGENTS.md\n[Notes](docs/legacy.md)',
      'AGENTS.md': '[Guide](docs/guide.md)',
      'docs/guide.md': 'Guide',
      'docs/legacy.md': 'Legacy',
      'README.md': '[Start](AGENTS.md)',
      '.claude/rules/test.md': 'Rule',
    },
    'Aurora',
  );
  writeMapMemory(root);
  const close = await openOnly(page, [root]);
  try {
    await page.setViewportSize({ width: 1512, height: 806 });
    await page.goto('/');
    await enterProject(page, 'Aurora');
    await showMap(page);
    const plan = page.locator('.memory-box').getByText('plans.md', { exact: true });
    await plan.click();
    const inspector = page.locator('.inspector .source-code');
    await expect(inspector).toContainText('Plan');
    await still(page);
    const moved = page.locator('.item-tile').filter({ hasText: 'CLAUDE.md' }).first();
    const { x, y, width, height } = (await moved.boundingBox())!;
    await page.locator('.inspector-close').click();
    await expect(inspector).toHaveCount(0);
    await still(page);
    await page.mouse.move(x + width / 2, y + height / 2);
    await page
      .locator('.memory-box')
      .getByRole('button', { name: 'Abrir plans.md no inspetor' })
      .press('Enter');
    await expect(inspector).toContainText('Plan');
    await still(page);
    await expect.poll(() => moved.evaluate((el) => el.matches(':hover'))).toBe(true);
    await expect(moved.locator('.card-focus-cue')).toBeHidden({ timeout: 1500 });
    await expect(page.locator('.react-flow__edge.lit')).toHaveCount(0);
    await screenshot(page, 'pointer-after-reflow');
    await page.mouse.move(x + width / 2 + 2, y + height / 2);
    await expect(moved.locator('.card-focus-cue')).toBeVisible();
    await expect(page.locator('.react-flow__edge.lit').first()).toBeVisible();
  } finally {
    await close();
  }
});

test('split memory reader stays open through Git review, theme switch and a round trip to full width', async ({
  page,
}) => {
  const { root } = repository();
  writeMapMemory(root);
  const close = await openOnly(page, [root]);
  try {
    const split = { width: 749, height: 396 };
    const wide = { width: 1512, height: 806 };
    await page.setViewportSize(split);
    await page.goto('/');
    await enterProject(page, 'demo-git');
    await showMap(page);
    const card = page.locator('.memory-box');
    await expect(card).toBeVisible();
    if (!(await card.getByText('plans.md', { exact: true }).isVisible()))
      await card.locator('.memory-heading').click();
    await card.getByText('plans.md', { exact: true }).click();
    const reader = page.locator('.inspector .source-code');
    await expect(reader).toContainText('Plan');
    await button(page, 'Commit no Git em demo-git').click();
    await button(page, 'Ver mudanças de README.md').click();
    await button(page, 'Voltar ao commit').click();
    await page.getByRole('dialog').getByRole('button', { name: 'Cancelar' }).click();
    await runMoreAction(page, 'Ativar tema claro');
    await still(page);
    await expect(reader).toContainText('Plan');
    await screenshot(page, 'memory-after-review');
    await page.setViewportSize(wide);
    await expect(page.locator('.explorer')).toBeVisible();
    await expect(reader).toContainText('Plan');
    await page.setViewportSize(split);
    await still(page);
    await expect(reader).toContainText('Plan', { timeout: 1600 });
    await screenshot(page, 'memory-after-resize');
    await page.setViewportSize(wide);
    await expect(page.locator('.explorer')).toBeVisible();
    await page.locator('.inspector-close').click();
    await expect(reader).toBeHidden();
    await page.setViewportSize(split);
    await still(page);
    await expect(reader).toBeHidden();
  } finally {
    await close();
  }
});

test('the explorer compares relations across files and a memory still opens at its text', async ({
  page,
}) => {
  const { root } = repository();
  writeFileSync(join(root, 'AGENTS.md'), '[Old](old.md)');
  writeMapMemory(root);
  const close = await openOnly(page, [root]);
  try {
    await page.setViewportSize({ width: 1512, height: 806 });
    await page.goto('/');
    await enterProject(page, 'demo-git');
    await pickFile(page, join(root, 'AGENTS.md'));
    const relations = page.getByRole('tab', { name: 'Relações', exact: true });
    await relations.click();
    await expect(page.locator('.relation-row').first()).toContainText('old.md');
    await page.locator('.tree-item', { hasText: 'old.md' }).click();
    await expect(page.locator('.inspector h2')).toHaveText('old.md');
    await expect(relations).toHaveAttribute('aria-selected', 'true', { timeout: 1200 });
    await expect(page.locator('.relation-row').first()).toContainText('AGENTS.md');
    await screenshot(page, 'compare-file-relations');
    await page.locator('.linked-root .linked-name').click();
    await page.locator('.linked-root .tree-item', { hasText: 'plans.md' }).click();
    await expect(page.locator('.inspector .source-code')).toContainText('Plan');
  } finally {
    await close();
  }
});

test('Context flags broken references at their source and opens the diagnosis without leaving Context', async ({
  page,
}) => {
  const root = editProject(
    {
      'CLAUDE.md': '@AGENTS.md\n[Old](old.md)',
      'AGENTS.md': 'Guide',
      'README.md': 'Ordinary file',
    },
    'Aurora',
  );
  const close = await openOnly(page, [root]);
  try {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/');
    await enterProject(page, 'Aurora');
    await button(page, 'Contexto de Aurora').click();
    const context = page.locator('.context-view');
    await expect(context.locator('.context-name', { hasText: 'CLAUDE.md' })).toBeVisible();
    const marker = context.locator('.observation-marker');
    await expect(marker).toHaveAccessibleName(/1 problema.*referência ausente/i, { timeout: 1500 });
    await expect(marker).toHaveText('1');
    await marker.click();
    await expect(page.locator('.inspector h2')).toHaveText('CLAUDE.md');
    await expect(page.locator('.inspector .observations-popover')).toContainText(
      'Referência ausente',
    );
    await expect(context).toBeVisible();
    await screenshot(page, 'context-broken-reference');
    await page.setViewportSize({ width: 749, height: 396 });
    await still(page);
    await expect(marker).toBeInViewport({ ratio: 1 });
    await screenshot(page, 'context-broken-split');
    writeFileSync(join(root, 'old.md'), 'Back');
    await button(page, 'Reler projetos').click();
    await expect(marker).toHaveCount(0);
    await expect(context.locator('.context-name', { hasText: 'CLAUDE.md' })).toBeVisible();
  } finally {
    await close();
  }
});

test('project inspector shows the root contents in Context and opens the selected entry', async ({
  page,
}) => {
  const root = editProject(
    { 'CLAUDE.md': '[Guide](docs/guide.md)', 'docs/guide.md': 'Guide' },
    'Aurora',
  );
  const close = await openOnly(page, [root]);
  try {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/');
    await enterProject(page, 'Aurora');
    await button(page, 'Contexto de Aurora').click();
    await runMoreAction(page, 'Mostrar inspetor');
    const folder = page.locator('.directory-overview');
    await expect(folder.locator('h2')).toHaveText('Aurora');
    await expect(folder.locator('.folder-rows h3')).toHaveText('Arquivos e pastas · 2', {
      timeout: 1500,
    });
    await screenshot(page, 'project-in-context');
    await folder.getByRole('button', { name: 'Abrir CLAUDE.md' }).click();
    await expect(page.locator('.inspector .source-code')).toContainText('Guide');
    await expect(page.locator('.context-view')).toBeVisible();
  } finally {
    await close();
  }
});

test('a file card advertises focus before activation and keeps its inspector after cancelling Git and changing theme', async ({
  page,
}) => {
  const { root } = repository();
  const close = await openOnly(page, [root]);
  try {
    await page.setViewportSize({ width: 749, height: 396 });
    await page.goto('/');
    await enterProject(page, 'demo-git');
    await showMap(page);
    const card = page.locator('.item-tile').filter({ hasText: 'AGENTS.md' }).first();
    await card.hover();
    await expect(card.locator('.card-focus-cue')).toBeVisible({ timeout: 1500 });
    await expect(card).toHaveAttribute('title', /Focar no mapa.*Mapa da pasta/);
    await screenshot(page, 'file-focus-cue');
    await card.click();
    await expect(page.locator('.map-file-focus')).toContainText('AGENTS.md');
    if (!(await page.locator('.inspector').isVisible()))
      await page.locator('.file-tile.focused .tile-inspect').click();
    const heading = page.locator('.inspector h2');
    await expect(heading).toHaveText('AGENTS.md');
    await button(page, 'Commit no Git em demo-git').click();
    await page.getByRole('dialog').getByRole('button', { name: 'Cancelar' }).click();
    await expect(heading).toHaveText('AGENTS.md');
    await runMoreAction(page, 'Ativar tema claro');
    await expect(heading).toHaveText('AGENTS.md');
    await screenshot(page, 'preserved-theme');
  } finally {
    await close();
  }
});

test('in a split window the empty context sections share a column with the scope note', async ({
  page,
}) => {
  const root = editProject({ 'AGENTS.md': '# Atlas\n' }, 'Atlas');
  const close = await openOnly(page, [root]);
  try {
    await page.setViewportSize({ width: 749, height: 396 });
    await page.goto('/');
    await enterProject(page, 'Atlas');
    await page.locator('.structure-row').getByRole('button', { name: 'AGENTS.md' }).click();
    await button(page, 'Contexto de Atlas').click();
    await expect(page.locator('.inspector .source-code')).toBeVisible();
    await page.getByRole('tab', { name: 'Claude Code' }).click();
    const empty = page.locator('.context-section.is-empty .context-total');
    await expect(empty).toHaveCount(4);
    const x = await empty.evaluateAll((items) =>
      items.map((item) => Math.round(item.getBoundingClientRect().x)),
    );
    expect(new Set(x).size).toBe(1);
    await expect(page.locator('.context-bar .help-hint')).toBeInViewport({ ratio: 1 });
    await screenshot(page, 'compact-context');
  } finally {
    await close();
  }
});

test('a short Git review distinguishes the list from the selection and labels the changed line', async ({
  page,
}) => {
  const { root, git } = repository();
  writeFileSync(join(root, 'file.md'), 'First\nSecond\nThird\n');
  git('add', 'file.md');
  git('commit', '--only', '-m', 'Base', 'file.md');
  writeFileSync(join(root, 'file.md'), 'First\nSecond\nThird\nFourth\n');
  const close = await openOnly(page, [root]);
  try {
    await enableEditing(page, root);
    await page.setViewportSize({ width: 749, height: 396 });
    await page.goto('/');
    await enterProject(page, 'demo-git');
    await button(page, 'Commit no Git em demo-git').click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.locator('.commit-scope-summary')).toHaveText('2 alterações no projeto', {
      timeout: 1500,
    });
    await button(page, 'Ver mudanças de file.md').click();
    await expect(dialog.locator('.diff-line .diff-number')).toHaveText(['2', '3', '4']);
    await expect(dialog.locator('.diff-range')).toHaveAccessibleName('Alteração · linha 4');
    await screenshot(page, 'git-context-lines');
    await button(page, 'Voltar ao commit').click();
    await page.keyboard.press('Escape');
    writeFileSync(join(root, 'file.md'), 'First\nSecond\nThird\n');
    await button(page, 'Commit no Git em demo-git').click();
    await expect(dialog.locator('.commit-scope-summary')).toHaveText('1 alteração no projeto');
    const list = dialog.locator('.commit-files');
    await expect(list.locator('.commit-row')).toHaveCount(1);
    expect(
      await list.evaluate((el) => el.clientHeight - el.children[0].clientHeight),
    ).toBeLessThanOrEqual(3);
    await screenshot(page, 'git-one-row');
  } finally {
    await close();
  }
});

test('selecting a lone file stays in its folder until focus is requested', async ({ page }) => {
  const root = editProject({ 'AGENTS.md': 'Guide' }, 'Atlas');
  const close = await openOnly(page, [root]);
  try {
    await page.goto('/');
    await enterProject(page, 'Atlas');
    await showMap(page);
    const folder = page.locator('.folder-map');
    await folder.locator('.file-tile').click();
    await expect(folder.locator('.file-tile.focused')).toBeVisible({ timeout: 1500 });
    if (!(await page.locator('.inspector').isVisible()))
      await folder.getByRole('button', { name: 'Abrir AGENTS.md no inspetor' }).click();
    await expect(page.locator('.inspector .source-code')).toContainText('Guide');
    await expect(folder.locator('.tile-foot')).toContainText('↙ 0 ↗ 0', { timeout: 1700 });
    await screenshot(page, 'single-card-inspection');
    await folder.getByRole('button', { name: 'Focar seleção' }).click();
    await expect(page.locator('.map-file-focus')).toBeVisible();
  } finally {
    await close();
  }
});

test('the sticky project heading clears folder and file rows of different heights', async ({
  page,
}) => {
  const first = editProject(
    {
      '.claude/rules/review.md': 'Review',
      'docs/guide.md': 'Guide',
      'AGENTS.md': 'First',
      'CLAUDE.md': 'Instructions',
      'README.md': 'Read me',
    },
    'Aurora',
  );
  const other = editProject({ 'AGENTS.md': 'Other' }, 'Atlas');
  const close = await openOnly(page, [first, other]);
  try {
    await page.setViewportSize({ width: 749, height: 396 });
    await page.goto('/');
    await enterProject(page, 'Aurora');
    await showMap(page);
    const toggle = page.locator('.explorer-toggle');
    await toggle.click();
    await button(page, 'Expandir pasta docs').click();
    await page.locator('.explorer-scroll').evaluate((tree) => {
      tree.scrollTop = 14;
    });
    await page.locator('.root-overview', { hasText: 'Atlas' }).click();
    if (!(await button(page, 'Recolher pasta docs').isVisible())) await toggle.click();
    await expect(button(page, 'Recolher pasta docs')).toBeVisible();
    const selected = page.locator('.root-overview[aria-current]');
    await expect(selected).toBeInViewport({ ratio: 1 });
    const title = page.locator('.tree-root[data-root-header="' + first + '"]');
    const clipped = await title.evaluate((header) => {
      const edge = header.getBoundingClientRect().bottom;
      return [...header.parentElement!.querySelectorAll('.tree-directory-row, .tree-file-row')]
        .filter((item) => {
          const { top, bottom } = item.getBoundingClientRect();
          return top < edge && bottom > edge;
        })
        .map((item) => item.textContent);
    });
    await screenshot(page, 'switched-project-short');
    const firstFolder = button(page, 'Expandir pasta .claude');
    await expect(firstFolder).toBeInViewport({ ratio: 1, timeout: 1500 });
    expect((await firstFolder.boundingBox())!.y).toBeGreaterThanOrEqual(
      await title.evaluate((item) => item.getBoundingClientRect().bottom),
    );
    expect(clipped).toEqual([]);
    await expect(
      page.locator('.tree-item[title="' + join(other, 'AGENTS.md') + '"]'),
    ).toBeInViewport({ ratio: 1 });
    await toggle.click();
    await toggle.click();
    await expect(selected).toBeInViewport({ ratio: 1 });
    await screenshot(page, 'split-mixed-rows');
  } finally {
    await close();
  }
});

test('opening the explorer in a split window reveals the active project and the selected file', async ({
  page,
}) => {
  const docs = Object.fromEntries(
    Array.from({ length: 18 }, (_, i) => ['file-' + i + '.md', 'Text']),
  );
  const first = editProject({ ...docs, 'AGENTS.md': 'First' }, 'Aurora');
  const other = editProject({ ...docs, 'AGENTS.md': 'Other' }, 'Atlas');
  const close = await openOnly(page, [first, other]);
  try {
    await page.setViewportSize({ width: 749, height: 396 });
    await page.goto('/');
    await enterProject(page, 'Atlas');
    await showMap(page);
    const toggle = page.locator('.explorer-toggle');
    await toggle.click();
    await expect(page.locator('.root-overview[aria-current]')).toBeInViewport({ ratio: 1 });
    await expect(
      page.locator('.tree-item[title="' + join(other, 'AGENTS.md') + '"]'),
    ).toBeInViewport({ ratio: 1 });
    await expect(toggle).toBeFocused();
    await screenshot(page, 'split-active-project');
    const file = page.locator('.tree-item[title="' + join(other, 'file-9.md') + '"]');
    await file.click();
    await expect(file).toHaveAttribute('aria-current', 'true');
    await page.locator('.explorer-scroll').evaluate((el) => {
      el.scrollTop = 0;
    });
    await expect(file).not.toBeInViewport();
    await toggle.click();
    await expect(file).toBeHidden();
    await toggle.click();
    await expect(file).toBeInViewport({ ratio: 1 });
    await expect(file).toHaveAttribute('aria-current', 'true');
    await expect(toggle).toBeFocused();
    const projectName = page.locator('.tree-root[data-root-header="' + other + '"]');
    await expect(projectName).toBeInViewport({ ratio: 1 });
    await expect
      .poll(
        async () =>
          (await projectName.boundingBox())!.y + (await projectName.boundingBox())!.height <=
          (await file.boundingBox())!.y,
      )
      .toBe(true);
    const cut = await projectName.evaluate((title) => {
      const boundary = title.getBoundingClientRect().bottom;
      return [...title.parentElement!.querySelectorAll('.tree-item')].some((item) => {
        const row = item.getBoundingClientRect();
        return row.top < boundary && row.bottom > boundary;
      });
    });
    expect(cut).toBe(false);
    await screenshot(page, 'split-active-file');
  } finally {
    await close();
  }
});

test('a link opened from the deletion notice stays on the folder map and stays marked in the editor', async ({
  page,
}) => {
  const { root, git } = repository();
  const path = join(root, 'AGENTS.md');
  const original = 'Details\n[Old](old.md) and plain old.md\n';
  writeFileSync(path, original);
  git('commit', '-qm', 'Link', '--', 'AGENTS.md');
  const close = await openOnly(page, [root]);
  try {
    await enableEditing(page, root);
    await page.goto('/');
    await enterProject(page, 'demo-git');
    await showMap(page);
    await pickFile(page, join(root, 'old.md'));
    await remove(page);
    await button(page, 'Excluir arquivo').click();
    const folder = page.locator('.folder-map .broken-links');
    await expect(folder).toHaveCount(1);
    await button(page, 'Abrir AGENTS.md na linha 2').click();
    const link = page.locator('.source-code .highlight-line mark.line-target');
    await expect(link).toHaveText('old.md');
    await expect(folder).toHaveCount(1);
    await expect(link).toHaveCSS('text-decoration-style', 'wavy');
    await screenshot(page, 'review-with-folder');
    const area = await startEditing(page, 'AGENTS.md');
    const marked = page.locator('.editor-code .broken-target');
    await expect(marked).toHaveText('old.md');
    await expect(marked).toHaveCSS('text-decoration-style', 'wavy');
    await expect(area).toHaveValue(original);
    await expect(folder).toHaveCount(1);
    await screenshot(page, 'draft-with-missing-link');
    await page.setViewportSize({ width: 749, height: 396 });
    await still(page);
    await expect(page.locator('.inspector')).toBeVisible();
    await expect(marked).toBeInViewport();
    await expect(folder).toBeInViewport({ ratio: 0.99 });
    await expect(page.locator('.folder-map .missing-link .react-flow__edge-path')).toHaveCount(1);
    await runMoreAction(page, 'Ativar tema claro');
    await expect(marked).toHaveCSS('text-decoration-style', 'wavy');
    await screenshot(page, 'draft-with-missing-link-short');
    await area.fill(original.replace('(old.md)', '(README.md)'));
    await expect(marked).toHaveCount(0);
    expect(readFileSync(path, 'utf8')).toBe(original);
  } finally {
    await close();
  }
});

test('editing the missing link from the notice targets its exact line without writing or discarding drafts', async ({
  page,
}) => {
  const content = '# Instructions\n\n[Guide](old.md)\n';
  const root = editProject({ 'AGENTS.md': content, 'old.md': 'Old' });
  const close = await openOnly(page, [root]);
  try {
    await enableEditing(page, root);
    await page.goto('/');
    await enterProject(page);
    await pickFile(page, join(root, 'old.md'));
    await remove(page);
    await button(page, 'Excluir arquivo').click();
    const fix = button(page, 'Editar link');
    await expect(fix).toHaveAccessibleDescription('Editar AGENTS.md na linha 3');
    await fix.click();
    const area = editorText(page, 'AGENTS.md');
    await expect(area).toBeFocused();
    await expect
      .poll(() =>
        area.evaluate((el: HTMLTextAreaElement) =>
          el.value.slice(el.selectionStart, el.selectionEnd),
        ),
      )
      .toBe('old.md');
    await expect(page.locator('.editor-code .broken-target')).toHaveText('old.md');
    await area.press('Backspace');
    await expect(page.locator('.editor-code .broken-target')).toHaveCount(0);
    await expect(fix).toHaveCount(0);
    expect(readFileSync(join(root, 'AGENTS.md'), 'utf8')).toBe(content);
  } finally {
    await close();
  }
});

test('a narrow map frees the workspace on resize and explains why Git is unavailable', async ({
  page,
}) => {
  const root = editProject({ 'AGENTS.md': 'Plain project' }, 'atlas');
  const close = await openOnly(page, [root]);
  try {
    await page.setViewportSize({ width: 760, height: 520 });
    await page.goto('/');
    await enterProject(page, 'atlas');
    await showMap(page);
    const labels = page.locator('#top-view-mode button > span').first();
    await expect(labels).toBeVisible();
    await page.locator('.explorer-toggle').click();
    const tree = page.locator('.tree-root').first();
    await expect(tree).toBeVisible();
    await page.setViewportSize({ width: 420, height: 720 });
    await expect(tree).not.toBeVisible();
    const empty = page.getByText('Um item nesta pasta.');
    await expect(empty).toBeInViewport({ ratio: 1 });
    const noGit = page.locator('.git-unavailable');
    await noGit.hover();
    await expect(noGit.getByRole('tooltip')).toBeInViewport({ ratio: 1 });
    await screenshot(page, 'plain-project-420');
    await page.locator('.explorer-toggle').click();
    await expect(tree).toBeVisible();
    await expect(empty).toBeInViewport({ ratio: 1 });
    await expect
      .poll(() =>
        empty.evaluate((label) => {
          const area = label.closest('.map-area')!.getBoundingClientRect();
          const text = label.getBoundingClientRect();
          const firstCard = label
            .closest('.map-area')!
            .querySelector('.item-tile')!
            .getBoundingClientRect();
          return text.left >= area.left && text.right <= area.right && text.bottom < firstCard.top;
        }),
      )
      .toBe(true);
    await screenshot(page, 'plain-project-explorer-420');
  } finally {
    await close();
  }
});

test('closing the inspector on one map still opens the first file of a different project', async ({
  page,
}) => {
  const first = editProject({ 'AGENTS.md': 'First instructions' }, 'aurora');
  const second = editProject({ 'AGENTS.md': 'Second instructions' }, 'atlas');
  const close = await openOnly(page, [first, second]);
  const choose = (root: string) =>
    page.locator('button.tree-item[title="' + join(root, 'AGENTS.md') + '"]').click();
  const text = page.locator('.inspector .source-code');
  try {
    await page.goto('/');
    await enterProject(page, 'aurora');
    await showMap(page);
    await pickFile(page, join(first, 'AGENTS.md'));
    await expect(text).toContainText('First instructions');
    await page.locator('.inspector-close').click();
    await expect(text).toBeHidden();
    await page.locator('.root-overview', { hasText: 'atlas' }).click();
    await showMap(page);
    await expect(text).toBeHidden();
    await choose(second);
    await expect(text).toContainText('Second instructions');
    await expect(
      page.locator('.map-workspace .file-tile').filter({ hasText: 'AGENTS.md' }),
    ).toBeInViewport({ ratio: 0.99 });
    await still(page);
    await screenshot(page, 'other-project-reader');
    await page.locator('.inspector-close').click();
    await expect(text).toBeHidden();
    await choose(first);
    await expect(text).toContainText('First instructions');
  } finally {
    await close();
  }
});

test('after automatic folding, one tree click restores the reader without overriding a manual close', async ({
  page,
}) => {
  const root = editProject({
    'AGENTS.md': '[Old](old.md)\n[Guide](guide.md)\n',
    'old.md': 'Legacy',
    'guide.md': 'Next steps',
  });
  const close = await openOnly(page, [root]);
  const inspector = page.locator('.inspector');
  const choose = (name: string) =>
    page.locator('button.tree-item[title="' + join(root, name) + '"]').click();
  try {
    await enableEditing(page, root);
    await page.goto('/');
    await enterProject(page);
    await pickFile(page, join(root, 'old.md'));
    await showMap(page);
    await remove(page);
    await button(page, 'Excluir arquivo').click();
    await expect(page.locator('.action-notice')).toBeVisible();
    await expect(inspector).toBeHidden();
    await choose('guide.md');
    await expect(inspector.locator('.source-code')).toContainText('Next steps');
    await page.setViewportSize({ width: 760, height: 540 });
    await still(page);
    await expect(inspector.locator('.source-code')).toContainText('Next steps');
    await page.locator('.explorer-toggle').click();
    await choose('AGENTS.md');
    await expect(inspector.locator('.source-code')).toContainText('old.md');
    await screenshot(page, 'auto-resume-small');
    await page.locator('.explorer-toggle').click();
    await choose('guide.md');
    await expect(inspector.locator('.source-code')).toContainText('Next steps');
    await page.locator('.inspector-close').click();
    await expect(inspector).toBeHidden();
    await page.locator('.explorer-toggle').click();
    await choose('AGENTS.md');
    await expect(page.locator('.tree-item.selected')).toContainText('AGENTS.md');
    await expect(inspector).toBeHidden();
    await choose('AGENTS.md');
    await expect(inspector.locator('.source-code')).toContainText('old.md');
  } finally {
    await close();
  }
});

for (const changed of [false, true]) {
  test(
    'immediate Reopen restores file focus and checks Git suggestions ' +
      (changed ? 'after outside edits' : 'against the saved files'),
    async ({ page }) => {
      const { root, git } = repository();
      const other = editProject({ 'AGENTS.md': 'Second\n' }, 'second');
      writeTree(root, { 'CLAUDE.md': '# Instructions\n[Legacy](old.md)\n' });
      const close = await openOnly(page, [root, other]);
      try {
        await enableEditing(page, root);
        await page.setViewportSize({ width: 1512, height: 806 });
        await page.goto('/');
        await enterProject(page, 'demo-git');
        await showMap(page);
        const guide = join(root, 'AGENTS.md');
        await pickFile(page, guide);
        const editor = await startEditing(page, 'AGENTS.md');
        await editor.fill('Updated\n');
        const dirty = page.locator('.explorer .tree-item .draft-dot, .inspector h2 .draft-dot');
        await expect(dirty).toHaveCount(2);
        await expect(page.locator('.inspector h2')).toHaveAccessibleDescription(
          'Rascunho não salvo nesta janela',
        );
        await screenshot(page, 'draft-markers');
        await button(page, 'Ver mudanças').click();
        await button(page, 'Salvar').click();
        await expect(dirty).toHaveCount(0);
        await pickFile(page, join(root, 'old.md'));
        await remove(page);
        await button(page, 'Excluir arquivo').click();
        await button(page, 'Abrir CLAUDE.md na linha 2').click();
        await expect(page.locator('.inspector .highlight-line')).toContainText('old.md');
        await expect(button(page, 'Revisar no Git')).toBeVisible();
        await still(page);
        await expect(page.locator('.folder-map .broken-links')).toBeVisible();
        await screenshot(page, 'review-after-jump');
        await button(page, 'Focar seleção').click();
        await expect(page.locator('.map-file-focus')).toContainText('CLAUDE.md');
        await button(page, 'Fechar demo-git').click();
        await expect(page.locator('.root-overview strong')).toHaveText(['second']);
        if (changed) {
          writeFileSync(guide, 'Other edit\n');
          writeFileSync(join(root, 'old.md'), 'Recreated\n');
        }
        await button(page, 'Reabrir').click();
        await expect(page.locator('.root-overview strong')).toHaveText(['demo-git', 'second']);
        await expect(page.locator('.inspector h2')).toHaveText('CLAUDE.md');
        await expect(page.locator('.map-file-focus')).toContainText('CLAUDE.md');
        await screenshot(page, 'restored-focus');
        await button(page, 'Commit no Git em demo-git').click();
        const dialog = page.getByRole('dialog');
        await expect(dialog.getByRole('checkbox', { name: /README.md/ })).not.toBeChecked();
        for (const name of ['AGENTS.md', 'old.md'])
          await expect(dialog.getByRole('checkbox', { name: new RegExp(name) })).toBeChecked({
            checked: !changed,
          });
        await screenshot(page, changed ? 'review-outside' : 'review-restored');
        if (changed) {
          await expect(button(page, 'Criar commit')).toBeDisabled();
          await page.keyboard.press('Escape');
          expect(git('rev-list', '--count', 'HEAD').trim()).toBe('1');
        } else {
          await page.getByLabel('Mensagem do commit').fill('After reopening');
          await button(page, 'Criar commit').click();
          await expect(page.locator('.commit-receipt')).toContainText('After reopening');
          const hash = git('rev-parse', 'HEAD').trim();
          await page.evaluate(() =>
            Object.defineProperty(navigator, 'clipboard', {
              configurable: true,
              value: {
                writeText: async (value: string) => (document.body.dataset.copiedHash = value),
              },
            }),
          );
          await button(page, 'Copiar hash').click();
          await expect(page.locator('body')).toHaveAttribute('data-copied-hash', hash);
          await screenshot(page, 'copied-commit');
          await page.keyboard.press('Escape');
          await pickFile(page, guide);
          await expect(page.locator('.inspector .source-code')).toBeVisible();
          await expect(page.locator('.inspector .marks-added')).toHaveCount(0);
          await expect(button(page, 'Editar')).toBeVisible();
          expect(git('show', '--format=', '--name-only', 'HEAD').trim().split('\n')).toEqual([
            'AGENTS.md',
            'old.md',
          ]);
        }
        expect(git('show', ':README.md')).toBe('Keep staged');
      } finally {
        await close();
      }
    },
  );
}

test('Reopen restores a linked memory only while it is still available to its project', async ({
  page,
}) => {
  const { root } = repository();
  writeMapMemory(root);
  const close = await openOnly(page, [root]);
  try {
    await page.goto('/');
    await enterProject(page);
    await showMap(page);
    const leaf = page.locator('.memory-box').getByText('decisions.md', { exact: true });
    await leaf.click();
    const title = page.locator('.inspector h2');
    await expect(title).toHaveText('decisions.md');
    const path = (await title.getAttribute('title'))!;
    const closeProject = button(page, 'Fechar demo-git');
    await closeProject.click();
    await button(page, 'Reabrir').click();
    await expect(title).toHaveAttribute('title', path);
    await expect(page.locator('.inspector .source-code')).toContainText('Decisions');
    await expect(leaf).toBeVisible();
    await still(page);
    await screenshot(page, 'restored-memory');
    await closeProject.click();
    await expect(button(page, 'Reabrir')).toBeVisible();
    expect(path).toBe(
      join(
        process.env.AAE_UI_RUN_DIR!,
        'home',
        '.claude',
        'projects',
        root.replace(/[^a-zA-Z0-9]/g, '-'),
        'memory',
        'decisions.md',
      ),
    );
    unlinkSync(path);
    await button(page, 'Reabrir').click();
    await expect(page.locator('.memory-box')).toContainText('plans.md');
    await expect(leaf).toHaveCount(0);
    await expect(page.locator('.inspector')).toBeHidden();
    await expect(page.locator('.breadcrumbs [aria-current="location"]')).toHaveText('demo-git');
    await screenshot(page, 'restored-memory-gone');
  } finally {
    await close();
  }
});

test('reopening from the notice restores the comparison order and the new broken reference', async ({
  page,
}) => {
  const root = editProject({ 'CLAUDE.md': '[Legacy](old.md)\n', 'old.md': 'Legacy' }, 'first');
  const other = editProject({ 'AGENTS.md': 'Other' }, 'second');
  const close = await openOnly(page, [root, other]);
  try {
    const headers = await sessionHeaders(page);
    expect((await page.request.post('/api/reference', { headers, data: {} })).ok()).toBe(true);
    await enableEditing(page, root);
    await page.goto('/');
    await enterProject(page, 'first');
    const order = page.locator('.root-overview strong');
    await expect(order).toHaveText(['first', 'second']);
    await button(page, 'Fechar first').click();
    await expect(order).toHaveText(['second']);
    await button(page, 'Reabrir').click();
    await expect(order).toHaveText(['first', 'second']);
    await pickFile(page, join(root, 'old.md'));
    await remove(page);
    await button(page, 'Excluir arquivo').click();
    await expect(page.locator('.action-notice')).toBeVisible();
    const tool = page.locator('[data-tool="changes"]');
    await expect(tool).toHaveAccessibleDescription(/1 arquivo removido · 1 observação nova/);
    await expect(tool).not.toContainText('comparação parcial');
    await tool.click();
    await expect(page.locator('.changes-section[aria-label="Observações"]')).toContainText(
      '1 nova',
    );
    await expect(page.locator('.changes-section[aria-label="Observações"]')).toContainText(
      'CLAUDE.md',
    );
    await screenshot(page, 'reopened-comparison');
  } finally {
    await close();
  }
});

test('the deletion notice opens the precise broken line and identifies the project behind the counts', async ({
  page,
}) => {
  const root = editProject(
    {
      'CLAUDE.md': '# Team\n\nOld docs\n\n[guide](docs/guide.md)\n',
      'docs/guide.md': 'Guide\n',
    },
    'aurora',
  );
  const other = editProject({ 'AGENTS.md': 'Other project\n' }, 'atlas');
  const close = await openOnly(page, [root, other]);
  try {
    await enableEditing(page, root);
    await page.goto('/');
    await enterProject(page, 'aurora');
    await pickFile(page, join(root, 'docs/guide.md'));
    await remove(page);
    await button(page, 'Excluir arquivo').click();
    const jump = button(page, 'Abrir CLAUDE.md na linha 5');
    await expect(jump).toBeVisible();
    const notice = page.locator('.action-notice');
    const bottom = async () => {
      const box = (await notice.boundingBox())!;
      return box.y + box.height;
    };
    const baseline = await bottom();
    for (const view of ['Mapa de aurora', 'Contexto de aurora', 'Estrutura de aurora']) {
      await button(page, view).click();
      await expect.poll(bottom).toBe(baseline);
    }
    await screenshot(page, 'open-link');
    for (const tool of ['audit', 'changes']) {
      const toggle = page.locator('[data-tool="' + tool + '"]');
      await toggle.click();
      await expect(page.locator('.bottom-panel')).toBeVisible();
      await expect(jump).toBeInViewport({ ratio: 1 });
      await toggle.click();
    }
    await jump.click();
    await expect(jump).toBeVisible();
    await expect.poll(bottom).toBe(baseline);
    await page.locator('.inspector-close').click();
    await expect(page.locator('.inspector')).toBeHidden();
    await jump.click();
    await expect(page.locator('.inspector')).toBeVisible();
    await expect(page.locator('.inspector [data-line="5"].highlight-line')).toContainText(
      'docs/guide.md',
    );
    await expect(page.locator('.inspector .file-lines')).toHaveText('5 linhas');
    await expect(page.locator('.inspector [data-line]').last()).toHaveAttribute('data-line', '5');
    await screenshot(page, 'highlight-link');
    await button(page, 'Auditoria').first().click();
    await expect(page.locator('.tool-audit')).toBeVisible();
    await page.locator('.root-overview', { hasText: 'atlas' }).click();
    await expect(page.locator('.tool-audit')).toHaveCount(0);
    await expect(page.locator('.inspector')).not.toBeVisible();
    await expect(page.locator('.tool-scope')).toHaveText('atlas');
    await expect(page.locator('.dock-tools [data-tool] .tool-count')).toHaveCount(0);
    await expect(button(page, 'Auditoria').first()).toHaveAccessibleDescription('atlas');
    await screenshot(page, 'footer-scope');
    for (const width of [800, 600]) {
      await page.setViewportSize({ width, height: 480 });
      await expect(page.locator('.dock-tools [data-tool] .tool-count')).toHaveCount(0);
      const noGit = page.locator('.git-unavailable');
      await expect(noGit).toHaveAccessibleName('Sem Git');
      await expect(noGit).toHaveAccessibleDescription(
        'Nenhum repositório Git encontrado para atlas',
      );
      await noGit.focus();
      await expect(noGit.getByRole('tooltip')).toBeInViewport({ ratio: 1 });
      await noGit.press('Escape');
      await expect(noGit.getByRole('tooltip')).toBeHidden();
      await noGit.click();
      await expect(noGit).toHaveAttribute('aria-expanded', 'true');
      const help = noGit.getByRole('tooltip');
      await expect(help).toContainText('Você pode editar e salvar sem Git.');
      await expect(help).toBeInViewport({ ratio: 1 });
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await screenshot(page, 'no-git-help-' + width);
      await noGit.press('Escape');
      await expect(help).toBeHidden();
      await expect(noGit).toBeFocused();
      await noGit.press('Enter');
      await expect(help).toContainText('Para criar commits');
      await noGit.press('Tab');
      await expect(help).toBeHidden();
    }
    await button(page, 'Auditoria').first().click();
    await expect(page.locator('.tool-audit .tool-panel-close')).toBeInViewport({ ratio: 1 });
    await screenshot(page, 'audit-compact');
    if (!(await page.locator('.tree-root').first().isVisible()))
      await page.locator('.explorer-toggle').click();
    await expect(page.locator('.tree-root').first()).toBeVisible();
    await expect(page.locator('.tool-audit .tool-panel-close')).toBeInViewport({ ratio: 1 });
    await expect(page.locator('.structure-class').first()).toBeVisible();
    await screenshot(page, 'audit-explorer');
    const project = page.getByLabel('Projeto da auditoria');
    await expect(project).toHaveValue(/atlas$/);
    await project.selectOption('');
    await openAllAuditFiles(page);
    await page.locator('.audit-observations .file-observation-open').first().click();
    const shortcut = page.locator('.audit-observations .audit-jump');
    await expect(shortcut).toHaveText('Abrir CLAUDE.md na linha 5');
    await shortcut.click();
    await expect(page.locator('.inspector [data-line="5"].highlight-line')).toContainText(
      'docs/guide.md',
    );
  } finally {
    await close();
  }
});

test('review retries a dropped read and offers recovery when the server is still offline', async ({
  page,
}) => {
  const { root } = repository();
  const close = await openOnly(page, [root]);
  try {
    await enableEditing(page, root);
    await page.goto('/');
    await enterProject(page);
    let reads = 0;
    await page.route('**/api/git/changes', (route) => {
      reads++;
      return reads < 3 ? route.abort('connectionfailed') : route.continue();
    });
    await button(page, 'Commit no Git em demo-git').click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('alert')).toContainText('Não foi possível conectar ao Adhara');
    expect(reads).toBe(2);
    await screenshot(page, 'retry');
    await button(page, 'Tentar de novo').click();
    await expect(dialog.getByRole('checkbox', { name: /README.md/ })).not.toBeChecked();
    expect(reads).toBe(3);
    let previews = 0;
    await page.route('**/api/git/preview', (route) =>
      ++previews === 1 ? route.abort('connectionfailed') : route.continue(),
    );
    await button(page, 'Ver mudanças de README.md').click();
    await expect(dialog.locator('.diff-added')).toContainText('Keep staged');
    expect(previews).toBe(2);
    await expect(dialog.getByRole('alert')).toHaveCount(0);
  } finally {
    await close();
  }
});

test('a lost Git response cannot cause another commit or include an unrelated staged file', async ({
  page,
}) => {
  const { root, git } = repository();
  writeFileSync(join(root, 'AGENTS.md'), 'Ready\n');
  const close = await openOnly(page, [root]);
  try {
    await enableEditing(page, root);
    await page.goto('/');
    await enterProject(page);
    let writes = 0;
    await page.route('**/api/git/commit', async (route) => {
      writes++;
      await route.fetch();
      await route.abort('connectionclosed');
    });
    await button(page, 'Commit no Git em demo-git').click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('checkbox', { name: /AGENTS.md/ }).check();
    await dialog.getByLabel('Mensagem do commit').fill('Review once');
    await button(page, 'Criar commit').click();
    await expect(dialog.getByRole('alert')).toContainText(
      'Confira o histórico antes de tentar de novo',
    );
    await expect(button(page, 'Criar commit')).toBeDisabled();
    await expect(button(page, 'Tentar de novo')).toHaveCount(0);
    await button(page, 'Atualizar alterações').click();
    await expect(dialog.getByRole('checkbox')).toHaveCount(1);
    // A reload recovers the server confirmation even when the commit response never arrived.
    await page.reload();
    await enterProject(page, 'demo-git');
    await button(page, 'Commit no Git em demo-git').click();
    await dialog.locator('.last-commit').click();
    await expect(dialog.locator('.commit-receipt')).toContainText('Review once');
    await expect(dialog.locator('.commit-hash')).toHaveText(git('rev-parse', 'HEAD').trim());
    expect(writes).toBe(1);
    expect(git('rev-list', '--count', 'HEAD').trim()).toBe('2');
    expect(git('show', '--format=', '--name-only', 'HEAD').trim()).toBe('AGENTS.md');
    expect(git('diff', '--cached', '--name-only').trim()).toBe('README.md');
  } finally {
    await close();
  }
});

test('reading a file identifies broken destinations separately from its final newline', async ({
  page,
}) => {
  const line = 'old.md [old.md](old.md) [ok](README.md) [again](old.md)';
  const root = editProject({ 'CLAUDE.md': line + '\n', 'README.md': 'Read me' });
  const close = await openOnly(page, [root]);
  try {
    await page.goto('/');
    await enterProject(page);
    await pickFile(page, join(root, 'CLAUDE.md'));
    const source = page.locator('.inspector .source-code');
    const missing = source.locator('.broken-target');
    await expect(missing).toHaveText(['old.md', 'old.md']);
    await expect(missing.first()).toHaveAttribute('title', 'Referência ausente');
    await expect(source.locator('code')).toHaveJSProperty('textContent', line + '\n');
    await expect(source.locator('mark')).toHaveCount(0);
    for (const theme of ['dark', 'light']) {
      if (theme === 'light') await runMoreAction(page, 'Ativar tema claro');
      await expect(missing.first()).toHaveCSS('text-decoration-style', 'wavy');
      const tone = await source
        .locator('.tone-problem')
        .evaluate((node) => getComputedStyle(node).color);
      await expect(missing.first()).toHaveCSS('text-decoration-color', tone);
      await expect(source.locator('[data-line-end]')).not.toHaveCSS('color', tone);
      await screenshot(page, 'missing-destination-' + theme);
    }
  } finally {
    await close();
  }
});

test('typing on the final blank line offers to restore the ending without saving it prematurely', async ({
  page,
}) => {
  const root = editProject({ 'AGENTS.md': 'A\n' });
  const path = join(root, 'AGENTS.md');
  const close = await openOnly(page, [root]);
  try {
    await enableEditing(page, root);
    await page.goto('/');
    await enterProject(page);
    await pickFile(page, path);
    const marker = page.locator('.source-code [data-line-end]');
    await marker.hover();
    await expect(page.getByRole('tooltip')).toHaveText(
      'O arquivo termina com uma quebra de linha.',
    );
    await expect(marker).toHaveAttribute('data-line-end', 'Quebra de linha no fim');
    await expect(marker).toBeVisible();
    await expect(page.locator('.source-code code')).toHaveJSProperty('textContent', 'A\n');
    await screenshot(page, 'reader-newline');
    const editor = await startEditing(page, 'AGENTS.md');
    await editor.press('Control+End');
    await expect(page.locator('.editor-line-end')).toHaveAttribute(
      'data-hint',
      'Quebra de linha no fim',
    );
    await expect(page.locator('.editor-status')).toContainText(
      'O arquivo termina com uma quebra de linha.',
    );
    await expect(page.locator('.file-lines')).toHaveText('1 linha');
    await expect(page.locator('.editor-gutter .editor-line-end')).toHaveCount(1);
    await expect(page.locator('.editor-gutter > span')).toHaveText(['1', '']);
    await expect(page.locator('.status-cursor')).toHaveAttribute(
      'title',
      /Cursor no fim do arquivo/,
    );
    await expect(page.locator('.status-cursor')).toContainText('Fim do arquivo');
    await screenshot(page, 'ready-to-append');
    await editor.pressSequentially('B');
    await expect(page.locator('.editor-status')).not.toContainText(
      'O arquivo termina com uma quebra de linha.',
    );
    await expect(page.locator('.editor-line-end[data-hint]')).toHaveCount(0);
    const action = button(page, 'Adicionar quebra de linha no fim');
    await expect(action).toBeVisible();
    await expect(editor).toHaveValue('A\nB');
    await button(page, 'Ver mudanças').click();
    await expect(page.locator('.editor-status')).toContainText('+1 −0');
    await expect(page.locator('.marks-added')).toHaveCount(1);
    await expect(page.locator('.marks-removed')).toHaveCount(0);
    const ending = page.locator('.editor-marks .marks-ending');
    await expect(ending).toHaveText('Quebra de linha no fim removida');
    await expect(ending).toBeInViewport({ ratio: 1 });
    await screenshot(page, 'restore-ending');
    await page.setViewportSize({ width: 749, height: 396 });
    await still(page);
    await expect(page.locator('.editor-status')).toContainText('+1 −0');
    await expect(page.locator('.file-lines')).toHaveText('2 linhas');
    await expect(ending).toBeInViewport({ ratio: 1 });
    await screenshot(page, 'split-ending');
    await page.setViewportSize({ width: 1280, height: 720 });
    await expect(page.locator('.file-lines')).toHaveText('2 linhas');
    await action.click();
    await expect(page.locator('.file-lines')).toHaveText('2 linhas');
    await expect(button(page, 'Voltar a editar')).toBeVisible();
    await expect(ending).toHaveCount(0);
    await screenshot(page, 'restore-in-comparison');
    await expect(page.locator('.marks-row .marks-number')).toHaveText(['1', '2']);
    await button(page, 'Voltar a editar').click();
    await expect(editor).toHaveValue('A\nB\n');
    await editor.press('Control+End');
    await editor.press('Enter');
    await editor.pressSequentially('C');
    await editor.press('Enter');
    await expect(page.locator('.editor-gutter [data-hint="Linha em branco"]')).toHaveCount(1);
    await expect(page.locator('.file-lines')).toHaveText('4 linhas');
    await screenshot(page, 'blank-line-editor');
    await button(page, 'Ver mudanças').click();
    await expect(page.locator('.file-lines')).toHaveText('4 linhas');
    await expect(page.locator('.marks-row .marks-number')).toHaveText(['1', '2', '3', '4']);
    await expect(page.locator('.marks-row[data-blank]')).toHaveAttribute(
      'data-blank',
      'Linha em branco',
    );
    await screenshot(page, 'blank-line-diff');
    await button(page, 'Voltar a editar').click();
    await editor.fill('A\nB\n');
    expect(readFileSync(path, 'utf8')).toBe('A\n');
    await button(page, 'Salvar').click();
    await expect.poll(() => readFileSync(path, 'utf8')).toBe('A\nB\n');
    await expect(page.locator('.file-lines')).toHaveText('2 linhas');
    await expect(button(page, 'Desfazer')).toBeVisible();
    await button(page, 'Fechar editor').click();
    await startEditing(page, 'AGENTS.md');
    await button(page, 'Desfazer').click();
    await expect(page.locator('.editor-status')).toContainText('Gravação desfeita');
    await expect(page.locator('.editor-status')).toContainText('Texto anterior restaurado');
    await expect(page.locator('.editor-status')).not.toContainText('+0 −1');
    await expect(button(page, 'Ver mudanças')).toHaveAttribute(
      'title',
      'Mostrar o que foi desfeito',
    );
    await screenshot(page, 'undo-summary');
    await expect(page.locator('.file-lines')).toHaveText('1 linha');
    await button(page, 'Fechar editor').click();
    await expect(page.locator('.file-lines')).toHaveText('1 linha');
    await startEditing(page, 'AGENTS.md');
    await expect(editor).toHaveValue('A\n');
    await expect(page.locator('.editor-status')).not.toContainText('Gravação desfeita');
    await expect(button(page, 'Desfazer')).toHaveCount(0);
    await expect(button(page, 'Ver mudanças')).toHaveAttribute('aria-disabled', 'true');
    await screenshot(page, 'reopened-after-undo');
  } finally {
    await close();
  }
});

function writeMapMemory(root: string) {
  writeTree(
    join(
      process.env.AAE_UI_RUN_DIR!,
      'home',
      '.claude',
      'projects',
      root.replace(/[^A-Za-z0-9]/g, '-'),
      'memory',
    ),
    {
      'MEMORY.md': '[Plan](plans.md)\n[Decisions](decisions.md)',
      'plans.md': 'Plan',
      'decisions.md': '# Decisions for the next release of the guides',
    },
  );
}

test('highlighting a map card keeps the other arrows legible in both themes and clears on exit', async ({
  page,
}) => {
  const root = editProject(
    {
      'AGENTS.md': '[Guide](docs/guide.md)',
      'docs/guide.md': '# Guide',
      'CLAUDE.md': '@AGENTS.md\n[Old](old.md)',
      'README.md': '[Start](AGENTS.md)',
      'loose.md': '# Loose',
    },
    'Aurora',
  );
  writeMapMemory(root);
  const close = await openOnly(page, [root]);
  try {
    await page.goto('/');
    await enterProject(page, 'Aurora');
    await showMap(page);
    const map = page.locator('.folder-map');
    const card = map.getByRole('button', { name: 'CLAUDE.md', exact: true });
    const secondary = map.locator('.react-flow__edge.faded .react-flow__edge-path');
    const highlighted = map.locator('.react-flow__edge.lit .react-flow__edge-path');
    const all = button(page, 'Todos · 5 cartões + memória · 1 ausente');
    await expect(all).toHaveText('Todos · 1 ausente', { useInnerText: true });
    for (const theme of ['dark', 'light']) {
      if (theme === 'light') await runMoreAction(page, 'Ativar tema claro');
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await card.hover();
      await expect(secondary).toHaveCount(2);
      await expect(highlighted).toHaveCount(1);
      await still(page);
      const readArrow = (path: SVGPathElement) => {
        const stroke = getComputedStyle(path);
        const alpha = Number(getComputedStyle(path.closest('.react-flow__edge')!).opacity);
        const paper = getComputedStyle(path.closest('.react-flow')!).backgroundColor;
        const rgb = (color: string) => color.match(/\d+/g)!.slice(0, 3).map(Number);
        const background = rgb(paper);
        const blended = rgb(stroke.stroke).map((v, i) =>
          Math.round(alpha * v + (1 - alpha) * background[i]),
        );
        return {
          paper,
          color: 'rgb(' + blended.join(',') + ')',
          width: parseFloat(stroke.strokeWidth),
        };
      };
      const ordinary = await secondary.first().evaluate(readArrow);
      const active = await highlighted.evaluate(readArrow);
      const ratio = contrast(ordinary.color, ordinary.paper);
      expect(ratio).toBeGreaterThanOrEqual(3);
      expect(contrast(active.color, active.paper)).toBeGreaterThan(ratio);
      expect(active.width).toBeGreaterThan(ordinary.width);
      console.log(
        theme,
        'secondary contrast',
        ratio.toFixed(2),
        'active contrast',
        contrast(active.color, active.paper).toFixed(2),
      );
      await screenshot(page, 'arrow-highlight-' + theme);
      await page.locator('#more-menu-button').hover();
      await expect(secondary).toHaveCount(0);
      await card.focus();
      await expect(secondary).toHaveCount(2);
      await all.focus();
      await expect(secondary).toHaveCount(0);
      await screenshot(page, 'arrow-rest-' + theme);
    }
  } finally {
    await close();
  }
});

test('a deletion keeps the source line, memory and review shortcuts accessible alongside Audit', async ({
  page,
}) => {
  const { root } = repository();
  const other = editProject({ 'AGENTS.md': 'Other' }, 'second');
  writeTree(root, {
    'CLAUDE.md': '@AGENTS.md\n[Legacy](old.md)',
    'AGENTS.md': '[Guide](docs/guide.md)',
    'docs/guide.md': 'Guide',
    'README.md': '[Read](AGENTS.md)',
    '.claude/rules/style.md': 'Style',
  });
  writeMapMemory(root);
  const close = await openOnly(page, [root, other]);
  try {
    await enableEditing(page, root);
    await page.goto('/');
    await enterProject(page, 'demo-git');
    await showMap(page);
    await pickFile(page, join(root, 'old.md'));
    await remove(page);
    await button(page, 'Excluir arquivo').click();
    const notice = page.locator('.action-notice');
    await expect(notice).toContainText('old.md excluído');
    await expect(notice.locator('.open-broken')).toBeFocused();
    await page.setViewportSize({ width: 1512, height: 806 });
    const group = page.locator('.folder-loose-heading');
    await expect(group).toHaveText('1 item sem setas');
    const positions = () =>
      page
        .locator('.folder-map .react-flow__node')
        .evaluateAll((nodes) =>
          nodes
            .filter((node) => node.querySelector('.memory-box,.item-tile,.outside-box'))
            .map((node) => [node.getAttribute('data-id'), (node as HTMLElement).style.transform]),
        );
    // The inspector is still closing after deletion. Wait for the memory
    // column to take its desktop position before comparing the two views.
    await expect(page.locator('.inspector')).toHaveCount(0);
    await still(page);
    await expect
      .poll(() =>
        page.locator('.folder-map').evaluate((map) => {
          const memory = map.querySelector('.memory-box')!.getBoundingClientRect();
          const first = map.querySelector('.item-tile')!.getBoundingClientRect();
          return (
            map.clientWidth > 1000 &&
            memory.right < first.left &&
            Math.abs(memory.top - first.top) < 1
          );
        }),
      )
      .toBe(true);
    await expect.poll(async () => (await positions()).length).toBe(7);
    const before = await positions();
    const audit = page.locator('[data-tool="audit"]');
    await audit.click();
    await expect(page.locator('.tool-audit')).toBeVisible();
    await expect(group).toBeVisible();
    await expect.poll(positions).toEqual(before);
    await screenshot(page, 'stable-map-audit');
    const broken = page.locator('.tool-audit .file-observation-open').first();
    const map = page.locator('.folder-map');
    const review = button(page, 'Revisar no Git');
    for (const [width, height] of [
      [1512, 671],
      [749, 396],
      [820, 510],
      [560, 480],
      [420, 720],
      [390, 640],
      [375, 667],
    ]) {
      await page.setViewportSize({ width, height });
      await expect(audit.locator('svg')).toBeVisible();
      await expect(page.locator('[data-tool="changes"] > svg')).toBeVisible();
      await expect(page.locator('.dock-tools button').last()).toBeInViewport({ ratio: 1 });
      await expect(broken).toBeInViewport({ ratio: 0.99 });
      await expect(map.locator('.memory-heading')).toBeInViewport({ ratio: 0.99 });
      await expect(map.locator('.broken-links')).toBeInViewport({ ratio: 0.99 });
      await expect(button(page, 'Abrir CLAUDE.md na linha 2')).toBeInViewport({ ratio: 1 });
      await expect(review).toBeInViewport({ ratio: 1 });
      if (width === 749) {
        await expect(notice.getByRole('button', { name: 'Editar link' })).toBeInViewport({
          ratio: 1,
        });
        await expect(page.locator('.app-footer .status-editing')).toBeInViewport({ ratio: 1 });
        const cards = map.locator('.memory-box, .item-tile, .outside-box');
        await expect(cards).toHaveCount(7);
        const file = map.getByRole('button', { name: 'CLAUDE.md', exact: true });
        await expect(file).toBeVisible();
        await file.focus();
        await page.keyboard.press('Tab');
        await expect(map.getByRole('button', { name: /diagnóstico/i }).first()).toBeFocused();
        for (const item of await cards.all()) await expect(item).toBeInViewport({ ratio: 0.99 });
      }
      await screenshot(page, 'delete-audit-' + width);
    }
    await review.click();
    await expect(page.getByRole('dialog')).toContainText('old.md');
    await expect(notice).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(button(page, 'Commit no Git em demo-git')).toBeFocused();
    await expect(notice).toHaveCount(0);
    await expect(broken).toBeVisible();
  } finally {
    await close();
  }
});

test('a missing link and the memory stay legible between both desktop side panels', async ({
  page,
}) => {
  const root = editProject(
    {
      'CLAUDE.md': '@AGENTS.md\n[Legacy](docs/legacy.md)',
      'AGENTS.md': '[Read](docs/guide.md)',
      'docs/guide.md': 'Guide',
      'README.md': '[Instructions](AGENTS.md)',
      '.claude/rules/style.md': 'Style',
    },
    'aurora',
  );
  writeMapMemory(root);
  const close = await openOnly(page, [root]);
  try {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/');
    await enterProject(page, 'aurora');
    await showMap(page);
    const map = page.locator('.folder-map');
    await map.locator('.memory-box').getByText('decisions.md', { exact: true }).click();
    await expect(page.locator('.inspector .source-code')).toContainText('Decisions');
    await expect(map.locator('.memory-location')).toBeVisible();
    await expect(map.locator('.canvas-legend summary svg')).toBeVisible();
    await expect(map.getByText('Com setas', { exact: true })).toBeVisible();
    const source = map.locator('.item-tile', { hasText: 'CLAUDE.md' });
    await expect(source.locator('.missing-count svg')).toBeVisible();
    await expect(source.locator('.tile-foot > span:last-child')).toHaveAttribute(
      'title',
      /1 destino ausente/,
    );
    for (const [width, height] of [
      [1280, 720],
      [1030, 670],
    ]) {
      await page.setViewportSize({ width, height });
      await expect(page.locator('.explorer')).toBeVisible();
      await expect(source.locator('.item-facts')).toHaveText('Instruções');
      await expect(source.locator('.item-facts')).toBeVisible();
      await expect(source.locator('.zero-incoming')).toBeVisible();
      await expect
        .poll(() =>
          map.evaluate((el) => {
            const area = el.getBoundingClientRect();
            const tiles = Array.from(
              el.querySelectorAll(
                '.item-tile,.outside-box,.memory-box,.map-controls,.react-flow__edge-path',
              ),
            );
            const labels = Array.from(
              el.querySelectorAll(
                '.item-tile .tile-name strong,.item-tile:has(.missing-count) .item-facts,.memory-modes button',
              ),
            );
            return (
              tiles.every((tile) => {
                const rect = tile.getBoundingClientRect();
                return (
                  rect.left >= area.left && rect.right <= area.right && rect.bottom <= area.bottom
                );
              }) && labels.every((label) => label.scrollWidth <= label.clientWidth + 1)
            );
          }),
        )
        .toBe(true);
      const names = map.locator('.memory-leaf button:first-child > span:first-of-type');
      await expect(names).toHaveCount(3);
      await expect(map.locator('.memory-leaf .memory-title')).toHaveText(
        'Decisions for the next release of the guides',
      );
      const starts = await names.evaluateAll((labels) =>
        labels.map((label) => Math.round(label.getBoundingClientRect().left)),
      );
      expect(new Set(starts).size).toBe(1);
      await screenshot(page, 'memory-sides-' + width);
    }
    await page.setViewportSize({ width: 1280, height: 720 });
    await button(page, 'Expandir pasta docs').click();
    await page.locator('.tree-item', { hasText: 'guide.md' }).click();
    await expect(map.locator('.inspected-child')).toHaveText('guide.md');
    await expect(map.locator('.focus-selection')).toBeInViewport({ ratio: 1 });
    const legend = map.locator('.canvas-legend summary');
    await expect(legend.locator('svg:visible').first()).toBeVisible();
    await expect(map.locator('.map-items button').last()).toHaveText('Com setas', {
      useInnerText: true,
    });
    await screenshot(page, 'toolbar-after-selection');
    for (const width of [1140, 1040, 749]) {
      await page.setViewportSize({ width, height: 396 });
      await still(page);
      await expect(map.locator('.map-items button').last()).toHaveText(/^Com setas/, {
        useInnerText: true,
      });
      const bounds = await map.locator('.map-controls').evaluate((el) => {
        const area = el.closest('.map-area')!.getBoundingClientRect();
        const box = el.getBoundingClientRect();
        return box.left >= area.left && box.right <= area.right;
      });
      expect(bounds).toBe(true);
    }
  } finally {
    await close();
  }
});

test('the folder map fits the memory, loose documents and missing target alongside the explorer', async ({
  page,
}) => {
  const root = editProject(
    {
      'CLAUDE.md': '@AGENTS.md\n[Legacy](docs/legacy.md)',
      'AGENTS.md': '[Read](docs/guide.md)',
      'docs/guide.md': 'Guide',
      'README.md': '[Instructions](AGENTS.md)',
      '.claude/rules/style.md': 'Style',
    },
    'project',
  );
  writeMapMemory(root);
  const close = await openOnly(page, [root]);
  try {
    await page.setViewportSize({ width: 760, height: 520 });
    await page.goto('/');
    await enterProject(page);
    await showMap(page);
    const map = page.locator('.folder-map .react-flow');
    await expect(map.locator('.memory-box')).toBeVisible();
    if (!(await page.locator('.explorer').isVisible()))
      await page.locator('.explorer-toggle').click();
    await expect(page.locator('.tree-root').first()).toBeVisible();
    const cards = map.locator('.memory-box, .item-tile, .outside-box');
    await expect(cards).toHaveCount(7);
    await expect(map.locator('.missing-link .react-flow__edge-path')).toHaveCount(1);
    await expect(
      map
        .locator('.item-tile', { hasText: 'CLAUDE.md' })
        .locator('.missing-count > span:first-child'),
    ).toHaveText('· 1 ausente');
    await expect(
      map.locator('.item-tile', { hasText: 'CLAUDE.md' }).locator('.tile-foot'),
    ).toContainText('↗ 1');
    const checkCards = async () => {
      await expect
        .poll(() =>
          map.evaluate((el) => {
            const area = el.getBoundingClientRect();
            const boxes = Array.from(
              el.querySelectorAll('.memory-box, .item-tile, .outside-box'),
              (node) => node.getBoundingClientRect(),
            );
            return boxes.every(
              (b, i) =>
                b.left >= area.left &&
                b.right <= area.right &&
                b.top >= area.top + 32 &&
                b.bottom <= area.bottom &&
                b.height >= 56 &&
                boxes
                  .slice(i + 1)
                  .every(
                    (c) =>
                      c.top >= b.bottom ||
                      c.bottom <= b.top ||
                      c.left >= b.right ||
                      c.right <= b.left,
                  ),
            );
          }),
        )
        .toBeTruthy();
      await expect
        .poll(() =>
          map
            .locator('.tile-name strong')
            .evaluateAll((names) =>
              names.every((name) => name.scrollWidth <= name.clientWidth + 1),
            ),
        )
        .toBeTruthy();
    };
    await checkCards();
    await screenshot(page, 'map-with-sidebar');
    await page.locator('.explorer-toggle').click();
    await page.setViewportSize({ width: 749, height: 396 });
    await checkCards();
    await page.locator('.explorer-toggle').click();
    await expect(page.locator('.tree-root').first()).toBeVisible();
    await expect
      .poll(() =>
        map.evaluate((el) => {
          const area = el.getBoundingClientRect();
          return Array.from(el.querySelectorAll('.memory-box, .item-tile, .outside-box')).every(
            (card) => {
              const rect = card.getBoundingClientRect();
              return rect.top >= area.top + 40 && rect.bottom <= area.bottom - 8;
            },
          );
        }),
      )
      .toBe(true);
    const preview = map.locator('.memory-preview button');
    await expect(preview).toHaveCount(3, { timeout: 1600 });
    for (const name of ['MEMORY.md', 'plans.md', 'decisions.md']) {
      const file = map.locator('.memory-preview').getByRole('button', { name, exact: true });
      await expect(file).toBeInViewport({ ratio: 1 });
      expect(await file.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    }
    await screenshot(page, 'split-map-space');
    await page.locator('.explorer-toggle').click();
    await map.locator('.item-tile').filter({ hasText: 'CLAUDE.md' }).first().click();
    await expect(page.locator('.breadcrumbs')).toContainText('CLAUDE.md');
    await page.locator('[data-tool="audit"]').click();
    await expect(page.locator('.main-pane[data-side-review]')).toBeVisible();
    await expect(page.locator('.file-tile.missing')).toBeInViewport({ ratio: 0.99 });
    await page.locator('[data-tool="audit"]').click();
    await button(page, 'Estrutura de project').click();
    await showMap(page);
    await expect(map.locator('.item-tile.focused')).toContainText('CLAUDE.md');
    for (const tool of ['audit', 'changes']) {
      const toggle = page.locator('[data-tool="' + tool + '"]');
      await toggle.click();
      await expect(page.locator('.bottom-panel')).toBeInViewport({ ratio: 0.99 });
      await checkCards();
      await screenshot(page, 'desktop-split-' + tool);
      await toggle.click();
    }
    await map.locator('.memory-box').getByText('plans.md', { exact: true }).click();
    await expect(page.locator('.inspector .source-code')).toContainText('Plan');
    await checkCards();
    await expect(map.locator('.memory-subtitle')).toContainText('plans.md');
    const linked = button(page, 'Com setas · 4 + memória');
    await expect(linked).toHaveAttribute(
      'data-action-hint',
      /cartões ligados por setas e a memória automática do projeto/,
    );
    await expect(linked).toHaveText('Com setas', { useInnerText: true });
    await expect(linked).toBeInViewport({ ratio: 1 });
    await expect(page.locator('.map-items')).toBeInViewport({ ratio: 1 });
    const folderToggle = map.locator('.memory-heading');
    await expect(folderToggle).toHaveAttribute('aria-expanded', 'false');
    await expect(folderToggle).toHaveAccessibleDescription(/MEMORY\.md.*decisions\.md.*plans\.md/s);
    await expect(folderToggle).toHaveAttribute('title', /decisions\.md/);
    await folderToggle.click();
    await expect(folderToggle).toHaveAttribute('aria-expanded', 'true');
    await map.locator('.memory-leaf').getByText('decisions.md', { exact: true }).click();
    await expect(map.locator('.memory-subtitle')).toContainText('decisions.md');
    const crumb = page.locator('.breadcrumbs [aria-current="location"]');
    await expect(crumb).toHaveAccessibleName('decisions.md');
    for (const part of [page.locator('.breadcrumb-root'), crumb.locator('.crumb-file > span')]) {
      await expect
        .poll(() => part.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
        .toBe(true);
    }
    await checkCards();
    await page.locator('[data-tool="changes"]').click();
    await expect(page.locator('.bottom-panel')).toBeVisible();
    await checkCards();
    await screenshot(page, 'split-memory-after-opening-file');
    await page.locator('[data-tool="changes"]').click();
    if (!(await page.locator('.inspector').isVisible()))
      await runMoreAction(page, 'Mostrar inspetor');
    await page.locator('.inspector-close').click();
    await page.locator('.explorer-toggle').click();
    await page.setViewportSize({ width: 1280, height: 720 });
    await runMoreAction(page, 'Mostrar inspetor');
    await expect(page.locator('.inspector')).toBeVisible();
    await page.locator('[data-tool="changes"]').click();
    await expect(page.locator('.bottom-panel')).toBeVisible();
    await checkCards();
    await screenshot(page, 'map-two-panels');
    await page.locator('[data-tool="changes"]').click();
    await page.locator('.inspector-close').click();
    await page.locator('.explorer-toggle').click();
    await expect(page.locator('.explorer')).toBeHidden();
    await page.setViewportSize({ width: 800, height: 560 });
    for (const key of ['changes', 'audit']) {
      const tool = page.locator(`[data-tool="${key}"]`);
      await tool.click();
      await expect(page.locator('.bottom-panel')).toBeVisible();
      await expect(map.locator('.memory-box')).toContainText('plans.md');
      await checkCards();
      await screenshot(page, 'map-above-' + key);
      await tool.click();
      await expect(page.locator('.bottom-panel')).toBeHidden();
      await checkCards();
    }
    for (const [width, height] of [
      [720, 480],
      [600, 480],
      [560, 480],
      [420, 720],
    ]) {
      await page.setViewportSize({ width, height });
      await checkCards();
      const audit = page.locator('[data-tool="audit"]');
      await audit.click();
      await expect(page.locator('.bottom-panel')).toBeVisible();
      await checkCards();
      await expect(map.locator('.memory-box .memory-files')).toBeVisible();
      await screenshot(page, 'audit-map-' + width);
      await audit.click();
    }
    await page.setViewportSize({ width: 390, height: 640 });
    const heading = map.locator('.memory-heading');
    const audit = page.locator('[data-tool="audit"]');
    await expect(heading).toHaveAttribute('aria-expanded', 'true');
    await audit.click();
    await expect(heading).toHaveAttribute('aria-expanded', 'false');
    await checkCards();
    await screenshot(page, 'audit-map-390');
    await audit.click();
    await expect(heading).toHaveAttribute('aria-expanded', 'true');
    await audit.click();
    await heading.click();
    await expect(map.locator('.memory-files')).toBeVisible();
    await audit.click();
    await page.setViewportSize({ width: 640, height: 480 });
    await checkCards();
    await screenshot(page, 'map-640');
    const all = button(page, 'Todos · 5 cartões + memória · 1 ausente');
    await expect(all).toHaveAttribute('data-action-hint', /memória automática aparece à parte/);
    await expect(all).toHaveAttribute('aria-pressed', 'true');
    await expect(all.locator('.map-missing-total')).toBeVisible();
    await button(page, 'Com setas · 4 + memória').click();
    await expect(cards).toHaveCount(6);
    await all.click();
    await expect(cards).toHaveCount(7);
    await map.locator('.memory-box').getByText('plans.md', { exact: true }).click();
    await expect(page.locator('.inspector .source-code')).toContainText('Plan');
    await checkCards();
    await screenshot(page, 'map-640-reader');
    await page.locator('[data-tool="changes"]').click();
    await expect(page.locator('.bottom-panel')).toBeVisible();
    await expect(page.locator('.inspector')).toBeHidden();
    await checkCards();
    await screenshot(page, 'map-640-comparison');
    await map.locator('.memory-box').getByText('decisions.md', { exact: true }).click();
    await expect(page.locator('.inspector .source-code')).toContainText('Decisions');
    await expect(page.locator('.bottom-panel')).toBeHidden();
    await page.locator('.inspector-close').click();
    await page.setViewportSize({ width: 560, height: 480 });
    await checkCards();
    if (!(await page.locator('.explorer').isVisible()))
      await page.locator('.explorer-toggle').click();
    await expect(page.locator('.tree-root').first()).toBeVisible();
    await checkCards();
    const filter = page.locator('.class-observed');
    await expect(filter).toHaveAccessibleName(/^Com observações · /);
    await expect(filter.locator('svg')).toBeVisible();
    await expect(filter.locator('.observed-label')).toBeHidden();
    const broken = map.locator('.item-tile', { hasText: 'CLAUDE.md' });
    await expect(broken.locator('.missing-count svg')).toBeVisible();
    await expect(broken.locator('.missing-count > [aria-hidden]')).toHaveText('1');
    await expect(broken.locator('.tile-foot > span:last-child')).toHaveAttribute(
      'aria-label',
      /aponta para 1 arquivo · 1 destino ausente/,
    );
    await expect(map.locator('.broken-links bdi')).toHaveText('docs/legacy.md');
    await expect(broken.locator('.item-facts')).toHaveText('Instruções');
    expect(
      await broken.locator('.item-facts').evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBe(true);
    await screenshot(page, 'map-with-sidebar-narrow');
    await button(page, 'Enquadrar mapa').click();
    await page.evaluate(() =>
      Promise.all(document.getAnimations().map((animation) => animation.finished)),
    );
    await checkCards();
    const tile = map.locator('.react-flow__node-file', { hasText: 'CLAUDE.md' });
    await expect(map.locator('.react-flow__node-file', { hasText: 'AGENTS.md' })).toHaveRole(
      'button',
    );
    await expect(
      map.locator('.react-flow__node-file').filter({ hasText: 'README.md' }),
    ).toHaveAccessibleName('README.md');
    await expect(tile).toHaveRole('group');
    await expect(tile).toHaveAccessibleName('CLAUDE.md');
    const selectFile = tile.getByRole('button', { name: 'CLAUDE.md', exact: true });
    await expect(selectFile).toHaveAttribute('aria-keyshortcuts', 'Enter Space');
    await expect(tile.getByRole('button', { name: /diagnóstico/i })).toBeVisible();
    await expect(map.locator('[role="button"] button')).toHaveCount(0);
    await selectFile.focus();
    await selectFile.press('Space');
    await expect(page.locator('.breadcrumbs [aria-current="location"]')).toHaveText('CLAUDE.md');
  } finally {
    await close();
  }
});

test('a draft in another project never borrows the active project name, even with identical filenames', async ({
  page,
}) => {
  const { root } = repository('Aurora');
  const other = editProject({ 'AGENTS.md': '# Atlas\n' }, 'Atlas');
  const close = await openOnly(page, [root, other]);
  try {
    await enableEditing(page, root);
    await enableEditing(page, other);
    await page.setViewportSize({ width: 1512, height: 806 });
    await page.goto('/');
    await enterProject(page, 'Atlas');
    const name = 'AGENTS.md';
    const file = (project: string) =>
      page.locator('.tree-item[title="' + join(project, name) + '"]');
    await file(other).click();
    await (await startEditing(page, name)).fill('# Atlas draft\n');
    await file(root).click();
    await expect(page.locator('.inspector .source-code')).toContainText('Initial');
    const bar = page.locator('.app-footer');
    const pending = bar.locator('.status-unsaved');
    await expect(pending).toHaveText('1 não salvo em Atlas', { timeout: 1600 });
    await expect(bar.locator('.status-editing')).toHaveText('Edição ligada: 2 projetos');
    await screenshot(page, 'draft-other-project');
    await bar.locator('.status-editing').click();
    for (const project of ['Aurora', 'Atlas'])
      await expect(
        page.getByRole('menuitem', { name: 'Desligar edição em ' + project }),
      ).toBeVisible();
    await page.keyboard.press('Escape');
    await pending.click();
    const dialog = page.getByRole('dialog', { name: 'Documentos não salvos' });
    const atlas = dialog.getByRole('listitem', { name: 'Atlas/AGENTS.md' });
    await expect(atlas.locator('strong')).toHaveText('Atlas/AGENTS.md');
    await atlas.getByRole('button', { name: 'Descartar' }).click();
    const confirm = page.getByRole('dialog', { name: /Descartar o texto não salvo/ });
    await expect(confirm).toContainText('Atlas/AGENTS.md');
    await expect(confirm.getByRole('button', { name: 'Cancelar' })).toBeFocused();
    await screenshot(page, 'draft-discard-project');
    await page.keyboard.press('Escape');
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await (await startEditing(page, name)).fill('# Aurora draft\n');
    await expect(pending).toHaveText('2 não salvos em 2 projetos');
    await page.setViewportSize({ width: 749, height: 396 });
    await expect(pending).toBeInViewport({ ratio: 1 });
    await pending.click();
    const aurora = dialog.getByRole('listitem', { name: 'Aurora/AGENTS.md' });
    await expect(aurora.locator('strong')).toHaveText('Aurora/AGENTS.md');
    await expect(atlas.getByRole('button', { name: 'Salvar' })).toHaveAccessibleDescription(
      'Atlas/AGENTS.md',
    );
    await screenshot(page, 'draft-both-projects');
    await atlas.getByRole('button', { name: 'Salvar' }).click();
    await expect(atlas).toHaveCount(0);
    await expect(aurora).toBeVisible();
    expect(readFileSync(join(other, name), 'utf8')).toBe('# Atlas draft\n');
    expect(readFileSync(join(root, name), 'utf8')).toBe('Initial\n');
    await aurora.getByRole('button', { name: 'Descartar' }).click();
    await expect(confirm).toContainText('Aurora/AGENTS.md');
    await confirm.getByRole('button', { name: 'Descartar' }).click();
    await expect(dialog.locator('.pending-item')).toHaveCount(0);
    await expect(bar).not.toContainText('não salvo');
    expect(readFileSync(join(root, name), 'utf8')).toBe('Initial\n');
    expect(readFileSync(join(other, name), 'utf8')).toBe('# Atlas draft\n');
  } finally {
    await close();
  }
});

test('a Git deletion identifies the removed file and distinguishes an edit to an empty document', async ({
  page,
}) => {
  const { root, git } = repository();
  writeFileSync(join(root, 'old.md'), 'One\nTwo\nThree\n');
  git('commit', '--only', '-m', 'Three lines', 'old.md');
  unlinkSync(join(root, 'old.md'));
  writeFileSync(join(root, 'AGENTS.md'), '');
  const close = await openOnly(page, [root]);
  try {
    await page.setViewportSize({ width: 749, height: 396 });
    await page.goto('/');
    await enterProject(page, 'demo-git');
    await button(page, 'Commit no Git em demo-git').click();
    const range = page.locator('.diff-range');
    await button(page, 'Ver mudanças de old.md').click();
    await expect(range).toHaveAccessibleName('Arquivo excluído · 3 linhas', { timeout: 1600 });
    await expect(range).toContainText('Arquivo excluído · 3 linhas');
    await screenshot(page, 'git-deleted-lines');
    await button(page, 'Voltar ao commit').click();
    await button(page, 'Ver mudanças de AGENTS.md').click();
    await expect(range).toHaveAccessibleName('Alteração · linha 1');
  } finally {
    await close();
  }
});

test('widening after a visit to the split explorer restores the document and the three view labels fit', async ({
  page,
}) => {
  const root = editProject(
    { 'CLAUDE.md': '# Aurora\n[Guide](docs/guia.md)', 'docs/guia.md': 'Guide' },
    'Aurora',
  );
  const close = await openOnly(page, [root]);
  try {
    await page.setViewportSize({ width: 749, height: 396 });
    await page.goto('/');
    await enterProject(page, 'Aurora');
    await showMap(page);
    const view = page.locator('#top-view-mode');
    const source = page.locator('.inspector .source-code');
    const more = page.locator('#more-menu-button');
    await page.locator('.item-tile').filter({ hasText: 'CLAUDE.md' }).first().click();
    if (!(await source.isVisible()) && (await page.locator('.tile-inspect').isVisible()))
      await page.locator('.tile-inspect').click();
    await expect(source).toContainText('Guide');
    await page.locator('.explorer-toggle').click();
    await expect(page.locator('.explorer')).toBeVisible();
    await expect(source).toBeHidden();
    await page.setViewportSize({ width: 1280, height: 720 });
    await still(page);
    await expect(source).toContainText('Guide', { timeout: 1800 });
    await expect(page.locator('.explorer')).toBeVisible();
    await screenshot(page, 'wide-after-explorer');
    for (const width of [900, 800, 756, 749, 740]) {
      await page.setViewportSize({ width, height: 396 });
      await still(page);
      await expect(view.locator('button > span:visible')).toHaveText([
        'Estrutura',
        'Mapa',
        'Contexto',
      ]);
      await expect(more).toHaveAccessibleName('Mais');
      await expect(more.locator('svg')).toBeVisible();
      await expect(more).toBeInViewport({ ratio: 1 });
      const filename = page.locator('.breadcrumbs .crumb-file > span');
      await expect
        .poll(() => filename.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
        .toBe(true);
      await expect(page.locator('.app-header')).toContainText('CLAUDE.md');
      expect(
        await page.locator('.app-header').evaluate((el) => el.scrollWidth - el.clientWidth),
      ).toBe(0);
      if (width === 749) await screenshot(page, 'named-split-views');
    }
  } finally {
    await close();
  }
});

test('a short split keeps the selected file and a draft open on the first resize', async ({
  page,
}) => {
  const root = editProject({ 'AGENTS.md': '# Atlas\n' }, 'Atlas');
  const close = await openOnly(page, [root]);
  try {
    await enableEditing(page, root);
    const large = { width: 1280, height: 720 };
    const small = { width: 749, height: 396 };
    await page.setViewportSize(large);
    await page.goto('/');
    await enterProject(page, 'Atlas');
    await pickFile(page, join(root, 'AGENTS.md'));
    const source = page.locator('.inspector .source-code');
    await expect(source).toContainText('# Atlas');
    await page.setViewportSize(small);
    await still(page);
    await expect(source).toBeInViewport({ ratio: 0.99, timeout: 1600 });
    await expect(page.locator('.explorer')).toBeHidden();
    await screenshot(page, 'short-split-reader');
    await page.setViewportSize(large);
    const area = await startEditing(page, 'AGENTS.md');
    await area.fill('# Atlas\nDraft\n');
    await area.press('Control+Home');
    await page.setViewportSize(small);
    await still(page);
    await expect(area).toBeFocused();
    await expect(area).toHaveValue('# Atlas\nDraft\n');
    expect(await area.evaluate((el: HTMLTextAreaElement) => el.selectionStart)).toBe(0);
    expect(readFileSync(join(root, 'AGENTS.md'), 'utf8')).toBe('# Atlas\n');
    await screenshot(page, 'short-split-edit');
  } finally {
    await close();
  }
});

test('undo reports restored text without reverse counts outside the comparison', async ({
  page,
}) => {
  const root = editProject({ 'AGENTS.md': '# Atlas\n' }, 'Atlas');
  const close = await openOnly(page, [root]);
  try {
    await enableEditing(page, root);
    await page.goto('/');
    await enterProject(page, 'Atlas');
    await pickFile(page, join(root, 'AGENTS.md'));
    const area = await startEditing(page, 'AGENTS.md');
    await area.fill('# Atlas\nTest\n');
    await button(page, 'Salvar').click();
    await expect(page.locator('.editor-status')).toContainText('+1 −0');
    await button(page, 'Desfazer').click();
    await expect(area).toHaveValue('# Atlas\n');
    const status = page.locator('.editor-status-text');
    await expect(status).toContainText('Texto anterior restaurado');
    await expect(status).not.toContainText('−1', { timeout: 1000 });
    await button(page, 'Ver mudanças').click();
    await expect(status).toContainText('+0 −1');
    await expect(page.locator('.marks-removed')).toContainText('Test');
    await button(page, 'Voltar a editar').click();
    await page.setViewportSize({ width: 749, height: 396 });
    await still(page);
    await expect(status).toContainText('Texto anterior restaurado');
    await expect(status).not.toContainText('−1');
    expect(readFileSync(join(root, 'AGENTS.md'), 'utf8')).toBe('# Atlas\n');
    await screenshot(page, 'short-split-undo');
  } finally {
    await close();
  }
});

test('a tall split desktop keeps the file in view on the first resize from full width', async ({
  page,
}) => {
  const root = editProject(
    { 'CLAUDE.md': '[Guide](docs/guia.md)', 'docs/guia.md': 'Guide' },
    'Aurora',
  );
  writeMapMemory(root);
  const close = await openOnly(page, [root]);
  try {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/');
    await enterProject(page, 'Aurora');
    await pickFile(page, join(root, 'CLAUDE.md'));
    await showMap(page);
    const reader = page.locator('.inspector .source-code');
    await expect(reader).toContainText('Guide');
    await page.setViewportSize({ width: 756, height: 806 });
    await still(page);
    await expect(reader).toContainText('Guide', { timeout: 1600 });
    await expect(page.locator('.explorer')).toBeHidden();
    await expect(page.locator('.folder-map')).toBeVisible();
    await screenshot(page, 'reader-first-split');
    await page.locator('.inspector-close').click();
    await expect(reader).toBeHidden();
    await page.setViewportSize({ width: 1280, height: 720 });
    await still(page);
    await expect(reader).toBeHidden();
  } finally {
    await close();
  }
});

test('split desktop keeps the project count on Home and the line count beside an unsaved instruction', async ({
  page,
}) => {
  const { root } = repository();
  const other = editProject({ 'AGENTS.md': '# Atlas\n' }, 'Atlas');
  const close = await openOnly(page, [root, other]);
  try {
    await enableEditing(page, root);
    await enableEditing(page, other);
    await page.setViewportSize({ width: 749, height: 396 });
    await page.goto('/');
    const status = page.locator('.status-editing');
    await expect(status).toHaveText('Edição ligada: 2 projetos');
    await expect(status).toBeInViewport({ ratio: 1 });
    await screenshot(page, 'home-permissions-749');
    await enterProject(page, 'Atlas');
    await showMap(page);
    await page.locator('.folder-map .item-tile').getByText('AGENTS.md', { exact: true }).click();
    if (!(await page.locator('.inspector').isVisible()))
      await page.locator('.tile-inspect').click();
    const area = await startEditing(page, 'AGENTS.md');
    await area.fill('# Atlas\nTeste.');
    await expect(status).toContainText('1 não salvo');
    await expect(button(page, 'Descartar…')).toBeVisible();
    const meta = page.locator('.inspector-meta');
    await expect(meta).toContainText('2 linhas');
    await expect.poll(() => meta.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    await screenshot(page, 'instruction-draft-749');
  } finally {
    await close();
  }
});

test('switching between identically named documents keeps the project and inspector clear on small screens', async ({
  page,
}) => {
  const { root } = repository();
  const other = editProject({ 'AGENTS.md': '# Atlas\n' }, 'Atlas');
  const close = await openOnly(page, [root, other]);
  try {
    await enableEditing(page, other);
    await page.goto('/');
    await enterProject(page, 'demo-git');
    await pickFile(page, join(root, 'AGENTS.md'));
    await showMap(page);
    await page.locator('#projects-menu-button').click();
    await page.locator('#projects-menu').getByRole('menuitem', { name: 'Atlas' }).click();
    await expect(page.locator('.inspector')).not.toBeVisible();
    await page.locator('#top-view-mode button').nth(2).click();
    const detected = page.getByRole('tab', { name: 'Convenção do AGENTS.md' });
    await expect(detected).toHaveAccessibleDescription(/AGENTS.md encontrado neste projeto/);
    await expect(detected).toHaveAttribute('aria-selected', 'true');
    await page.getByRole('tab', { name: 'Claude Code', exact: true }).click();
    await expect(page.locator('.context-instructions')).toContainText(
      'O Claude Code usa o AGENTS.md porque',
    );
    await screenshot(page, 'context-instructions');
    await showMap(page);
    await page.locator('.folder-map .item-tile').getByText('AGENTS.md', { exact: true }).click();
    await expect(page.locator('.inspector .source-code')).toContainText('Atlas');
    for (const width of [760, 480, 430, 390]) {
      await page.setViewportSize({ width, height: 640 });
      const crumbs = page.locator('.breadcrumbs .breadcrumb-segments button');
      await expect(crumbs.first()).toHaveText('Atlas');
      await expect(crumbs.last()).toHaveText('AGENTS.md');
      for (const item of [crumbs.first(), crumbs.last(), page.locator('.status-editing-name')]) {
        await expect(item).toBeVisible();
        await expect
          .poll(() => item.evaluate((node) => node.scrollWidth <= node.clientWidth + 1))
          .toBeTruthy();
      }
      await expect(page.locator('.status-editing-name')).toHaveText('Atlas');
      await expect.poll(() => page.evaluate(() => document.body.scrollWidth)).toBe(width);
      const tile = page.locator('.react-flow__node-file .file-tile.focused');
      await expect(tile).toBeInViewport({ ratio: 1 });
      if (width >= 430 && width < 540)
        await expect(page.locator('#top-view-mode button > span').first()).toBeVisible();
      await screenshot(page, 'same-name-' + width);
      if (width === 760 || width === 480) {
        if (width === 760) {
          await expect(page.locator('.inspector .source-code')).toContainText('Atlas');
          await page.locator('.inspector-close').click();
        }
        await page.locator('.tile-inspect').click();
        await expect(page.locator('.inspector .file-lines')).toHaveText('1 linha');
        await expect(page.locator('.inspector .type-label')).toHaveText('Instruções');
        await screenshot(page, 'atlas-inspector-' + width);
        await page.locator('.inspector-close').click();
        await expect(page.locator('.inspector')).not.toBeVisible();
      }
    }
    await page.locator('#projects-menu-button').click();
    await page.locator('#projects-menu').getByRole('menuitem', { name: 'demo-git' }).click();
    await expect(page.locator('.breadcrumbs .breadcrumb-root')).toHaveText('demo-git');
    await expect(page.locator('.status-editing-name')).toHaveCount(0);
  } finally {
    await close();
  }
});

test('the Git tour names the visible tools and leaves the linked memory clear, then a saved diff identifies its baseline', async ({
  page,
}) => {
  const { root } = repository();
  const memory = join(
    process.env.AAE_UI_RUN_DIR!,
    'home',
    '.claude',
    'projects',
    root.replace(/[^A-Za-z0-9]/g, '-'),
    'memory',
  );
  writeTree(memory, { 'MEMORY.md': '# Decisions' });
  const close = await openOnly(page, [root]);
  try {
    await enableEditing(page, root);
    await page.addInitScript(() => localStorage.removeItem('aae-tour'));
    await page.goto('/');
    await enterProject(page);
    const tour = page.locator('.tour-card');
    await expect(tour).toBeVisible();
    for (const [width, height] of [
      [1280, 720],
      [749, 396],
      [1512, 806],
    ]) {
      await page.setViewportSize({ width, height });
      await expect
        .poll(() =>
          tour.evaluate((card) => {
            const rows = document
              .querySelector('.structure-view .structure-root')!
              .getBoundingClientRect();
            const box = card.getBoundingClientRect();
            return box.top >= rows.bottom && box.bottom <= innerHeight;
          }),
        )
        .toBe(true);
      if (width === 1280) {
        const heading = page.locator('.structure-view .structure-heading').last();
        expect(
          await heading.evaluate(
            (el) =>
              el.closest('.structure-view')!.getBoundingClientRect().right -
              el.getBoundingClientRect().right,
          ),
        ).toBeGreaterThanOrEqual(16);
      }
      await screenshot(page, 'first-tour-' + width);
    }
    await tour.getByRole('button', { name: 'Switch to English' }).click();
    await expect(tour.locator('#tour-text')).toContainText('Structure');
    await screenshot(page, 'tour-language');
    await tour.getByRole('button', { name: 'Mudar para português' }).click();
    await expect(tour.locator('#tour-text')).toContainText('Estrutura');
    await tour.locator('button.primary').click();
    await expect(tour).toContainText('Comparar leituras');
    await expect(tour).toContainText('arquivos', { timeout: 1600 });
    await expect(tour).toContainText('leitura salva', { timeout: 1600 });
    await expect(tour).toContainText('Git');
    const linked = page.locator('.linked-roots');
    await expect(linked).toBeVisible();
    const side = (await linked.boundingBox())!;
    await expect
      .poll(async () => (await tour.boundingBox())!.x)
      .toBeGreaterThanOrEqual(side.x + side.width);
    await screenshot(page, 'git-tour');
    await page.keyboard.press('Escape');
    await pickFile(page, join(root, 'AGENTS.md'));
    const text = await startEditing(page, 'AGENTS.md');
    await text.fill('Revised\n');
    await button(page, 'Ver mudanças').click();
    await page.keyboard.press('Control+s');
    await expect(page.locator('.inspector .editor-status').first()).toContainText(
      'Comparando com a versão anterior',
    );
    await expect(page.locator('.editor-marks')).toBeVisible();
    await screenshot(page, 'saved-comparison');
  } finally {
    await close();
  }
});

test('reloading preserves the selected tool, and reopening audit shows the problems counted in the bar', async ({
  page,
}) => {
  const root = editProject({ 'AGENTS.md': '[Missing](missing.md)', 'other.md': 'Other' });
  const close = await openOnly(page, [root]);
  try {
    await page.goto('/');
    await enterProject(page);
    const audit = page.locator('.dock-tools [data-tool="audit"]');
    const changes = page.locator('.dock-tools [data-tool="changes"]');
    const problems = page.getByRole('tab', { name: /^Problemas/ });
    await audit.click();
    await expect(problems).toHaveAttribute('aria-selected', 'true');
    await page.getByRole('tab', { name: /^Informativos/ }).click();
    await audit.click();
    await audit.click();
    await expect(problems).toHaveAttribute('aria-selected', 'true');
    await page.reload();
    await expect(audit).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('.tool-trace')).toHaveCount(0);
    await expect(problems).toHaveAttribute('aria-selected', 'true');
    await screenshot(page, 'audit-restored');
    await changes.click();
    await page.reload();
    await expect(changes).toHaveAttribute('aria-expanded', 'true');
    await changes.click();
    await page.reload();
    await expect(page.locator('.bottom-panel')).toHaveCount(0);
  } finally {
    await close();
  }
});

test('the comparison mentions Git only when its scope includes a repository', async ({ page }) => {
  const { root } = repository();
  const other = editProject({ 'AGENTS.md': 'Other' }, 'plain');
  const close = await openOnly(page, [root, other]);
  try {
    await page.goto('/');
    await enterProject(page, 'plain');
    writeFileSync(join(other, 'AGENTS.md'), 'Updated');
    writeFileSync(join(root, 'AGENTS.md'), 'Updated in Git');
    await button(page, 'Reler projetos').click();
    await page.locator('[data-tool="changes"]').click();
    const panel = page.locator('.tool-changes');
    await expect(panel).toContainText('plain/AGENTS.md');
    await expect(panel).not.toContainText('demo-git/AGENTS.md');
    await expect(panel.locator('.changes-git')).toHaveCount(0);
    await page.getByLabel('Projetos nesta comparação').selectOption('all');
    await expect(panel).toContainText('demo-git/AGENTS.md');
    await expect(panel.locator('.changes-git')).toBeVisible();
  } finally {
    await close();
  }
});

test('the open Audit follows the project across Home and history without resetting an explicit selection in place', async ({
  page,
}) => {
  const root = editProject({ 'AGENTS.md': '[Missing](gone.md)' }, 'source');
  const clean = editProject({ 'AGENTS.md': '# Clean' }, 'other');
  const close = await openOnly(page, [root, clean]);
  try {
    await page.goto('/');
    await enterProject(page, 'source');
    await page.locator('[data-tool="audit"]').click();
    const scope = page.getByLabel('Projeto da auditoria');
    await expect(scope).toHaveValue(root);
    await expect(page.locator('.tool-audit')).toContainText('gone.md');
    await button(page, 'Início').click();
    await expect(scope.locator('option:checked')).toHaveText('Todos os projetos');
    await button(page, 'Mostrar o projeto other').click();
    await expect(scope).toHaveValue(clean);
    await expect(page.locator('.audit-empty')).toHaveText('Nenhuma observação em other.');
    await expect(page.locator('.tool-audit')).not.toContainText('gone.md');
    await screenshot(page, 'audit-after-home');
    await scope.selectOption(root);
    await expect(page.locator('.tool-audit')).toContainText('gone.md');
    await page.keyboard.press('Alt+ArrowLeft');
    await expect(scope.locator('option:checked')).toHaveText('Todos os projetos');
    await page.keyboard.press('Alt+ArrowLeft');
    await expect(scope).toHaveValue(root);
    await page.keyboard.press('Alt+ArrowRight');
    await page.keyboard.press('Alt+ArrowRight');
    await expect(scope).toHaveValue(clean);
  } finally {
    await close();
  }
});

test('the bottom bar counts each project separately and Home combines both without changing the saved scan', async ({
  page,
}) => {
  const one = editProject({ 'AGENTS.md': '# One\n[Missing](gone.md)\n' }, 'first');
  const two = editProject(
    { 'AGENTS.md': '# Two\n[Missing](absent.md)\n[Second](older.md)\n', 'guide.md': 'Before' },
    'second',
  );
  const close = await openOnly(page, [one, two]);
  const audit = page.locator('[data-tool="audit"] .dock-count');
  const changes = page.locator('[data-tool="changes"] .dock-count');
  try {
    await page.goto('/');
    await enterProject(page, 'first');
    const tool = page.locator('[data-tool="changes"]');
    await expect(tool).toHaveAttribute('data-action-hint', /não comparadas/);
    await page.locator('.root-overview', { hasText: 'second' }).click();
    await expect(tool).not.toHaveAttribute('data-action-hint', /não comparadas/);
    await page.locator('.root-overview', { hasText: 'first' }).click();
    await tool.click();
    await button(page, 'Salvar leitura de first').click();
    await expect(page.locator('.changes-context')).toHaveCount(0);
    await tool.click();
    writeFileSync(join(one, 'AGENTS.md'), '# One changed\n[Missing](gone.md)\n');
    writeFileSync(
      join(two, 'AGENTS.md'),
      '# Two changed\n[Missing](absent.md)\n[Second](older.md)\n',
    );
    writeFileSync(join(two, 'guide.md'), 'After');
    await button(page, 'Reler projetos').click();
    await expect(changes).toHaveText('1');
    await expect(audit).toHaveText('1');
    await page.locator('.root-overview', { hasText: 'second' }).click();
    await expect(changes).toHaveText('2');
    await expect(audit).toHaveText('2');
    await page.locator('[data-tool="changes"]').click();
    await expect(page.locator('.changes-scope option:checked')).toHaveText('Só second');
    await expect(page.locator('.changes-content')).not.toContainText('first/AGENTS.md');
    await expect(page.locator('.changes-section[aria-label="Arquivos"] .change-row')).toHaveCount(
      2,
    );
    await page.getByLabel('Projetos nesta comparação').selectOption('all');
    await expect(page.locator('.changes-scope option:checked')).toHaveText('Todos os projetos');
    await expect(page.locator('.changes-content')).toContainText('first/AGENTS.md');
    await expect(page.locator('.changes-content')).toContainText('second/guide.md');
    await expect(button(page, 'Salvar leitura de todos')).toBeEnabled();
    await expect(page.locator('.changes-origin')).toHaveText('leituras automáticas e manuais');
    await expect(page.locator('.changes-roots')).toContainText(/first: [^·]+\(manual\)/);
    await expect(page.locator('.changes-roots')).toContainText(/second: [^·]+\(automática\)/);
    await screenshot(page, 'mixed-scan-origins');
    await page.getByLabel('Projetos nesta comparação').selectOption('current');
    await screenshot(page, 'scoped-comparison');
    await button(page, 'Salvar leitura de second').click();
    await expect(page.locator('.changes-empty')).toContainText('Nenhuma alteração');
    await expect(button(page, 'Salvar leitura de second')).toBeDisabled();
    await page.getByLabel('Projetos nesta comparação').selectOption('all');
    await expect(page.locator('.changes-content')).toContainText('first/AGENTS.md');
    await expect(page.locator('.changes-content')).not.toContainText('second/guide.md');
    await screenshot(page, 'remaining-comparison');
    await button(page, 'Início').click();
    await expect(changes).toHaveText('1');
    await expect(audit).toHaveText('3');
  } finally {
    await close();
  }
});

test('a discard decision stays open across a desktop resize and cancel keeps the draft', async ({
  page,
}) => {
  const root = editProject({ 'guide.md': 'Saved guide' });
  const path = join(root, 'guide.md');
  const close = await openOnly(page, [root]);
  try {
    await enableEditing(page, root);
    await page.goto('/');
    await enterProject(page);
    await pickFile(page, path);
    const area = await startEditing(page, 'guide.md');
    await area.fill('Unfinished');
    await button(page, 'Descartar…').click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    for (const [width, height] of [
      [749, 396],
      [1280, 720],
      [749, 396],
    ]) {
      await page.setViewportSize({ width, height });
      await still(page);
      await expect(dialog).toBeInViewport({ ratio: 1 });
      await expect(button(page, 'Cancelar')).toBeFocused();
    }
    await screenshot(page, 'discard-resized');
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    if (!(await area.isVisible()))
      await page.locator('main .structure-open').filter({ hasText: 'guide.md' }).first().click();
    await expect(area).toHaveValue('Unfinished');
    expect(readFileSync(path, 'utf8')).toBe('Saved guide');
  } finally {
    await close();
  }
});

test('discard in the open editor confirms first and returns to the saved text without writing', async ({
  page,
}) => {
  const root = editProject({ 'guide.md': 'Saved guide' });
  const path = join(root, 'guide.md');
  const close = await openOnly(page, [root]);
  try {
    await enableEditing(page, root);
    await page.goto('/');
    await enterProject(page);
    await pickFile(page, path);
    const area = await startEditing(page, 'guide.md');
    const discard = button(page, 'Descartar…');
    await expect(discard).toHaveCount(0);
    await area.fill('Unfinished');
    await expect(discard).toBeVisible();
    await screenshot(page, 'draft-editing');
    await discard.click();
    await expect(button(page, 'Cancelar')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(discard).toBeFocused();
    await expect(area).toHaveValue('Unfinished');
    await button(page, 'Ver mudanças').click();
    await discard.click();
    await button(page, 'Descartar').click();
    await expect(page.locator('.inspector .source-code')).toContainText('Saved guide');
    await expect(page.locator('.draft-dot')).toHaveCount(0);
    await expect(button(page, 'Editar')).toBeFocused();
    expect(readFileSync(path, 'utf8')).toBe('Saved guide');
  } finally {
    await close();
  }
});

test('closing a dirty editor keeps its draft visible with resume and confirmed discard, without writing', async ({
  page,
}) => {
  const { root, git } = repository();
  const path = join(root, 'AGENTS.md');
  const close = await openOnly(page, [root]);
  try {
    await enableEditing(page, root);
    await page.goto('/');
    await enterProject(page, 'demo-git');
    await pickFile(page, path);
    const saved = readFileSync(path, 'utf8');
    const typed = saved + 'New note';
    const area = await startEditing(page, 'AGENTS.md');
    await area.fill(typed);
    await button(page, 'Fechar editor').click();
    const banner = page.locator('.draft-actions');
    await expect(banner).toContainText('Rascunho não salvo nesta janela');
    await expect(page.locator('.inspector .source-code')).not.toContainText('New note');
    await screenshot(page, 'draft-closed');
    await button(page, 'Retomar').click();
    await expect(area).toHaveValue(typed);
    await expect(banner).toHaveCount(0);
    await button(page, 'Fechar editor').click();
    await pickFile(page, join(root, 'README.md'));
    await expect(banner).toHaveCount(0);
    await pickFile(page, path);
    await expect(banner).toBeVisible();
    await page.setViewportSize({ width: 760, height: 560 });
    await still(page);
    await expect(banner).toBeVisible();
    await page.locator('.inspector-close').click();
    await expect(page.locator('.inspector')).toBeHidden();
    await page.locator('main .structure-open').filter({ hasText: 'AGENTS.md' }).first().click();
    const discard = button(page, 'Descartar…');
    await expect(discard).toBeInViewport({ ratio: 1 });
    await expect(button(page, 'Retomar')).toBeInViewport({ ratio: 1 });
    await screenshot(page, 'draft-compact');
    await discard.click();
    await expect(button(page, 'Cancelar')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(discard).toBeFocused();
    await button(page, 'Retomar').click();
    await expect(area).toHaveValue(typed);
    await button(page, 'Fechar editor').click();
    await discard.click();
    await screenshot(page, 'draft-discard');
    await button(page, 'Descartar').click();
    await expect(banner).toHaveCount(0);
    await expect(page.locator('.status-bar')).not.toContainText('não salvo');
    await expect(await startEditing(page, 'AGENTS.md')).toHaveValue(saved);
    expect(readFileSync(path, 'utf8')).toBe(saved);
    expect(git('status', '--short')).toBe('M  README.md\n');
  } finally {
    await close();
  }
});

test('in a narrow window Home opens the next project without a leftover folder inspector', async ({
  page,
}) => {
  const first = editProject({ 'AGENTS.md': 'First' }, 'first');
  const second = editProject({ 'AGENTS.md': 'Second' }, 'second');
  const close = await openOnly(page, [first, second]);
  try {
    await page.setViewportSize({ width: 760, height: 560 });
    await page.goto('/');
    await enterProject(page, 'first');
    const file = page.locator('main .structure-open').filter({ hasText: 'AGENTS.md' }).first();
    await file.click();
    await expect(page.locator('.inspector .source-code')).toContainText('First');
    await button(page, 'Início').click();
    await enterProject(page, 'second');
    await expect(page.locator('.inspector')).toHaveCount(0);
    await expect(file).toBeInViewport({ ratio: 1 });
    await screenshot(page, 'plain-project-760');
    await file.click();
    await expect(page.locator('.inspector .source-code')).toContainText('Second');
  } finally {
    await close();
  }
});

test('Edit from a tree menu checks the chosen project and preserves another draft', async ({
  page,
}) => {
  const first = editProject({ 'AGENTS.md': '# First\n' }, 'Aurora');
  const second = editProject({ 'AGENTS.md': '# Other\n', 'notes.md': '# Notes\n' }, 'Atlas');
  const close = await openOnly(page, [first, second]);
  const fromTree = async (name: string) => {
    const group = page.locator('.root-section').filter({ hasText: name });
    await group.getByRole('button', { name: 'Ações do arquivo AGENTS.md', exact: true }).click();
    const menu = page.getByRole('menu', { name: 'Ações do arquivo AGENTS.md' });
    const edit = menu.getByRole('menuitem', { name: 'Editar', exact: true });
    await expect(edit).toBeInViewport({ ratio: 1, timeout: 1600 });
    if (name === 'Atlas') await screenshot(page, 'tree-edit-short');
    await edit.click();
  };
  try {
    await page.goto('/');
    await enterProject(page, 'Aurora');
    await fromTree('Aurora');
    await expect(page.getByRole('dialog')).toContainText('Permitir edição em Aurora?');
    await button(page, 'Cancelar').click();
    await expect(page.locator('.editor-text')).toHaveCount(0);
    await fromTree('Aurora');
    await button(page, 'Permitir edição').click();
    const area = page.locator('.editor-text');
    await expect(area).toHaveValue('# First\n');
    await area.fill('Draft');
    await page.setViewportSize({ width: 749, height: 396 });
    await page.locator('.explorer-toggle').click();
    await fromTree('Atlas');
    await expect(page.getByRole('dialog')).toContainText('Permitir edição em Atlas?');
    await button(page, 'Permitir edição').click();
    await expect(area).toHaveValue('# Other\n');
    await expect(area).toBeFocused();
    await area.fill('New text');
    await area.press('Control+s');
    await expect.poll(() => readFileSync(join(second, 'AGENTS.md'), 'utf8')).toBe('New text');
    await page.locator('.explorer-toggle').click();
    await fromTree('Aurora');
    await expect(area).toHaveValue('Draft');
    expect(readFileSync(join(first, 'AGENTS.md'), 'utf8')).toBe('# First\n');
    await screenshot(page, 'tree-edit-return');
  } finally {
    await close();
  }
});

for (const [width, height] of [
  [1512, 806],
  [749, 396],
]) {
  test(
    'the tree restores the project map when switching from another project at ' + width,
    async ({ page }) => {
      const root = editProject(
        {
          'CLAUDE.md': '@AGENTS.md\n[Legacy](docs/legacy.md)',
          'AGENTS.md': '[Read](docs/guide.md)',
          'docs/guide.md': 'Guide from Aurora',
          'README.md': '[Instructions](AGENTS.md)',
          '.claude/rules/style.md': 'Style',
        },
        'Aurora',
      );
      const other = editProject({ 'AGENTS.md': 'Atlas instructions' }, 'Atlas');
      writeMapMemory(root);
      const close = await openOnly(page, [root, other]);
      const reveal = async () => {
        if (!(await page.locator('.explorer').isVisible()))
          await page.locator('.explorer-toggle').click();
        await expect(page.locator('.tree-root').first()).toBeVisible();
      };
      try {
        await page.setViewportSize({ width, height });
        await page.goto('/');
        await enterProject(page, 'Aurora');
        await showMap(page);
        await reveal();
        await page.locator('.root-overview', { hasText: 'Atlas' }).click();
        await showMap(page);
        await reveal();
        const guide = page.locator('.tree-item', { hasText: 'guide.md' });
        if (!(await guide.isVisible())) await button(page, 'Expandir pasta docs').click();
        await guide.click();
        await expect(page.locator('.inspector .source-code')).toContainText('Guide from Aurora');
        const map = page.locator('.folder-map');
        await expect(map.locator('.item-tile.focused .inspected-child')).toHaveText('guide.md', {
          timeout: 1800,
        });
        await still(page);
        for (const tile of await map.locator('.memory-box, .item-tile, .outside-box').all())
          await expect(tile).toBeInViewport({ ratio: 0.99 });
        await screenshot(page, 'return-to-project-' + width);
        if (width === 749) {
          const preview = map.locator('.memory-preview');
          await preview.getByRole('button', { name: 'decisions.md' }).press('Enter');
          await expect(page.locator('.inspector .source-code')).toContainText(
            'Decisions for the next release',
          );
          await expect(map.locator('.memory-subtitle')).toContainText('decisions.md');
          await screenshot(page, 'open-compact-memory');
        } else {
          await button(page, 'Focar seleção').click();
          await expect(page.locator('.map-file-focus')).toContainText('guide.md');
        }
      } finally {
        await close();
      }
    },
  );
}

test('the explorer searches scanned headings and opens the matching external memory in place', async ({
  page,
}) => {
  const root = editProject(
    { 'CLAUDE.md': '# Project', 'docs/intro.md': '# Decisões técnicas\nKeep data local.' },
    'Aurora',
  );
  writeMapMemory(root);
  const close = await openOnly(page, [root]);
  try {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/');
    await enterProject(page, 'Aurora');
    await showMap(page);
    await page.keyboard.press('Control+k');
    const search = page.locator('#workspace-search');
    const hits = page.locator('.search-results button');
    await search.fill('DECISOES TECNICAS');
    await expect(hits).toHaveCount(1, { timeout: 1600 });
    await expect(hits).toContainText('Decisões técnicas');
    await expect(hits).toContainText('docs/intro.md');
    await search.fill('next release');
    await expect(hits).toHaveCount(1);
    await expect(hits).toContainText('decisions.md');
    await expect(hits).toContainText('Decisions for the next release');
    const origin = hits.locator('.search-origin');
    await expect(origin).toHaveText('Memória do Claude Code · Aurora');
    expect(await origin.evaluate((node) => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
    await screenshot(page, 'search-memory-heading');
    await hits.press('Enter');
    await expect(page.locator('.inspector .source-code')).toContainText(
      'Decisions for the next release',
    );
    await expect(page.locator('.memory-box')).toBeVisible();
    await screenshot(page, 'search-memory-selected');
    await page.setViewportSize({ width: 749, height: 396 });
    await expect(page.locator('.inspector')).toBeVisible();
    const labels = page.locator('.breadcrumb-root, .crumb-file > span');
    await expect(labels).toHaveCount(2);
    expect(
      await labels.evaluateAll((nodes) => nodes.every((n) => n.scrollWidth <= n.clientWidth + 1)),
    ).toBe(true);
    await screenshot(page, 'selected-memory-split');
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.keyboard.press('Control+k');
    await expect(search).toBeFocused();
    await search.fill('docs/intro.md');
    await expect(hits).toHaveText([/intro\.md/]);
    await search.fill('Keep data local');
    await expect(hits).toHaveCount(0);
  } finally {
    await close();
  }
});

test('the Git diff keeps the file list and the selection in one dialog across sizes', async ({
  page,
}) => {
  const { root, git } = repository();
  writeFileSync(join(root, 'AGENTS.md'), 'Updated\n');
  unlinkSync(join(root, 'old.md'));
  const close = await openOnly(page, [root]);
  try {
    await enableEditing(page, root);
    await page.goto('/');
    await enterProject(page);
    await button(page, 'Commit no Git em demo-git').click();
    const dialog = page.getByRole('dialog');
    const original = await dialog.elementHandle();
    const edited = dialog.getByRole('checkbox', { name: /AGENTS.md/ });
    const deleted = dialog.getByRole('checkbox', { name: /old.md/ });
    const staged = dialog.getByRole('checkbox', { name: /README.md/ });
    await edited.check();
    await deleted.check();
    await dialog.getByLabel('Mensagem do commit').fill('Keep the selection');
    for (const [width, height] of [
      [1512, 806],
      [749, 396],
    ]) {
      await page.setViewportSize({ width, height });
      await button(page, 'Ver mudanças de AGENTS.md').click();
      await expect(dialog.locator('.diff-added')).toContainText('Updated');
      const files = dialog.locator('.commit-diff-files');
      await expect(files.getByRole('button')).toHaveCount(3, { timeout: 1500 });
      expect(await original!.evaluate((el) => el.isConnected)).toBe(true);
      const readme = button(page, 'Ver mudanças de README.md');
      await expect(readme).toHaveAccessibleDescription('Fora deste commit');
      await readme.click();
      await expect(dialog.locator('.diff-added')).toContainText('Keep staged');
      const old = button(page, 'Ver mudanças de old.md');
      await expect(old).toHaveAccessibleDescription('Entra neste commit');
      await old.click();
      await expect(old).toHaveAttribute('aria-pressed', 'true');
      await expect(dialog.locator('.diff-removed')).toContainText('Legacy');
      await expect(dialog.locator('.diff-added')).toHaveCount(0);
      await expect(old).toBeInViewport({ ratio: 1 });
      await expect(button(page, 'Voltar ao commit')).toBeInViewport({ ratio: 1 });
      expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
      await screenshot(page, 'diff-list-' + width);
      await page.keyboard.press('Escape');
      await expect(old).toBeFocused();
      await expect(dialog.getByLabel('Mensagem do commit')).toHaveValue('Keep the selection');
      await expect(edited).toBeChecked();
      await expect(deleted).toBeChecked();
      await expect(staged).not.toBeChecked();
    }
    expect(git('diff', '--cached', '--name-only')).toBe('README.md\n');
  } finally {
    await close();
  }
});

test('the compact map keeps the inspector action clear beside a missing link', async ({ page }) => {
  const root = editProject(
    {
      'CLAUDE.md': '@AGENTS.md\n[Legacy](docs/old.md)',
      'AGENTS.md': '[Guide](docs/guide.md)',
      'docs/guide.md': 'Guide',
      'README.md': '[Read](AGENTS.md)',
      '.claude/rules/style.md': 'Style',
    },
    'Aurora',
  );
  writeMapMemory(root);
  const close = await openOnly(page, [root]);
  try {
    await page.goto('/');
    await enterProject(page, 'Aurora');
    await showMap(page);
    await runMoreAction(page, 'Mostrar inspetor');
    await expect(page.locator('.inspector')).toBeVisible();
    await page.locator('.tree-item', { hasText: 'CLAUDE.md' }).click();
    await page.setViewportSize({ width: 749, height: 396 });
    await page.locator('[data-tool="audit"]').click();
    await expect(page.locator('.tool-audit')).toBeVisible();
    const card = page.locator('.folder-map .item-tile', { hasText: 'CLAUDE.md' });
    await expect(card.locator('.tile-inspect')).toBeVisible({ timeout: 1800 });
    await still(page);
    await screenshot(page, 'short-audit-open');
    await card.locator('.missing-count').hover();
    await expect(page.locator('.action-hint')).toHaveText('1 destino ausente', { timeout: 1200 });
    await screenshot(page, 'short-audit-missing-hint');
    expect(
      await card.locator('.item-facts').evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBe(true);
  } finally {
    await close();
  }
});

test('the initial permission keeps risks and recovery together before a first edit', async ({
  page,
}) => {
  const { root } = repository();
  const close = await openOnly(page, [root]);
  try {
    await page.goto('/');
    await enterProject(page);
    await pickFile(page, join(root, 'AGENTS.md'));
    await button(page, 'Editar').click();
    const body = page.locator('.edit-dialog-body');
    await expect(body).toContainText('executar comandos');
    await expect(body).toContainText('cada exclusão');
    await expect(body).not.toContainText('commit local', { timeout: 1200 });
    await expect(body.locator('p')).toHaveCount(2);
    await screenshot(page, 'first-permission');
  } finally {
    await close();
  }
});
