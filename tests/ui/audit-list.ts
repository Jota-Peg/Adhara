import { expect } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';

export const auditTab = (page: Page, name: string) =>
  page
    .getByRole('tablist', { name: 'Nível das observações' })
    .getByRole('tab', { name: new RegExp(`^${name}\\b`) });

export const auditRows = (page: Page) => page.locator('.audit-observations .file-observation');
export const auditRow = (page: Page, text: string | RegExp) =>
  auditRows(page).filter({ has: page.locator('.file-observation-open', { hasText: text }) });
export const auditFiles = (page: Page) => page.locator('.audit-observations .audit-file-group');

export async function openAllAuditFiles(page: Page) {
  const closed = page.locator(
    '.audit-observations button.observation-group-head[aria-expanded="false"]',
  );
  for (let left = await closed.count(); left > 0; left = await closed.count())
    await closed.first().click();
}

export async function showAudit(page: Page, level: string, type = '') {
  await auditTab(page, level).click();
  await expect(auditTab(page, level)).toHaveAttribute('aria-selected', 'true');
  const select = page.getByLabel(/^Tipo de (observação|padrão)$/);
  if (type && (await select.count())) await select.selectOption(type);
  await openAllAuditFiles(page);
}

export async function openAuditDetail(row: Locator) {
  await row.getByRole('button', { name: /^Ver detalhe/ }).click();
  await expect(row.locator('.occurrence-detail')).toBeVisible();
  return row;
}
