#!/usr/bin/env node
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { detectSource, MigrationError, plannerBundle } from './planka-source.mjs';
import { verifySchema } from './planka-schema.mjs';
import { verifyRestartEnvironment } from './planka-restart.mjs';
import { preflight } from './planka-preflight.mjs';
import { migrate } from './planka-migrate.mjs';

const usage =
  'Usage: node scripts/migrate-planka.mjs --detect|--preflight|--abort|--start-only\n       node scripts/migrate-planka.mjs --migrate --confirm-exclusive-source\n       node scripts/migrate-planka.mjs --resume [--acknowledge-admin-access <capture-token>]';
const args = process.argv.slice(2);
const [mode, option, acknowledgement] = args;
const approvedResume =
  mode === '--resume' &&
  args.length === 3 &&
  option === '--acknowledge-admin-access' &&
  /^[a-f0-9]{64}$/u.test(acknowledgement);
const operational = ['--migrate', '--resume', '--abort', '--start-only'].includes(mode);
if (args.length === 1 && ['--help', '-h'].includes(mode)) {
  console.log(usage);
} else if (
  mode === '--migrate'
    ? args.length !== 2 || args[1] !== '--confirm-exclusive-source'
    : !approvedResume &&
      (args.length !== 1 || (!operational && !['--detect', '--preflight'].includes(mode)))
) {
  console.error(usage);
  process.exitCode = 2;
} else {
  try {
    const require = createRequire(new URL('../server/package.json', import.meta.url));
    const { parse } = require('dotenv');
    const bundle = plannerBundle(
      fileURLToPath(new URL('../', import.meta.url)),
      parse,
      process.env,
    );
    const source = detectSource(process.env, parse);
    if (operational) {
      const controller = new AbortController();
      const stop = () => controller.abort();
      process.on('SIGTERM', stop);
      process.on('SIGINT', stop);
      try {
        const result = await migrate(
          bundle,
          source,
          mode.slice(2),
          controller.signal,
          acknowledgement,
        );
        if (result)
          console.log(
            `Verified independent deployments: Planka ${result.source} | Planner ${result.planner}`,
          );
        else console.log('Discarded incomplete staging; no Planner data was published.');
      } finally {
        process.removeListener('SIGTERM', stop);
        process.removeListener('SIGINT', stop);
      }
    } else if (mode === '--preflight') {
      verifyRestartEnvironment(source);
      verifySchema(source, undefined, { checkRestart: !source.pauseSource });
      await preflight(bundle, source);
      console.log(
        'Preflight passed: destination is clean and endpoints and storage are independent. No import was performed.',
      );
    } else {
      verifySchema(source);
      console.log(
        `Detected native Planner and Planka Community 2.3.1 (${source.method}); migration ledger verified. No import was performed.`,
      );
    }
  } catch (error) {
    console.error(
      error instanceof MigrationError
        ? error.message
        : 'Unable to inspect the declared installation or Planner bundle. Check file permissions and run ./build.sh for Planner.',
    );
    process.exitCode = 1;
  }
}
