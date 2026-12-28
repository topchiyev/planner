const fs = require('node:fs/promises');

const { collection, generateIds, sessionOptions, transaction } = require('../db/mongo');
const { updateReferenceGroups } = require('../db/file-references');
const { scope } = require('./access');
const { check, DiscoveryError } = require('./errors');
const storage = require('./file-storage');

const DAY = 24 * 60 * 60 * 1000;
const stages = () => collection('discovery_stage');
const validId = (id) => typeof id === 'string' && /^[1-9]\d{0,18}$/.test(id);

const owner = (user, { channel = 'browser', grantId }) => {
  check(channel === 'browser' || channel === 'mcp');
  if (channel === 'mcp') check(typeof grantId === 'string' && grantId.length, 403);
  return { userId: user.id, channel, grantId: channel === 'mcp' ? grantId : null };
};

const writable = async (user, discoveryId, questionId) => {
  const { discovery, isMember } = await scope(user, discoveryId);
  check(isMember, 403, 'Membership required');
  if (questionId === null) {
    check(['draft', 'active'].includes(discovery.status), 403, 'Sources are read-only');
    return;
  }
  check(discovery.status === 'active', 403, 'Interview is closed');
  const question = await collection('discovery_question').findOne(
    { _id: questionId, discoveryId },
    sessionOptions(),
  );
  check(question && !['draft', 'obsolete'].includes(question.state), 404, 'Question unavailable');
};

// One storage reference per immutable ID. Promotion transfers ownership; neither
// snapshots nor answer revisions duplicate the bytes or increment the counter.
const release = async (ids) => {
  const files = await updateReferenceGroups(ids, storage.storageId, -1);
  check(files.length === ids.length, 500, 'Missing Discovery file reference');
  return files.map(UploadedFile.qm.transformRowToModel);
};

// Null is terminal in file-references. Retrying deletion after a process crash
// is safe: the storage ID cannot be reused, and deleteOne accounts only once.
const purge = async (id) => {
  const manager = sails.hooks['file-manager'].getInstance();
  await manager.deleteDir(`${sails.config.custom.attachmentsPathSegment}/${id}`);
  await UploadedFile.qm.deleteOne(id);
};

const discard = async (filter) => {
  const files = await transaction(async () => {
    const stage = await stages().findOneAndDelete(filter, sessionOptions());
    return stage ? release([stage._id]) : [];
  });
  if (files[0]?.referencesTotal === null) await purge(files[0].id);
};

const reserve = async (stage) => {
  await transaction(async () => {
    const { size, mimeType } = stage.metadata;
    const available = await sails.helpers.utils.getAvailableStorage();
    check(available === null || size <= available, 413, 'Storage limit reached');
    await UploadedFile.qm.createOne({
      id: storage.storageId(stage._id),
      type: UploadedFile.Types.ATTACHMENT,
      referencesTotal: 1,
      size: String(size),
      mimeType,
    });
    // In-flight writes are not workspace files yet. A concurrent deletion cannot
    // remove a directory while the file manager is still writing into it.
    await stages().insertOne(stage, sessionOptions());
  });
};

const finishStage = (user, stage, revalidateGrant) =>
  transaction(async () => {
    const { _id, targetId: discoveryId, questionId, metadata } = stage;
    // Serialize with deletion and membership changes without a public revision.
    const head = collection('discovery');
    const locked = await head.updateOne(
      { _id: discoveryId },
      { $set: { stageLock: _id } },
      sessionOptions(),
    );
    check(locked.matchedCount, 404, 'Discovery unavailable');
    await writable(user, discoveryId, questionId);
    if (revalidateGrant) await revalidateGrant();
    const result = await stages().updateOne(
      { _id, targetId: discoveryId, expiresAt: { $gt: new Date() } },
      { $set: { discoveryId }, $unset: { targetId: '' } },
      sessionOptions(),
    );
    check(result.matchedCount, 409, 'Upload expired');
    await head.updateOne({ _id: discoveryId }, { $unset: { stageLock: '' } }, sessionOptions());
    return { id: _id, ...metadata, questionId, userId: user.id };
  });

