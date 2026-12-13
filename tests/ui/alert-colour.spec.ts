import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { linkSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { auditRows, auditTab, showAudit } from './audit-list';
import {
  ALERT_ICONS,
  closeAllProjects,
  colorOf,
  enterProject,
  expectAuditLineColours,
  closeSummary,
  openSummary,
  readable,
  selectFile,
  sessionHeaders,
  showFileMap,
  showMap,
  partialStatus,
  summaryRow,
  openObservations,
  toneColor,
  writeTree,
} from './helpers';
import { runMoreAction } from './more-menu';

function fixture() {
  const base = mkdtempSync(join(tmpdir(), 'aae-alert-colour-'));
  const root = join(base, 'tons');
  writeTree(root, {
    'AGENTS.md':
      '# Entrada\n[Falta](falta.md)\n[Política](pol/Politica.md)\n[[Guia]]\n[Notas](notas.md)\n',
    'notas.md': '# Notas\n',
    'a/pol/Politica.md': '# A\n',
    'b/pol/Politica.md': '# B\n',
    'a/Guia.md': '# A\n',
    'b/Guia.md': '# B\n',
    'so-info.md': '# Só informativo\n[[Guia]]\n',
    'aviso.md': '# Aviso\n[Política](pol/Politica.md)\n[[Guia]]\n',
    'grande.md': `# Grande\n${'linha sem referências\n'.repeat(60000)}`,
    'ligado.md': '# Ligado\n',
  });
  linkSync(join(root, 'ligado.md'), join(base, 'outro-nome.md'));
  writeTree(join(base, 'outro'), { 'AGENTS.md': '# Outro\n' });
  mkdirSync(join(root, 'notas-parciais'));
  writeFileSync(join(root, 'notas-parciais', 'a.md'), '# A\n');
  writeFileSync(
    Buffer.concat([
      Buffer.from(`${root}/notas-parciais/`),
      Buffer.from([0x6e, 0xff, 0x2e, 0x6d, 0x64]),
    ]),
    '# x\n',
  );
  const gone = join(base, 'sumida');
  writeTree(gone, { 'AGENTS.md': '# x\n' });
  return { root, gone, other: join(base, 'outro') };
}

async function open(page: Page) {
  const { root, gone, other } = fixture();
  const headers = await sessionHeaders(page);
  await closeAllProjects(page, headers);
  for (const path of [gone, root])
    expect((await page.request.post('/api/open', { headers, data: { path } })).status()).toBe(200);
  await page.request.post('/api/close', { headers, data: { path: gone } });
  rmSync(gone, { recursive: true, force: true });
  await page.goto('/');
  return {
    root,
    other,
    headers,
    close: async () => {
      await page.request.post('/api/edit/disable', { headers, data: { root } });
      for (const path of [root, gone, other])
        await page.request.post('/api/close', { headers, data: { path } });
    },
  };
}

async function noAlertIcon(surfaces: Locator[]) {
  for (const surface of surfaces) await expect(surface.locator(ALERT_ICONS)).toHaveCount(0);
}

test('alerts by colour: no tone icon on the main surfaces, the tone in the colour of the words and numbers, names kept', async ({
  page,
}) => {
  const { root, close } = await open(page);
  try {
    const home = page.locator('.home-list');
    const homeMarker = home.locator('.home-row.is-folder .observation-marker');
    await expect(homeMarker).toHaveText(/^\d+$/);
    const name = (await homeMarker.getAttribute('aria-label'))!;
    const counted = name.match(/^(\d+) problemas?, (\d+) avisos? nos arquivos deste projeto: /);
    expect(counted, name).not.toBeNull();
    expect(Number(await homeMarker.textContent())).toBe(Number(counted![1]) + Number(counted![2]));
    expect(name).toMatch(/ · \d+ informativos?: .*\. Abrir na Auditoria$/);
    expect(await colorOf(homeMarker)).toBe(await toneColor(page, 'problem'));
    const unavailable = home.locator('.home-row.is-closed .structure-listing');
    await expect(unavailable).toHaveText('indisponível');
    expect(await colorOf(unavailable)).toBe(await toneColor(page, 'warning'));
    await noAlertIcon([home]);

    await enterProject(page, 'tons');
    const structure = page.getByRole('region', { name: 'Estrutura de tons' });
    const row = (name: string) =>
      structure.locator('.structure-row', {
        has: page.locator('.structure-open', { hasText: new RegExp(`^${name}$`) }),
      });
    const marker = row('AGENTS.md').locator('.observation-marker');
    await expect(marker).toHaveText('2');
    await expect(marker).toHaveAccessibleName(
      '1 problema, 1 aviso: referência ausente, referência ambígua · 1 informativo: nome com vários arquivos possíveis. Ver diagnóstico',
    );
    await expect(marker).toHaveAttribute(
      'title',
      '1 problema, 1 aviso: referência ausente, referência ambígua · 1 informativo: nome com vários arquivos possíveis',
    );
    expect(await colorOf(marker)).toBe(await toneColor(page, 'problem'));
    const warned = row('aviso.md').locator('.observation-marker');
    await expect(warned).toHaveText('1');
    await expect(warned).toHaveAccessibleName(
      /^1 aviso: referência ambígua · 2 informativos: .+\. Ver diagnóstico$/,
    );
    expect(await colorOf(warned)).toBe(await toneColor(page, 'warning'));
    await expect(row('so-info.md').locator('[data-slot="marker"]')).toBeEmpty();
    const treeRow = (name: string) =>
      page.locator('.explorer .tree-file-row', {
        has: page.getByTitle(join(root, name), { exact: true }),
      });
    await expect(treeRow('so-info.md')).toBeVisible();
    await expect(treeRow('so-info.md').locator('.observation-marker')).toHaveCount(0);
    await expect(treeRow('aviso.md').locator('.observation-marker')).toHaveText('1');
    const listing = row('notas-parciais').locator('.structure-listing');
    await expect(listing).toContainText('lida em parte');
    expect(await colorOf(listing)).toBe(await toneColor(page, 'warning'));
    const partial = partialStatus(page);
    await expect(partial).toHaveText('Leitura parcial');
    expect(await colorOf(partial)).toBe(await toneColor(page, 'warning'));
    const summary = await openSummary(page, 'scan');
    const cause = summaryRow(page, 'limit').locator('.summary-number');
    await expect(cause).toHaveText('1');
    expect(await colorOf(cause)).toBe(await toneColor(page, 'warning'));
    await noAlertIcon([structure, page.locator('.explorer'), page.locator('.status-bar'), summary]);
    await closeSummary(page);

    await selectFile(page, join(root, 'AGENTS.md'));
    const count = page.locator('.inspector .observations-open');
    await expect(count.locator('> span')).toHaveText(['1 problema', '1 aviso', '1 informativo']);
    for (const tone of ['problem', 'warning', 'info'] as const)
      expect(await colorOf(count.locator(`.tone-${tone}`))).toBe(await toneColor(page, tone));
    const block = await openObservations(page);
    await expect(block.locator('.observation-group-head')).toHaveCount(3);
    for (const head of await block.locator('.observation-group-head').all())
      await expect(head).not.toContainText(/problema|aviso|informativo/);
    await noAlertIcon([block, page.locator('.inspector-head')]);
    const left = async (locator: Locator) => (await locator.boundingBox())!.x;
    const first = block.locator('.observation-group').first();
    const axis = await left(first.locator('.observation-group-head strong'));
    expect(await left(first.locator('.file-observation-target').first())).toBeCloseTo(axis, 0);

    await page.getByRole('button', { name: 'Relações', exact: true }).click();
    const missing = page.locator('.inspector .missing-dot').first();
    await expect(missing).toHaveText('· não existe');
    expect(await colorOf(missing.locator('.missing-dot-text'))).toBe(
      await toneColor(page, 'problem'),
    );
    expect(await colorOf(missing)).toBe(await toneColor(page, 'info'));
    await noAlertIcon([page.locator('.inspector .relation-list').first()]);

    await showMap(page);
    const badge = page.locator('.react-flow__node button.tile-observations').first();
    await expect(badge).toHaveText('2');
    await expect(badge).toHaveAccessibleName(
      /^1 problema, 1 aviso: .+ · 1 informativo: .+\. Ver diagnóstico$/,
    );
    expect(await colorOf(badge)).toBe(await toneColor(page, 'problem'));
    await noAlertIcon([page.locator('.react-flow__nodes')]);

    await page.getByRole('button', { name: 'Auditoria', exact: true }).first().click();
    await showAudit(page, 'Todas');
    expect(await colorOf(auditTab(page, 'Problemas'))).toBe(await toneColor(page, 'problem'));
    expect(await colorOf(auditTab(page, 'Avisos'))).toBe(await toneColor(page, 'warning'));
    const line = (text: string) =>
      auditRows(page).filter({ hasText: text }).first().locator('.file-observation-target');
    expect(await colorOf(line('falta.md'))).toBe(await toneColor(page, 'problem'));
    expect(await colorOf(line('pol/Politica.md'))).toBe(await toneColor(page, 'warning'));
    for (const tone of ['problem', 'warning'] as const)
      expect(await colorOf(line('Guia'))).not.toBe(await toneColor(page, tone));
    await noAlertIcon([page.locator('.audit-levels'), page.locator('.audit-observations')]);
    await expect(
      page.locator('.audit-line.tone-info .file-observation-type.inconclusive').first(),
    ).toBeVisible();
    expect(await expectAuditLineColours(page)).toBeGreaterThan(3);

    const coloured = [
      '.structure-view .observation-marker.tone-problem',
      '.structure-view .observation-marker.tone-warning',
      '.structure-view .structure-listing',
      '.status-bar .status-partial.tone-warning',
      '.audit-levels .audit-level.tone-problem',
      '.audit-levels .audit-level.tone-warning',
      '.audit-line.tone-problem .file-observation-target',
      '.audit-line.tone-warning .file-observation-target',
      '.inspector .missing-dot-text',
    ];
    const mode = (name: RegExp) =>
      page.locator('#top-view-mode').getByRole('button', { name }).click();
    for (const [theme, next] of [
      ['dark', 'claro'],
      ['light', 'escuro'],
    ]) {
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      expect(await readable(badge), `tile badge (${theme})`).toBeGreaterThanOrEqual(4.5);
      await mode(/^Estrutura de /);
      await expect(page.locator('.structure-view')).toBeVisible();
      for (const selector of coloured)
        expect(
          await readable(page.locator(selector).first()),
          `${selector} (${theme})`,
        ).toBeGreaterThanOrEqual(4.5);
      await page.screenshot({ path: test.info().outputPath(`alerts-${theme}.png`) });
      await runMoreAction(page, `Ativar tema ${next}`);
      await mode(/^Mapa de /);
    }
  } finally {
    await close();
  }
});

test('alerts by colour (negative): informative alone takes no tone colour, and the icons that are controls stay', async ({
  page,
}) => {
  const { root, close } = await open(page);
  try {
    await enterProject(page, 'tons');
    await selectFile(page, join(root, 'so-info.md'));
    const count = page.locator('.inspector .observations-open');
    await expect(count.locator('> span')).toHaveText(['2 informativos']);
    await expect(count.locator('.tone-problem, .tone-warning')).toHaveCount(0);
    for (const tone of ['problem', 'warning'] as const)
      expect(await colorOf(count.locator('> span'))).not.toBe(await toneColor(page, tone));
    const block = await openObservations(page);
    await expect(block.locator('.tone-problem, .tone-warning')).toHaveCount(0);
    const heads = block.locator('.observation-group-head');
    await expect(heads.locator('svg')).toHaveCount(await heads.count());
    await expect(heads.locator('svg:not(.lucide-chevron-right, .lucide-chevron-down)')).toHaveCount(
      0,
    );
    await expect(page.locator('.explorer .tree-file-row svg').first()).toBeVisible();
    await showFileMap(page);
    const tile = page.locator('.react-flow__node-file', {
      has: page.locator(`strong[title="${join(root, 'so-info.md')}"]`),
    });
    await expect(tile).toBeVisible();
    await expect(tile.locator('.tile-observations')).toHaveCount(0);
    await page
      .locator('#top-view-mode')
      .getByRole('button', { name: /^Estrutura de / })
      .click();

    await selectFile(page, join(root, 'grande.md'));
    await expect(page.locator('.inspector .inspector-meta .inspector-read')).toHaveText(
      'prévia limitada a 1 MiB',
    );
    await expect(page.locator('.inspector .inspector-meta .tone-warning')).toHaveCount(0);
  } finally {
    await close();
  }
});

test('alerts by colour: the strip, the folder map note, the evidence title, Changes, the order error and the editor refusal have no tone icon', async ({
  page,
}) => {
  const { root, other, headers, close } = await open(page);
  try {
    expect(
      (await page.request.post('/api/open', { headers, data: { path: other } })).status(),
    ).toBe(200);
    await page.goto('/');
    await page.route('**/api/refresh', (route) =>
      route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'Falha simulada ao reler.' }),
      }),
    );
    await page.getByRole('button', { name: 'Reler projetos' }).click();
    const strip = page.locator('.error-banner');
    await expect(strip.locator('.strip-text.tone-problem')).toHaveText('Falha simulada ao reler.');
    expect(await colorOf(strip.locator('.strip-text'))).toBe(await toneColor(page, 'problem'));
    await noAlertIcon([strip]);
    await page.unroute('**/api/refresh');
    await page.getByRole('button', { name: 'Dispensar erro' }).click();

    await enterProject(page, 'tons');
    await page.route('**/api/reorder', (route) =>
      route.fulfill({ status: 400, json: { error: 'Ordem recusada no teste.' } }),
    );
    await page.getByRole('button', { name: /^Reordenar tons / }).focus();
    await page.keyboard.press('ArrowDown');
    const order = page.locator('.explorer .project-order-error');
    await expect(order).toContainText('Ordem recusada no teste.');
    expect(await colorOf(order.locator('span').first())).toBe(await toneColor(page, 'problem'));
    await noAlertIcon([order]);
    await page.unroute('**/api/reorder');
    await page.getByRole('button', { name: 'Dispensar erro da ordem dos projetos' }).click();

    await page.request.post('/api/close', { headers, data: { path: other } });
    await page.goto('/');
    await enterProject(page, 'tons');
    await showMap(page);
    await expect(page.locator('.folder-map')).toBeVisible();
    await expect(page.locator('.map-notes')).toHaveCount(0);
    expect(await colorOf(partialStatus(page))).toBe(await toneColor(page, 'warning'));
    await page
      .locator('#top-view-mode')
      .getByRole('button', { name: /^Estrutura de / })
      .click();

    await selectFile(page, join(root, 'AGENTS.md'));
    await page.getByRole('button', { name: 'Relações', exact: true }).click();
    await page
      .locator('.relation-list')
      .first()
      .locator('.relation-row', { hasText: 'falta.md' })
      .locator('.relation-evidence')
      .click();
    const title = page.locator('.evidence-diagnosis .observation-title');
    await expect(title.locator('strong')).toHaveText('Referência ausente');
    await expect(title).toHaveText('Referência ausente');
    await noAlertIcon([title]);

    await page.getByRole('button', { name: 'Reler projetos' }).click();
    await page.getByRole('button', { name: 'Alterações', exact: true }).click();
    const notes = page.locator('.changes-content .changes-context');
    await expect(notes.first()).toBeVisible();
    await expect(page.locator('.changes-content .changes-warning')).toHaveCount(0);
    const text = await page.evaluate(() => {
      const probe = document.createElement('span');
      probe.style.color = 'var(--text)';
      document.body.append(probe);
      const color = getComputedStyle(probe).color;
      probe.remove();
      return color;
    });
    for (const note of await notes.all()) {
      expect(await colorOf(note)).toBe(text);
      expect(await readable(note)).toBeGreaterThanOrEqual(4.5);
    }
    await noAlertIcon([notes]);

    await page.request.post('/api/edit/enable', { headers, data: { root } });
    await page.reload();
    if (await page.locator('.home-list').isVisible()) await enterProject(page, 'tons');
    await selectFile(page, join(root, 'ligado.md'));
    const editingOn = page.locator('.app-footer .status-editing');
    await expect(editingOn).toContainText('Edição ligada: tons');
    for (const next of ['claro', 'escuro']) {
      expect(await colorOf(editingOn.locator('svg').first())).toBe(await colorOf(editingOn));
      expect(await colorOf(editingOn.locator('svg').first())).not.toBe(
        await toneColor(page, 'warning'),
      );
      await runMoreAction(page, `Ativar tema ${next}`);
    }
    await page.locator('.inspector .edit-button').click();
    const refusal = page.locator('.inspector-scroll > .edit-note[role="alert"]');
    await expect(refusal).toContainText('link físico');
    expect(await colorOf(refusal.locator('.tone-problem'))).toBe(await toneColor(page, 'problem'));
    await noAlertIcon([refusal]);
  } finally {
    await close();
  }
});
