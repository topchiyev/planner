import { spawn } from 'node:child_process';
import { createReadStream } from 'node:fs';
import { open } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { createInterface } from 'node:readline';
import { postgresCommand, expectedMigrations } from './planka-schema.mjs';
import { MigrationError } from './planka-source.mjs';
import catalog from './planka-v231-catalog.json' with { type: 'json' };

const require = createRequire(new URL('../server/package.json', import.meta.url));
const { Long } = require('mongodb');
const { seedDefaults, workspaceCollections } = require('./db/schema');
const known = new Set([...workspaceCollections, ...Object.keys(seedDefaults())]);
const engine = new Set(['migration', 'migration_lock']);
// Keep old browser grants as records, not as usable credentials on the clone.
const retired = new Set(['notification_service', 'session', 'trusted_device']);
export const liveTables = Object.keys(catalog).filter(
  (table) => !engine.has(table) && !retired.has(table),
);
const types = {
  userAvatar: ['protected/user-avatars', 'user_avatars'],
  backgroundImage: ['protected/background-images', 'background_images'],
  attachment: ['private/attachments', 'attachments'],
};
const fail = (message) => {
  throw new MigrationError(message);
};
const identifier = (value) => {
  if (!/^[A-Za-z0-9_$]+$/u.test(value)) fail('Unsupported PostgreSQL identifier.');
  return `"${value}"`;
};
const normalizeCatalog = (value) =>
  JSON.stringify(
    Object.entries(value)
      .sort()
      .map(([table, columns]) => [table, Object.entries(columns).sort()]),
  );

export function assertCatalog(actual) {
  if (
    !actual ||
    normalizeCatalog(actual) !== normalizeCatalog(catalog) ||
    liveTables.some((table) => !known.has(table))
  ) {
    fail('The Planka application catalog differs from the supported 2.3.1 schema.');
  }
}

function extendedJson(line) {
  return JSON.parse(line, (_key, value, context) => {
    // Upstream JSON fields normally use string IDs. Preserve exact integers
    // when PostgreSQL JSON contains a numeric ID outside JS precision instead.
    if (
      typeof value === 'number' &&
      !Number.isSafeInteger(value) &&
      /^-?\d+$/u.test(context.source)
    )
      return context.source;
    return value;
  });
}

function query(schema) {
  const prefix = `${identifier(schema)}.`;
  const catalogQuery = `SELECT json_object_agg(table_name, columns) FROM (
    SELECT table_name, json_object_agg(column_name, udt_name) AS columns
    FROM information_schema.columns WHERE table_schema = '${schema}' GROUP BY table_name
  ) AS tables`;
  const selections = Object.entries(catalog)
    .filter(([table]) => !engine.has(table))
    .map(([table, columns]) => {
      const select = Object.entries(columns)
        .map(([column, type]) =>
          type === 'int8'
            ? `${identifier(column)}::text AS ${identifier(column)}`
            : identifier(column),
        )
        .join(',');
      return `SELECT json_build_array('${table}', row_to_json(r)) FROM (SELECT ${select} FROM ${prefix}${identifier(table)} ORDER BY id) AS r;`;
    });
  return `\\set FETCH_COUNT 100
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout = '5min';
SELECT json_build_array('catalog', (${catalogQuery}));
SELECT json_build_array('ledger', (SELECT json_agg(name ORDER BY name COLLATE "C") FROM ${prefix}migration), (SELECT json_agg(is_locked) FROM ${prefix}migration_lock));
${selections.join('\n')}
SELECT json_build_array('end');
ROLLBACK;
`;
}

