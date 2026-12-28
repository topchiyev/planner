const { constants, promises: fs } = require('node:fs');
const { dirname } = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { setTimeout: delay } = require('node:timers/promises');

// A synchronous SQLite busy timeout would stall unrelated MCP calls and stdin.
const acquire = async (db, deadline) => {
  try {
    db.exec('BEGIN IMMEDIATE');
  } catch (error) {
    if (error.errcode !== 5) throw error; // SQLITE_BUSY
    if (performance.now() >= deadline) throw new Error('Planner MCP credential lock timed out.');
    await delay(50);
    await acquire(db, deadline);
  }
};

// The credential inode changes on rename. Never unlink the sibling: SQLite's
// reserved lock is released by close or process death, even after SIGKILL.
const withCredentialLock = async (filename, action) => {
  const directory = dirname(filename);
  await fs.mkdir(directory, { recursive: true, mode: 0o700 });
  const parent = await fs.stat(directory);
  // SQLite reopens by path. Require a trusted directory and a private inode.
  /* eslint-disable no-bitwise */
  if (parent.uid !== process.getuid() || parent.mode & 0o022) {
    throw new Error('Use a private Planner MCP credential directory.');
  }
  const path = `${filename}.lock`;
  const flags = constants.O_CREAT | constants.O_RDWR | constants.O_NOFOLLOW | constants.O_NONBLOCK;
  const file = await fs.open(path, flags, 0o600);
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.nlink !== 1 || stat.uid !== process.getuid() || stat.mode & 0o077) {
      throw new Error('Invalid Planner MCP credential lock.');
    }
  } finally {
    await file.close();
  }
  /* eslint-enable no-bitwise */

  const db = new DatabaseSync(path);
  try {
    await acquire(db, performance.now() + 15000);
    return await action();
  } finally {
    db.close();
  }
};

module.exports = withCredentialLock;
