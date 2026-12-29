// Registered by CreateMenu.browser.mjs to share its real menu and provider fixture.
import assert from 'node:assert/strict';
import { test } from 'node:test';
// eslint-disable-next-line import/no-extraneous-dependencies
import { expect } from '@playwright/test';

async function interrupt(page, choose) {
  await choose(page, 'discovery');
  await page.fill('input', 'Uncertain title');
  await page.fill('textarea[name=objective]', 'Private objective');
  await page.locator('[type=submit]').click();
  await page.evaluate(() => window.patch({ disconnected: true, projectId: null, manager: false }));
  await expect(page.locator('dialog')).toHaveCount(0);
  const stored = await page.evaluate(() => JSON.stringify(sessionStorage));
  assert.doesNotMatch(stored, /Private objective/);
}

export default function registerRecoveryTests(open, choose) {
  test('authorized replay restores the exact brief after parent loss', async (t) => {
    const page = await open(t, 'discoveries/old');
    await interrupt(page, choose);
    await page.evaluate(() => window.patch({ disconnected: false }));
    await expect(page.locator('main button')).toHaveCount(0);
    await page.evaluate(() => window.patch({ projectId: 'p', manager: true }));
    await choose(page, 'discovery');
    await expect(page.locator('textarea[name=objective]')).toHaveValue('Private objective');
    await page.locator('[type=submit]').click();
    const [first, retry] = await page.evaluate(() => window.calls);
    assert.deepEqual(retry, first);
  });

  test('logout clears the brief even on return to the same account', async (t) => {
    const page = await open(t, 'discoveries/old');
    await interrupt(page, choose);
    await page.evaluate(() => window.patch({ user: null }));
    await page.evaluate(() =>
      window.patch({ user: 'other', disconnected: false, projectId: 'p', manager: true }),
    );
    await choose(page, 'discovery');
    await expect(page.locator('input')).toHaveValue('');
    await page.evaluate(() => window.patch({ user: 'm' }));
    await expect(page.locator('dialog')).toHaveCount(0);
    await choose(page, 'discovery');
    await expect(page.locator('textarea[name=objective]')).toHaveValue('');
  });

  [true, false].forEach((manager) => {
    test(`missing replay result rechecks management (manager: ${manager})`, async (t) => {
      const page = await open(t);
      await choose(page, 'discovery');
      await page.fill('input', 'Missing result');
      await page.locator('[type=submit]').click();
      await page.evaluate(() => window.reject(new Error('offline')));
      await page.getByRole('button', { name: 'Retry' }).click();
      await page.evaluate((authorized) => {
        window.revision = authorized ? 0 : undefined;
        window.reject({ status: 404 });
      }, manager);
      if (!manager) {
        await expect(page.locator('main button, dialog')).toHaveCount(0);
        return;
      }
      await expect(page.getByRole('alert')).toBeVisible();
      await page.evaluate(() => {
        window.accept = true;
      });
      await page.getByRole('button', { name: 'Start over' }).click();
      await expect(page.getByRole('alert')).toHaveCount(0);
      await page.keyboard.press('Escape');
      await choose(page, 'board');
      assert.equal(await page.evaluate(() => window.calls.length), 2);
    });
  });
}