export async function captureSnapshot(source, schema, target, signal) {
  const [bin, args, { input, ...options }] = postgresCommand(source, query(schema));
  const out = await open(target, 'wx', 0o600);
  const child = spawn(bin, args, { ...options, stdio: ['pipe', 'pipe', 'ignore'], signal });
  const done = new Promise((resolve) => {
    child.once('error', () => resolve(-1));
    child.once('close', (code) => resolve(code));
  });
  child.stdin.on('error', () => {});
  child.stdin.end(input);
  try {
    await analyze(readLines(child.stdout), async (line) => out.writeFile(`${line}\n`));
    if ((await done) !== 0)
      fail('The read-only Planka snapshot was interrupted or could not be read.');
    await out.sync();
  } finally {
    if (child.exitCode === null && child.signalCode === null) child.kill();
    await done;
    await out.close();
  }
}

function readLines(stream) {
  return createInterface({ input: stream, crlfDelay: Infinity });
}
export function records(file) {
  return readLines(createReadStream(file));
}

export function mapRow(table, row) {
  const shape = Object.hasOwn(catalog, table) ? catalog[table] : null;
  if (
    !shape ||
    engine.has(table) ||
    !row ||
    Object.keys(row).length !== Object.keys(shape).length ||
    !Object.keys(shape).every((key) => Object.hasOwn(row, key))
  )
    fail('The Planka snapshot has an unmapped record.');
  if (typeof row.id !== 'string' || !row.id || (shape.id === 'int8' && !/^[1-9]\d*$/u.test(row.id)))
    fail('The Planka snapshot contains an invalid record identifier.');
  const doc = { _id: row.id };
  for (const [key, type] of Object.entries(shape)) {
    if (key === 'id') continue;
    const value = row[key];
    if (value === null) doc[key] = null;
    else if (type === 'timestamp') {
      const date = new Date(`${value}Z`);
      if (Number.isNaN(date.getTime())) fail('The Planka snapshot contains an invalid timestamp.');
      doc[key] = date;
    } else if (type === 'int8') {
      if (typeof value !== 'string' || !/^\d+$/u.test(value))
        fail('The Planka snapshot contains an invalid 64-bit field.');
      doc[key] =
        table === 'storage_usage' || (table === 'uploaded_file' && key === 'size')
          ? Long.fromString(value)
          : value;
    } else if (type === 'float8' || type === 'int4') {
      if (typeof value !== 'number' || !Number.isFinite(value))
        fail('The Planka snapshot contains an invalid numeric field.');
      doc[key] = value;
    } else doc[key] = value;
  }
  return doc;
}

// Required live relationships. History and trash can contain previous IDs after
// deletion; preserve those source IDs without inventing replacement relationships.
const links = {
  board: { project_id: 'project' },
  list: { board_id: 'board' },
  card: { board_id: 'board', list_id: 'list' },
  task_list: { card_id: 'card' },
  task: { task_list_id: 'task_list' },
  attachment: { card_id: 'card' },
  comment: { card_id: 'card' },
  label: { board_id: 'board' },
  card_label: { card_id: 'card', label_id: 'label' },
  card_membership: { card_id: 'card', user_id: 'user_account' },
  card_subscription: { card_id: 'card', user_id: 'user_account' },
  board_membership: { project_id: 'project', board_id: 'board', user_id: 'user_account' },
  board_subscription: { board_id: 'board', user_id: 'user_account' },
  project_manager: { project_id: 'project', user_id: 'user_account' },
  project_favorite: { project_id: 'project', user_id: 'user_account' },
  background_image: { project_id: 'project' },
  base_custom_field_group: { project_id: 'project' },
  custom_field_group: { board_id: 'board', card_id: 'card' },
  custom_field_value: {
    card_id: 'card',
    custom_field_group_id: 'custom_field_group',
    custom_field_id: 'custom_field',
  },
};

const segment = (value) => {
  if (
    typeof value !== 'string' ||
    !value ||
    value === '.' ||
    value === '..' ||
    /[\\/\0\r\n]/u.test(value)
  )
    fail('A file reference contains an unsafe key.');
  return value;
};

