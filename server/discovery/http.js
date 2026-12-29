const fs = require('node:fs/promises');
const service = require('./index');
const { scope } = require('./access');
const { DiscoveryError, check } = require('./errors');
const interviews = require('./interviews');
const knowledge = require('./knowledge');
const files = require('./files');
const inbox = require('./inbox');

const attachment = (res, { filename, mimeType }) => {
  res.attachment(filename);
  res.set('Content-Type', mimeType || 'application/octet-stream');
  res.set('X-Content-Type-Options', 'nosniff');
};

const handlers = {
  index: ({ currentUser, query }) => service.list(currentUser, query),
  create: ({ currentUser, body, currentSession }) =>
    service.execute(currentUser, null, 'create', body, {
      channel: currentSession ? 'browser' : 'api',
      creationKey: body?.creationKey,
    }),
  show: ({ currentUser, params, query }) => service.read(currentUser, params.id, query),
  command: ({ currentUser, params, body, currentSession }) => {
    const { action, data, expectedRevision } = body;
    check(action !== 'create');
    return service.execute(currentUser, params.id, action, data, {
      expectedRevision,
      channel: currentSession ? 'browser' : 'api',
    });
  },
  delete: ({ currentUser, params, body }) => service.destroy(currentUser, params.id, body),
  'list-drafts': ({ currentUser, params, query }) =>
    interviews.listDrafts(currentUser, params.id, query),
  'get-draft': ({ currentUser, params }) =>
    interviews.getDraft(currentUser, params.id, params.questionId),
  'save-draft': ({ currentUser, params, body }) =>
    interviews.saveDraft(currentUser, params.id, params.questionId, body),
  notifications: ({ currentUser }) => inbox.list(currentUser),
  'mark-read': ({ currentUser, params, body }) =>
    inbox.read(currentUser, params.id, body.throughRevision),
  upload: async (req) => {
    check(!req.isSocket && req.currentSession, 403, 'Browser upload required');
    const { id } = req.params;
    const access = await scope(req.currentUser, id);
    check(access.isMember, 403, 'Membership required');
    const uploads = await sails.helpers.utils.receiveFile(req.file('file')).catch(() => {
      throw new DiscoveryError(422, 'Upload failed');
    });
    const [file, ...extra] = uploads;
    if (extra.length) {
      await Promise.all(uploads.map((entry) => fs.rm(entry.fd, { force: true })));
      throw new DiscoveryError(400, 'Send one file');
    }
    check(file, 400, 'No file uploaded');
    const { questionId, expectedRevision } = req.body;
    const item = await files.upload(req.currentUser, id, file, questionId || null, {
      channel: 'browser',
      expectedRevision: Number(expectedRevision),
    });
    return { item };
  },
  download: async (req, res) => {
    check(!req.isSocket);
    const { id, fileId } = req.params;
    const source = await files.download(req.currentUser, id, fileId, {
      preview: req.query.preview === 'true',
      channel: req.currentSession ? 'browser' : 'api',
    });
    attachment(res, source);
    source.stream.on('error', () => res.destroy()).pipe(res);
  },
  export: async (req, res) => {
    check(!req.isSocket);
    const report = await knowledge.exportFindings(
      req.currentUser,
      req.params.id,
      req.query.format,
      req.query.snapshotId,
    );
    attachment(res, report);
    res.send(report.buffer);
  },
};

module.exports = (name) => async (req, res) => {
  try {
    res.set('Cache-Control', 'private, no-store');
    const body = await handlers[name](req, res);
    if (body !== undefined) res.json(body);
  } catch (error) {
    if (error.name === 'DiscoveryError') {
      res.status(error.status).json({ message: error.message, status: error.status });
    } else {
      res.serverError(error);
    }
  }
};
