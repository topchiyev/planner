import { Given, Then, When } from '@cucumber/cucumber';
import { expect } from '@playwright/test';

import Config from '../Config.js';

const title = () => page.getByPlaceholder('Enter card title...');
const choose = (name) => page.getByRole('button', { name, exact: true }).click();

Given('a fresh board with ticket prefix WS is open', async () => {
  const send = async (path, body, token, method = 'POST') => {
    const response = await fetch(`${Config.BASE_URL}/api${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token && { Authorization: `Bearer ${token}` }),
      },
      body: JSON.stringify(body),
    });
    expect(response.ok).toBe(true);
    return (await response.json()).item;
  };
  const token = await send('/access-tokens', { emailOrUsername: 'demo', password: 'demo' });
  const project = await send(
    '/projects',
    { name: `Tickets ${Date.now()}`, type: 'private' },
    token,
  );
  const board = await send(
    `/projects/${project.id}/boards`,
    { name: 'Requests', position: 100 },
    token,
  );
  await send(
    `/boards/${board.id}/lists`,
    { name: 'Backlog', type: 'active', position: 100 },
    token,
  );
  await send(`/boards/${board.id}`, { ticketingEnabled: true, ticketPrefix: 'ws' }, token, 'PATCH');
  await page.goto(`${Config.BASE_URL}/boards/${board.id}`);
});

When('I start adding a card with the keyboard', async () => {
  await page.getByRole('button', { name: 'Add card', exact: true }).hover();
  await page.keyboard.press('+');
});

Then('the composer asks for a kind before a title', async () => {
  await expect(page.getByText('Choose a card kind', { exact: true })).toBeVisible();
  await expect(title()).not.toBeVisible();
});

When('I create a {string} named {string}', async (kind, name) => {
  await choose(kind);
  await expect(title()).toBeFocused();
  await title().fill(name);
  // A hovered card must not receive the composer's Enter as an open shortcut.
  if (kind === 'Generic') await page.getByText('WS-BG-001').hover();
  await title().press('Enter');
  await expect(page).toHaveURL(/\/boards\/\d+$/);
  await expect(
    page.locator('[data-rbd-draggable-id^="card:"]').filter({ hasText: name }),
  ).toHaveAttribute('data-rbd-draggable-id', /^card:\d+$/);
});

When('I copy and paste the Generic card', async () => {
  await page.keyboard.press('Escape');
  await page.getByText('Notes', { exact: true }).hover();
  await page.keyboard.press('Control+c');
  await page.keyboard.press('Control+v');
});

When('I choose {string} for the copy', async (kind) => {
  await choose(kind);
  await expect(page.getByText('WS-FR-001')).toBeVisible();
});

Then('both ticket references survive a reload', async () => {
  await page.reload();
  await expect(page.getByText('WS-BG-001')).toBeVisible();
  await expect(page.getByText('WS-FR-001')).toBeVisible();
  await expect(page.getByText('Notes', { exact: true })).toBeVisible();
});

Then('I can filter tickets by code and kind', async () => {
  const kind = page.getByRole('combobox', { name: 'Choose a card kind' });
  const search = page.getByPlaceholder('Search cards...');
  const bug = page.getByText('WS-BG-001');
  const feature = page.getByText('WS-FR-001');
  await search.fill('ws-bg-001 filter');
  await expect(feature).not.toBeVisible();
  await expect(bug).toBeVisible();
  await kind.selectOption('featureRequest');
  await expect(bug).not.toBeVisible();
  await search.fill('');
  await expect(feature).toBeVisible();
  await expect(bug).not.toBeVisible();
  await kind.selectOption('generic');
  await expect(feature).not.toBeVisible();
  await expect(page.getByText('Notes', { exact: true })).toBeVisible();
  await kind.selectOption('');
  await expect(bug).toBeVisible();
});

Then('the three ticket codes use distinct colors in both themes', async () => {
  const colors = async (colorScheme) => {
    await page.emulateMedia({ colorScheme });
    await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme);
    const badges = await Promise.all(
      ['BG', 'CR', 'FR'].map((kind) =>
        page.getByText(`WS-${kind}-001`, { exact: true }).evaluate((element) => {
          const { backgroundColor, color } = getComputedStyle(element);
          return { backgroundColor, color };
        }),
      ),
    );
    expect(new Set(badges.map((badge) => badge.backgroundColor)).size).toBe(3);
    expect(new Set(badges.map((badge) => badge.color)).size).toBe(3);
    return badges;
  };
  expect(await colors('light')).not.toEqual(await colors('dark'));
});

Then('the bug details show its fixed classification', async () => {
  await page.getByText('WS-BG-001').click();
  const dialog = page.locator('.ui.modal.visible').last();
  await expect(dialog.getByText('WS-BG-001')).toBeVisible();
  await expect(dialog.getByText('Bug fix request', { exact: true })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Bug fix request' })).toHaveCount(0);
});
