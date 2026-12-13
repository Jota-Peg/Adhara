import { expect } from '@playwright/test';
import type { Page } from '@playwright/test';

export type MenuName = 'Mais' | 'More' | 'Projetos' | 'Projects';
export const menuButton = (page: Page, name: MenuName) =>
  page.locator('.app-header').getByRole('button', { name, exact: true });

export const moreButton = (page: Page) => menuButton(page, 'Mais');

export async function runMenuAction(page: Page, menuName: MenuName, name: string) {
  await menuButton(page, menuName).click();
  const menu = page.getByRole('menu', { name: menuName });
  await expect(menu).toBeVisible();
  await menu.getByRole('menuitem', { name, exact: true }).click();
  await expect(menu).toHaveCount(0);
}

export const runMoreAction = (page: Page, name: string) => runMenuAction(page, 'Mais', name);

export const runProjectsAction = (page: Page, name: string) =>
  runMenuAction(page, 'Projetos', name);
