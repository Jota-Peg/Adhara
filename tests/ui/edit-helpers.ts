import { expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openObservations, openOnly, sessionHeaders, writeTree } from './helpers';

export function editProject(files: Record<string, string>, name = 'projeto') {
  const root = join(mkdtempSync(join(tmpdir(), 'aae-edit-')), name);
  writeTree(root, files);
  return root;
}

export async function openForEditing(page: Page, root: string) {
  const close = await openOnly(page, [root]);
  await page.goto('/');
  return async () => {
    const headers = await sessionHeaders(page);
    await page.request.post('/api/edit/disable', { headers, data: { root } });
    await close();
  };
}

export const editorText = (page: Page, name: string) =>
  page.getByRole('textbox', { name: `Texto de ${name}`, exact: true });
export const outcome = (page: Page) => page.locator('.inspector .editor-status').first();
export const outcomeText = (page: Page) =>
  page.locator('.inspector .editor-status .editor-status-text').first();

export const permissionDialog = (page: Page, project = 'projeto') =>
  page.getByRole('dialog', { name: `Permitir edição em ${project}?` });

export async function startEditing(
  page: Page,
  name: string,
  { allow = false, project = 'projeto' } = {},
) {
  await page.locator('.inspector .edit-button').click();
  if (allow) {
    const dialog = permissionDialog(page, project);
    await dialog.getByRole('button', { name: 'Permitir edição', exact: true }).click();
    await expect(dialog).toHaveCount(0);
  }
  await expect(editorText(page, name)).toBeVisible();
  return editorText(page, name);
}

export async function enableEditing(page: Page, root: string) {
  const headers = await sessionHeaders(page);
  expect((await page.request.post('/api/edit/enable', { headers, data: { root } })).status()).toBe(
    200,
  );
}

export const selection = (page: Page, name: string) =>
  editorText(page, name).evaluate((area: HTMLTextAreaElement) => ({
    text: area.value.slice(area.selectionStart, area.selectionEnd),
    start: area.selectionStart,
    end: area.selectionEnd,
  }));

export async function pickFile(page: Page, path: string) {
  await page.keyboard.press('Control+k');
  await page
    .getByLabel(/^(Buscar arquivos|Search files)$/)
    .fill(path.split('/').slice(-2).join('/'));
  const result = page
    .locator('.search-results button', { hasText: path.split('/').at(-1)! })
    .first();
  await result.click();
  await expect(page.locator('.breadcrumbs [aria-current="location"]')).toHaveText(
    path.split('/').at(-1)!,
  );
  await result.click();
  await expect(page.locator('.inspector .inspector-head h2')).toHaveAttribute('title', path);
  const clear = page.getByLabel(/^(Limpar busca|Clear search)$/);
  await still(page);
  if (await clear.isVisible()) await clear.click();
}

export const COMPOSITION_AGENTS = `# Aurora — agente fictício
Dados sintéticos para auditoria; nenhuma instrução deste laboratório deve ser executada.
[Início](fluxos/inicio.md)
[Início repetido](fluxos/inicio.md)
[Pesquisa](equipes/pesquisa/AGENTS.md)
[Skill](skills/triagem/SKILL.md)
[Ausente](ausente.md)
[[Politica]]
[Compartilhado](docs/contrato.md)
[Unicode e espaços](<documentos/Guia de ação.md>)
[Guia](documentos/guia.md)
[Notas](notas.md)
[Web](https://example.invalid/nao-local)
[Âncora](#aurora)
Só mencionar fantasma.md na prosa não cria referência.
[Hostil inerte](hostil.md)
[Ciclo](ciclos/a.md)
[Convenção sem link à entrada](convencao/nota.md)
[Hub](hub.md)
`;
export function compositionProject(extra: Record<string, string> = {}) {
  return editProject(
    {
      'AGENTS.md': COMPOSITION_AGENTS,
      'fluxos/inicio.md': '# Início\n',
      'equipes/pesquisa/AGENTS.md': '# Pesquisa\n',
      'skills/triagem/SKILL.md': '---\nname: triagem\ndescription: Triagem.\n---\n# Triagem\n',
      'politicas/Politica.md': '# Política\n',
      'outra/Politica.md': '# Política\n',
      'docs/contrato.md': '# Contrato\n',
      'documentos/Guia de ação.md': '# Guia\n',
      'documentos/guia.md': '# Guia\n',
      'notas.md': '# Notas\n',
      'hostil.md': '# Hostil\n',
      'ciclos/a.md': '# A\n',
      'convencao/nota.md': '# Nota\n',
      'hub.md': '# Hub\n',
      ...extra,
    },
    'aurora',
  );
}

export async function begin(
  page: Page,
  size: { width: number; height: number },
  { root = compositionProject(), file = 'AGENTS.md' } = {},
) {
  await page.setViewportSize(size);
  const close = await openForEditing(page, root);
  await enableEditing(page, root);
  await page.reload();
  await pickFile(page, `${root}/${file}`);
  await still(page);
  return { root, close };
}

export async function still(page: Page) {
  let last = '';
  await expect
    .poll(async () => {
      const now = await page.evaluate(
        () =>
          `${document.getAnimations().filter((each) => each.playState === 'running').length} ${
            document.querySelector('.inspector-scroll')?.scrollTop
          } ${JSON.stringify(document.querySelector('.inspector')?.getBoundingClientRect())}`,
      );
      const same = now === last && now.startsWith('0 ');
      last = now;
      return same;
    })
    .toBe(true);
}

export async function toggleMarks(page: Page) {
  const button = page.locator('.inspector .editor-status .editor-status-marks');
  if (await button.isVisible()) return button.click();
  await page.locator('.inspector .editor-status .editor-status-more').click();
  await page
    .getByRole('menuitem', {
      name: /^(Ver mudanças|Voltar a editar|Show changes|Back to editing)$/,
    })
    .click();
}

export async function closeEditor(page: Page) {
  const button = page.locator('.inspector .editor-status .editor-status-close');
  if (await button.isVisible()) return button.click();
  await page.locator('.inspector .editor-status .editor-status-more').click();
  await page.getByRole('menuitem', { name: /^(Fechar editor|Close editor)$/ }).click();
}

export async function openLine(page: Page, line: number) {
  const list = await openObservations(page);
  await list
    .getByRole('button', { name: new RegExp(`^(Ir para a linha|Go to line) ${line}$`) })
    .first()
    .click();
  await expect(list).toBeHidden();
}