export async function analyze(lines, retain = async () => {}) {
  let stage = 0;
  let highest = 1_000_000_000_000_000_000n;
  const sets = Object.fromEntries(
    Object.keys(catalog)
      .filter((key) => !engine.has(key))
      .map((key) => [key, new Set()]),
  );
  const references = [];
  const owners = new Map();
  const managers = new Map();
  const managed = new Set();
  const boards = new Map();
  const boardParents = new Map();
  const boardMembers = [];
  const relationships = new Set();
  const fileRecords = new Map();
  const fileRefs = new Map();
  const files = new Map();
  const totals = { user_avatars: 0n, background_images: 0n, attachments: 0n };
  let storage;
  const recordMedia = (type, data, names) => {
    const fileId = segment(data.uploadedFileId);
    const [prefix] = types[type];
    const dataSize = BigInt(data.size);
    if (dataSize < 0n) fail('A Planka file has an invalid size.');
    const previous = fileRefs.get(fileId);
    if (previous && (previous.type !== type || previous.size !== dataSize))
      fail('Conflicting Planka file references.');
    fileRefs.set(fileId, { type, size: dataSize, count: (previous?.count || 0) + 1 });
    for (const [index, name] of names.entries()) {
      const key = [prefix, fileId, ...name.map(segment)].join('/');
      const size = index === 0 ? dataSize : null;
      if (files.has(key) && files.get(key) !== size) fail('Conflicting Planka file keys.');
      files.set(key, size);
    }
  };
  for await (const line of lines) {
    if (Buffer.byteLength(line) > 16_000_000)
      fail('A Planka snapshot record exceeds Planner storage limits.');
    let item;
    try {
      item = extendedJson(line);
    } catch (error) {
      fail('The Planka snapshot is not readable.');
    }
    if (!Array.isArray(item)) fail('The Planka snapshot is not readable.');
    const [table, row, lock] = item;
    if (stage === 0 && table === 'catalog') {
      assertCatalog(row);
      stage = 1;
    } else if (stage === 1 && table === 'ledger') {
      if (
        JSON.stringify(row) !== JSON.stringify(expectedMigrations) ||
        JSON.stringify(lock) !== '[0]'
      )
        fail('Source schema changed during snapshot capture.');
      stage = 2;
    } else if (stage === 2 && table === 'end') stage = 3;
    else if (stage === 2 && Object.hasOwn(sets, table)) {
      const doc = mapRow(table, row);
      if (sets[table].has(doc._id)) fail('The Planka snapshot contains duplicate identifiers.');
      sets[table].add(doc._id);
      if (catalog[table].id === 'int8' && BigInt(doc._id) > highest) highest = BigInt(doc._id);
      for (const [field, target] of Object.entries(links[table] || {}))
        if (doc[field] !== null) references.push([target, doc[field]]);
      if (table === 'internal_config' && doc.active_users_limit !== null)
        fail('The Planka active-user limit changed after preflight.');
      if (table === 'project' && doc.owner_project_manager_id !== null)
        owners.set(doc._id, doc.owner_project_manager_id);
      if (['board_membership', 'project_manager', 'project_favorite'].includes(table)) {
        const parent = table === 'board_membership' ? doc.board_id : doc.project_id;
        const key = JSON.stringify([table, parent, doc.user_id]);
        if (!parent || !doc.project_id || !doc.user_id || relationships.has(key))
          fail('A Planka membership, favorite or manager relationship is invalid.');
        relationships.add(key);
        if (table === 'board_membership') boardMembers.push([doc.board_id, doc.project_id]);
      }
      if (table === 'project_manager') {
        managers.set(doc._id, doc.project_id);
        managed.add(doc.project_id);
      }
      if (table === 'board') {
        if (!doc.project_id || doc.position === null) fail('A Planka board placement is missing.');
        boardParents.set(doc._id, doc.project_id);
        if (!boards.has(doc.project_id)) boards.set(doc.project_id, []);
        boards.get(doc.project_id).push({ id: doc._id, position: doc.position });
      }
      if (table === 'storage_usage') storage = doc;
      if (table === 'uploaded_file') fileRecords.set(doc._id, doc);
      if (table === 'user_account' && doc.avatar) {
        const { extension } = doc.avatar;
        recordMedia('userAvatar', doc.avatar, [
          [`original.${extension}`],
          [`cover-180.${extension}`],
        ]);
      }
      if (table === 'background_image')
        recordMedia('backgroundImage', { uploadedFileId: doc.uploaded_file_id, size: row.size }, [
          [`original.${doc.extension}`],
          [`outside-360.${doc.extension}`],
        ]);
      if (table === 'attachment' && doc.type === 'file') {
        const names = [[doc.data.filename]];
        if (doc.data.image)
          for (const size of [360, 720])
            names.push(['thumbnails', `outside-${size}.${doc.data.image.thumbnailsExtension}`]);
        recordMedia('attachment', doc.data, names);
      }
    } else fail('The Planka snapshot records are incomplete or out of order.');
    await retain(line);
  }
  if (
    stage !== 3 ||
    ['config', 'internal_config', 'storage_usage'].some(
      (table) => sets[table].size !== 1 || !sets[table].has('1'),
    )
  )
    fail('The Planka snapshot is incomplete or has invalid singleton settings.');
  if (references.some(([table, id]) => !sets[table].has(id)))
    fail('A required Planka workspace relationship is missing.');
  for (const [board, project] of boardMembers)
    if (boardParents.get(board) !== project)
      fail('A Planka board membership references a different project.');
  for (const [project, owner] of owners)
    if (managers.get(owner) !== project)
      fail('A Planka owner does not reference a manager of the same project.');
  if (managed.size !== sets.project.size) fail('A Planka project has no manager.');
  const boardRanks = new Map();
  for (const group of boards.values()) {
    group.sort((a, b) => a.position - b.position || (a.id < b.id ? -1 : 1));
    group.forEach(({ id }, index) => boardRanks.set(id, (index + 1) * 65536));
  }
  for (const [id, ref] of fileRefs) {
    const file = fileRecords.get(id);
    if (
      !file ||
      file.type !== ref.type ||
      file.size.toBigInt() !== ref.size ||
      file.references_total !== ref.count
    )
      fail('Planka file metadata and reference totals do not match.');
  }
  for (const [id, file] of fileRecords) {
    if (
      !Object.hasOwn(types, file.type) ||
      (!fileRefs.has(id) && ![null, 0].includes(file.references_total))
    )
      fail('A Planka storage record has no matching references.');
    totals[types[file.type][1]] += file.size.toBigInt();
  }
  const total = Object.values(totals).reduce((sum, size) => sum + size, 0n);
  for (const [key, expected] of Object.entries({ ...totals, total }))
    if (storage[key]?.toBigInt() !== expected)
      fail('Planka storage usage does not match its uploaded files.');
  if (highest >= 9_223_372_036_854_775_807n)
    fail('No Planner ID sequence space remains above the imported identifiers.');
  return {
    highest,
    files,
    privateProjects: owners.size,
    boardRanks,
    counts: Object.fromEntries(Object.entries(sets).map(([key, value]) => [key, value.size])),
  };
}

// Keep the capture verbatim. Only this projection is written and verified in Planner.
export async function* mappedRecords(file, snapshot) {
  const { boardRanks } = snapshot ?? (await analyze(records(file)));
  for await (const line of records(file)) {
    const [table, row] = extendedJson(line);
    if (!liveTables.includes(table)) continue;
    const doc = mapRow(table, row);
    if (table === 'project') {
      delete doc.owner_project_manager_id;
      doc.tabs_revision = 0;
    } else if (table === 'board') {
      if (!boardRanks.has(doc._id)) fail('An imported board has no verified placement.');
      doc.navigation_rank = boardRanks.get(doc._id);
    }
    yield [table, doc];
  }
}