const uploadPath = async (user, discoveryId, file, questionId = null, options = {}) => {
  check(validId(discoveryId) && (questionId === null || validId(questionId)));
  const identity = owner(user, options);
  await writable(user, discoveryId, questionId);
  check(typeof file?.name === 'string' && file.name.trim() && file.name.length <= 255);
  const stat = await fs.lstat(file.path);
  const max = Math.min(sails.config.custom.maxUploadFileSize || 1024 ** 3, 1024 ** 3);
  check(stat.isFile() && stat.size > 0);
  check(stat.size <= max, 413, 'File too large');
  const { preview, metadata } = await storage.inspect(file.path, file.name, stat.size);
  const [id] = await generateIds(1);
  const stage = {
    _id: id,
    targetId: discoveryId,
    questionId,
    ...identity,
    metadata,
    expiresAt: new Date(Date.now() + DAY),
  };
  await reserve(stage);
  try {
    await storage.save(id, file.path, preview);
    // Both promotion paths must revalidate inside every transaction attempt.
    if (questionId !== null) return await finishStage(user, stage, options.revalidateGrant);
    // Lazy import: the command registry itself loads this module.
    // eslint-disable-next-line global-require
    const { execute } = require('./index');
    const { result } = await execute(
      user,
      discoveryId,
      'addSource',
      { sourceId: id },
      {
        ...options,
        internal: true,
      },
    );
    return result;
  } catch (error) {
    // Also safe after an uncertain commit: a promoted file has no pending row.
    await discard({ _id: id, targetId: discoveryId });
    throw error;
  }
};

const upload = async (user, discoveryId, file, questionId, options) => {
  try {
    return await uploadPath(
      user,
      discoveryId,
      { path: file.fd, name: file.filename },
      questionId,
      options,
    );
  } finally {
    await fs.rm(file.fd, { force: true });
  }
};

const promote = async (ctx, id, questionId) => {
  check(validId(id));
  const stage = await stages().findOneAndDelete(
    {
      _id: id,
      ...owner(ctx.user, ctx),
      [questionId === null ? 'targetId' : 'discoveryId']: ctx.discovery.id,
      questionId,
      expiresAt: { $gt: new Date() },
    },
    sessionOptions(),
  );
  check(stage, 400, 'Invalid or expired attachment');
  return ctx.put('source', { id, ...stage.metadata, userId: ctx.user.id, questionId });
};

const commands = {
  addSource: (ctx, { sourceId }) => promote(ctx, sourceId, null),
  async detachSource(ctx, { sourceId }) {
    check(validId(sourceId));
    const source = await ctx.get('source', sourceId);
    check(source && source.questionId === null, 404, 'Source not found');
    await ctx.remove('source', sourceId);
    return { id: sourceId };
  },
};

const attach = async (ctx, fileIds, questionId) => {
  check(validId(questionId) && Array.isArray(fileIds) && fileIds.length <= 20);
  const ids = new Set(fileIds);
  check(ids.size === fileIds.length && fileIds.every(validId));
  const current = await ctx.all('source', { userId: ctx.user.id, questionId });
  // MongoDB transactions require sequential writes. A retained current file can
  // be reused on this answer, never on a different question or by another user.
  // eslint-disable-next-line no-restricted-syntax
  for (const source of current) {
    // eslint-disable-next-line no-await-in-loop
    if (!ids.delete(source.id)) await ctx.remove('source', source.id);
  }
  // eslint-disable-next-line no-restricted-syntax
  for (const id of ids) {
    // eslint-disable-next-line no-await-in-loop
    await promote(ctx, id, questionId);
  }
};

const download = async (user, discoveryId, fileId, options = {}) => {
  check(validId(discoveryId) && validId(fileId), 404, 'File not found');
  const identity = owner(user, options);
  const { isMember } = await scope(user, discoveryId);
  const version = await collection('discovery_version').findOne(
    { discoveryId, kind: 'source', entityId: fileId, 'record.id': fileId },
    sessionOptions(),
  );
  let source = version?.record;
  if (!source && isMember) {
    const stage = await stages().findOne(
      { _id: fileId, discoveryId, ...identity, expiresAt: { $gt: new Date() } },
      sessionOptions(),
    );
    if (stage) source = { id: fileId, ...stage.metadata };
  }
  const { preview, range } = options;
  check(source && (!preview || source.previewSize), 404, 'File not found');
  if (range) {
    check(
      Number.isSafeInteger(range.start) &&
        Number.isSafeInteger(range.end) &&
        range.start >= 0 &&
        range.start <= range.end &&
        range.end < (preview ? source.previewSize : source.size),
      416,
      'Invalid range',
    );
  }
  try {
    return await storage.open(source, preview, range);
  } catch (error) {
    throw new DiscoveryError(404, 'File not found');
  }
};

