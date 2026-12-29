/* eslint-disable no-console */
const fs = require('node:fs/promises');
const path = require('node:path');
const dotenv = require('dotenv');
const { connect } = require('./mongo');
const { checkProjects, upgradeProjects, UpgradeError } = require('./project-upgrade');

const run = async (...args) => {
  const [mode, review, flag] = args;
  const acknowledge = flag === '--acknowledge-admin-read';
  if (
    !(mode === '--check' && args.length === 1) &&
    !(mode === '--apply' && /^[a-f0-9]{64}$/.test(review) && args.length === (acknowledge ? 3 : 2))
  ) {
    throw new UpgradeError(
      'Usage: node db/upgrade-projects.js --check | --apply REVIEW [--acknowledge-admin-read]',
    );
  }
  const lock = path.resolve(__dirname, '../.planner-lifecycle.lock');
  const handle = await fs.open(lock, 'wx', 0o600).catch(() => {
    throw new UpgradeError(
      'Cannot acquire the Planner lifecycle lock. Stop Planner and check README recovery steps.',
    );
  });
  try {
    await handle.writeFile(`${process.pid}\n`);
    dotenv.config({ path: path.resolve(__dirname, '../.env'), quiet: true });
    const { client, db } = await connect();
    try {
      if (mode === '--apply') await upgradeProjects(db, review, acknowledge);
      const report = await checkProjects(db);
      console.log(JSON.stringify(report, null, 2));
      if (Object.keys(report.problems).length)
        throw new UpgradeError(
          'Unsafe relationships or order. Do not start Planner; see README recovery steps.',
        );
    } finally {
      await client.close();
    }
  } finally {
    await handle.close();
    await fs.unlink(lock);
  }
};

run(...process.argv.slice(2)).catch((error) => {
  console.error(
    error instanceof UpgradeError
      ? error.message
      : 'Project upgrade failed. Keep Planner stopped, check database connectivity and follow README recovery steps.',
  );
  process.exitCode = 1;
});
