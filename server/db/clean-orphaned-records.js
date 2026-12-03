/*!
 * Copyright (c) 2024 PLANKA Software GmbH
 * Licensed under the Fair Use License: https://github.com/plankanban/planka/blob/master/LICENSE.md
 */

/* eslint-disable no-await-in-loop */
/* eslint-disable no-console */
/* eslint-disable no-restricted-syntax */

const { read } = require('read');
const path = require('path');
const dotenv = require('dotenv');

const { connect, sessionOptions, transact } = require('./mongo');

dotenv.config({ path: path.resolve(__dirname, '../.env'), quiet: true });

const SAMPLE_SIZE = 5;
const check = (table, field, target, description, mismatch) => ({
  table,
  field,
  target,
  description,
  mismatch,
});

const REMOVABLE = [
  check('project_manager', 'project_id', 'project', 'project managers of a missing project'),
  check('project_favorite', 'project_id', 'project', 'favorites of a missing project'),
  check('board_membership', 'board_id', 'board', 'board memberships of a missing board'),
  check('board_subscription', 'board_id', 'board', 'board subscriptions of a missing board'),
];

const REPORTABLE = [
  check('board', 'project_id', 'project', 'boards of a missing project'),
  check('list', 'board_id', 'board', 'lists of a missing board'),
  check('card', 'list_id', 'list', 'cards of a missing list'),
  check('notification_service', 'board_id', 'board', 'notification services of a missing board'),
  check(
    'project',
    'owner_project_manager_id',
    'project_manager',
    'projects owned by a missing project manager',
  ),
  check(
    'board_membership',
    'board_id',
    'board',
    'board memberships whose project does not match their board',
    'project_id',
  ),
];

const findOrphans = async (db, { table, field, target, mismatch }, ids) => {
  const match = { [field]: { $ne: null } };
  if (ids) match._id = { $in: ids };
  const filter = mismatch
    ? {
        'related.0': { $exists: true },
        $expr: { $ne: [`$${mismatch}`, { $first: `$related.${mismatch}` }] },
      }
    : {
        'related.0': { $exists: false },
      };
  const rows = await db
    .collection(table)
    .aggregate(
      [
        { $match: match },
        { $lookup: { from: target, localField: field, foreignField: '_id', as: 'related' } },
        { $match: filter },
        { $project: { _id: 1 } },
        { $sort: { _id: 1 } },
      ],
      sessionOptions(),
    )
    .toArray();
  return rows.map(({ _id: id }) => id);
};

const report = (checks, idsByCheck) => {
  let total = 0;

  checks.forEach((item, index) => {
    const ids = idsByCheck[index];
    total += ids.length;

    if (ids.length === 0) {
      return;
    }

    const sample = ids.slice(0, SAMPLE_SIZE).join(', ');
    const rest = ids.length > SAMPLE_SIZE ? `, and ${ids.length - SAMPLE_SIZE} more` : '';

    console.log(`  ${item.table}: ${ids.length} ${item.description}`);
    console.log(`    ids: ${sample}${rest}`);
  });

  return total;
};

const confirmBackup = async () => {
  if (!process.stdin.isTTY) {
    throw new Error('Refusing to delete without a terminal to confirm the backup on');
  }

  const answer = await read({
    prompt: 'Have you created a backup of this database? Type "yes" to continue: ',
  });

  if (answer.trim().toLowerCase() !== 'yes') {
    throw new Error('Aborted, nothing was deleted');
  }
};

(async () => {
  const manager = await connect();
  const { db, client } = manager;
  try {
    const isApplying = process.argv.includes('--apply');

    const removableIds = [];
    for (const item of REMOVABLE) {
      removableIds.push(await findOrphans(db, item));
    }

    const reportableIds = [];
    for (const item of REPORTABLE) {
      reportableIds.push(await findOrphans(db, item));
    }

    console.log('Removable orphaned records:');
    const removableTotal = report(REMOVABLE, removableIds);

    if (removableTotal === 0) {
      console.log('  none');
    }

    console.log('\nOther inconsistencies (reported only, never deleted by this script):');

    if (report(REPORTABLE, reportableIds) === 0) {
      console.log('  none');
    }

    if (!isApplying) {
      console.log('\nDry run, nothing was deleted. Pass --apply to delete the removable records.');
      return;
    }

    if (removableTotal === 0) {
      return;
    }

    console.log('');
    await confirmBackup();

    const deleted = await transact(manager, async () => {
      let count = 0;
      for (const [index, item] of REMOVABLE.entries()) {
        const ids = await findOrphans(db, item, removableIds[index]);
        if (ids.length > 0) {
          const result = await db
            .collection(item.table)
            .deleteMany({ _id: { $in: ids } }, sessionOptions());
          count += result.deletedCount;
        }
      }
      return count;
    });

    console.log(`\nDeleted ${deleted} orphaned records.`);
  } finally {
    await client.close();
  }
})().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