// Every snapshot points into this same version stream. Never inventory just
// the current projection, or count every snapshot as a physical copy.
const inventory = async (discoveryId) => {
  check(validId(discoveryId));
  const versions = await collection('discovery_version')
    .find(
      { discoveryId, kind: 'source', record: { $ne: null } },
      {
        ...sessionOptions(),
        projection: { entityId: 1 },
      },
    )
    .toArray();
  const staged = await stages()
    .find({ discoveryId }, { ...sessionOptions(), projection: { _id: 1 } })
    .toArray();
  return [...new Set([...versions.map((v) => v.entityId), ...staged.map((s) => s._id)])];
};

// Read-only maintenance check; use with writers stopped during backup/restore.
const audit = async (discoveryId) => {
  const ids = await inventory(discoveryId);
  const issues = [];
  // eslint-disable-next-line no-restricted-syntax
  for (const id of ids) {
    // eslint-disable-next-line no-await-in-loop
    const file = await UploadedFile.findOne(storage.storageId(id));
    if (!file || file.type !== UploadedFile.Types.ATTACHMENT || !file.referencesTotal) {
      issues.push({ id, issue: 'missingReference' });
    } else {
      // eslint-disable-next-line no-await-in-loop
      const size = await storage.originalSize(id);
      if (size !== Number(file.size)) issues.push({ id, issue: 'missingOrTruncatedOriginal' });
    }
  }
  return { checked: ids.length, issues };
};

// Call inside the workspace deletion transaction BEFORE deleting version rows.
const cleanup = async (discoveryId) => {
  const ids = await inventory(discoveryId);
  await stages().deleteMany({ discoveryId }, sessionOptions());
  return release(ids);
};

const sweep = async () => {
  // A denied prefix must not starve other files. Defer failures to the
  // back of the next eligible batch and report them after both queues run.
  let failure;
  const pending = await collection('uploaded_file')
    .find(
      {
        _id: /^discovery-\d{20}$/,
        references_total: { $type: 'null' },
        updated_at: { $lt: new Date(Date.now() - 600000) },
      },
      { projection: { _id: 1 } },
    )
    .sort({ updated_at: 1, _id: 1 })
    .limit(100)
    .toArray();
  // eslint-disable-next-line no-restricted-syntax
  for (const { _id } of pending) {
    try {
      // eslint-disable-next-line no-await-in-loop
      await purge(_id);
    } catch (error) {
      failure = failure || error;
      // eslint-disable-next-line no-await-in-loop
      await collection('uploaded_file').updateOne(
        { _id, references_total: { $type: 'null' } },
        { $set: { updated_at: new Date() } },
      );
    }
  }
  const expired = { expiresAt: { $lte: new Date() } };
  const rows = await stages()
    .find(expired, { projection: { _id: 1 } })
    .sort({ expiresAt: 1, _id: 1 })
    .limit(100)
    .toArray();
  // eslint-disable-next-line no-restricted-syntax
  for (const { _id } of rows) {
    try {
      // eslint-disable-next-line no-await-in-loop
      await discard({ _id, ...expired });
    } catch (error) {
      // Discard commits before touching storage: a failed purge is now
      // owned by the terminal queue, not a restorable stage.
      failure = failure || error;
    }
  }
  if (failure) throw failure;
};

const startCleanup = () => {
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try {
      await sweep();
    } catch (error) {
      sails.log.error('Discovery file cleanup failed');
    } finally {
      running = false;
    }
  };
  run();
  const timer = setInterval(run, 60000);
  timer.unref();
  sails.once('lower', () => clearInterval(timer));
  return timer;
};

module.exports = {
  upload,
  uploadPath,
  download,
  commands,
  attach,
  audit,
  cleanup,
  sweep,
  startCleanup,
};
