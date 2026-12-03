import assert from 'node:assert/strict';
import { Given, Then, When } from '@cucumber/cucumber';
import { expect } from '@playwright/test';

Given('a {int} pixel wide viewport with {word} device appearance', async (width, colorScheme) => {
  await page.setViewportSize({ width, height: 800 });
  await page.emulateMedia({ colorScheme });
});

Then('the centered sign-in form uses the {word} Planner palette', async (mode) => {
  const panel = page.locator('main > section');
  const user = page.locator('input[name="emailOrUsername"]');
  const password = page.locator('input[name="password"]');
  const dark = mode === 'dark';
  await expect(panel.getByRole('img', { name: 'Planner' })).toBeVisible();
  await expect(panel).toHaveCSS(
    'background-color',
    dark ? 'rgb(36, 49, 62)' : 'rgb(255, 255, 255)',
  );
  await expect(user).toHaveCSS('color', dark ? 'rgb(234, 242, 248)' : 'rgb(24, 37, 46)');
  await expect(user).toHaveCSS('font-family', /WS-Din-Pro/);
  await expect(panel.locator('button.primary')).toHaveCSS(
    'background-color',
    dark ? 'rgb(96, 225, 224)' : 'rgb(0, 130, 138)',
  );
  const bounds = await panel.boundingBox();
  const viewport = page.viewportSize();
  assert.ok(Math.abs(bounds.x + bounds.width / 2 - viewport.width / 2) <= 1);
  assert.ok(Math.abs(bounds.y + bounds.height / 2 - viewport.height / 2) <= 1);

  await user.focus();
  await page.keyboard.press('Tab');
  await expect(password).toBeFocused();
  await expect(password).toHaveCSS('outline-style', 'solid');
});

Then('the shared header shows the {word} Planner logo', async (size) => {
  const brand = page.getByRole('link', { name: 'Planner', exact: true }).getByRole('img');
  await expect(brand).toBeVisible();
  const visible = brand.locator('svg:visible use');
  await expect(visible).toHaveAttribute('href', size === 'compact' ? '#icon' : '#Layer_1');
});

When('the user opens the account appearance setting', async () => {
  await page.locator('.right.menu > .item').last().click();
  await page.getByText('Settings', { exact: true }).click();
  await expect(page.getByRole('group', { name: 'Appearance' })).toBeVisible();
});

When('the user chooses the {word} account appearance', async (name) => {
  const radio = page.getByRole('radio', { name, exact: true });
  await radio.focus();
  await page.keyboard.press('Space');
  await expect(radio).toBeChecked();
});

When('the workspace is reloaded', async () => {
  await page.reload();
  await expect(page.getByRole('link', { name: 'Planner', exact: true })).toBeVisible();
});

When('the device appearance changes to {word}', async (colorScheme) => {
  await page.emulateMedia({ colorScheme });
});

Then('Planner uses the {word} appearance', async (mode) => {
  await expect(page.locator('html')).toHaveCSS('color-scheme', mode);
  await expect(page.locator('body')).toHaveClass(new RegExp(`g-root_theme_${mode}`));
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute(
    'content',
    mode === 'dark' ? '#111820' : '#f3f5f7',
  );
});

const colors = (mode) =>
  mode === 'dark'
    ? { text: 'rgb(234, 242, 248)', muted: 'rgb(182, 196, 208)', field: 'rgb(28, 39, 50)' }
    : { text: 'rgb(24, 37, 46)', muted: 'rgb(78, 96, 109)', field: 'rgb(255, 255, 255)' };

When('the user opens Keyboard shortcuts', async () => {
  await page.locator('.right.menu > .item').last().click();
  await page.getByText(/^keyboard shortcuts$/i).click();
});

Then('the shortcut title, keys and descriptions use the {word} palette', async (mode) => {
  const dialog = page.locator('.ui.modal');
  const { text, muted } = colors(mode);
  await expect(dialog.locator('h3')).toHaveCSS('color', text);
  await expect(dialog.locator('kbd').first()).toHaveCSS('color', muted);
  await expect(dialog.getByText('Copy the hovered card', { exact: true })).toHaveCSS(
    'color',
    muted,
  );
  await dialog.locator(':scope > .close').click();
});

When('the user opens two-factor setup', async () => {
  await page.locator('.right.menu > .item').last().click();
  await page.getByText('Settings', { exact: true }).click();
  await page.getByText('Security', { exact: true }).click();
  await page.getByRole('button', { name: 'Enable 2FA' }).click();
});

Then('the setup instructions and manual key use the {word} palette', async (mode) => {
  const dialog = page.locator('.ui.modal:visible').last();
  const { text, field } = colors(mode);
  await expect(dialog.locator('p').first()).toHaveCSS('color', text);
  await dialog.locator('#totp-current-password').fill('demo');
  await dialog.getByRole('button', { name: 'Continue' }).click();
  await expect(dialog.locator('code')).toHaveCSS('background-color', field);
  await expect(dialog.locator('code')).toHaveCSS('color', text);
});

When('the user opens About from the account menu', async () => {
  await page.locator('.right.menu > .item').last().click();
  await page.getByText('About the App', { exact: true }).click();
});

Then(
  'the About dialog shows the full logo and a readable close control in {word} mode',
  async (mode) => {
    const dialog = page.locator('.ui.modal');
    const brand = dialog.getByLabel('Planner repository').getByRole('img', { name: 'Planner' });
    await expect(brand).toBeVisible();
    await expect(brand.locator('svg:visible use')).toHaveAttribute('href', '#Layer_1');
    await expect(dialog.locator(':scope > .close')).toHaveCSS(
      'color',
      mode === 'dark' ? 'rgb(234, 242, 248)' : 'rgb(24, 37, 46)',
    );
  },
);
