import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { analyze, assertCatalog, mapRow } from './planka-snapshot.mjs';
import { expectedMigrations } from './planka-schema.mjs';
import catalog from './planka-v231-catalog.json' with { type: 'json' };

const row = (table, values = {}) =>
  Object.fromEntries(Object.keys(catalog[table]).map((key) => [key, values[key] ?? null]));

test('pins the complete catalog and keeps decimal identifiers and Planner field types', () => {
  assertCatalog(catalog);
  assert.throws(() => assertCatalog({ ...catalog, unknown: { id: 'int8' } }), /differs from/);
  assert.throws(
    () => assertCatalog({ ...catalog, card: { ...catalog.card, id: 'int4' } }),
    /differs from/,
  );
  const doc = mapRow(
    'background_image',
    row('background_image', {
      id: '1100000000000000101',
      project_id: '1100000000000000100',
      size: '8',
      created_at: '2026-01-01T00:00:00.123456',
    }),
  );
  assert.equal(doc._id, '1100000000000000101');
  assert.equal(doc.project_id, '1100000000000000100');
  assert.equal(doc.size, '8');
  assert.equal(doc.created_at.toISOString(), '2026-01-01T00:00:00.123Z');
  assert.throws(
    () => mapRow('background_image', { ...row('background_image', { id: '1' }), extra: null }),
    /unmapped/,
  );
});

function snapshot(extra = []) {
  return [
    ['catalog', catalog],
    ['ledger', expectedMigrations, [0]],
    ['config', row('config', { id: '1' })],
    ['internal_config', row('internal_config', { id: '1' })],
    [
      'storage_usage',
      row('storage_usage', {
        id: '1',
        total: '0',
        user_avatars: '0',
        background_images: '0',
        attachments: '0',
      }),
    ],
    ...extra,
    ['end'],
  ].map((value) => JSON.stringify(value));
}

test('analyzes a complete capture and refuses incomplete or dangling workspace data', async () => {
  const result = await analyze(
    snapshot([
      ['notification_service', row('notification_service', { id: '9007199254740993012' })],
    ]),
  );
  assert.equal(result.counts.notification_service, 1);
  assert.equal(result.highest, 9007199254740993012n);
  await assert.rejects(analyze(snapshot().slice(0, -1)), /incomplete/);
  await assert.rejects(
    analyze(snapshot([['card', row('card', { id: '100', board_id: '101', list_id: '102' })]])),
    /relationship/,
  );
});
