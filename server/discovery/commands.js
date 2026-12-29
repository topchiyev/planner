const { collection, generateIds, sessionOptions, transaction } = require('../db/mongo');
const { check } = require('./errors');
const tabs = require('../project-tabs');
const creation = require('../project-creation');
const { scope, present, validId } = require('./access');
const { journal, kinds } = require('./journal');
const workspace = require('./workspace');
const interviews = require('./interviews');
const knowledge = require('./knowledge');
const files = require('./files');
const inbox = require('./inbox');

const commands = {
  ...workspace.commands,
  ...interviews.commands,
  ...knowledge.commands,
  ...files.commands,
};
const managerActions = ['settings', 'addMember', 'removeMember'];
const preparation = [
  'saveTopic',
  'saveQuestion',
  'setRespondents',
  'moveQuestion',
  'batch',
  'addSource',
  'detachSource',
  'saveDocument',
  'snapshot',
  'linkCard',
  'unlinkCard',
];

const canEditMemberRoleDescription = ({ user, discovery, isManager, isMember }, userId) =>
  ['draft', 'active', 'completed'].includes(discovery.status) &&
  (isManager || (isMember && user.id === userId));

const authorize = (access, action, data) => {
  const { discovery, isManager, isMember, user } = access;
  if (action === 'setMemberRoleDescription') {
    check(discovery.status !== 'archived', 409, 'Archived');
    check(canEditMemberRoleDescription(access, data.userId), 403, 'Self or manager required');
    return;
  }
  if (managerActions.includes(action)) {
    check(
      isManager || (action === 'removeMember' && isMember && data.userId === user.id),
      403,
      'Manager required',
    );
    if (action === 'settings') check(discovery.status !== 'archived', 409, 'Archived');
    return;
  }
  check(isMember || (action === 'removeComment' && isManager), 403, 'Membership required');
  if (discovery.status === 'draft') {
    check(preparation.includes(action), 409, 'Activate before interviewing');
    if (action === 'batch')
      check(
        Array.isArray(data.items) &&
          data.items.every(
            (item) => item && ['saveQuestion', 'setRespondents'].includes(item.action),
          ),
        409,
        'Activate before publication',
      );
  } else if (discovery.status === 'completed') {
    check(
      action === 'snapshot' || (action === 'saveDocument' && data.type === 'findings'),
      409,
      'Reopen before editing',
    );
  } else {
    check(discovery.status === 'active', 409, 'Archived');
  }
};

// Write the authority rows in the same snapshot as the head update so revocation
// either follows this command or forces a retry with fresh permissions.
const lockActor = async (user) => {
  const row = await collection('user_account').findOneAndUpdate(
    { _id: user.id, is_deactivated: { $ne: true } },
    { $inc: { discovery_guard: 1 } },
    { ...sessionOptions(), returnDocument: 'after', projection: { role: 1 } },
  );
  check(row, 403, 'Account unavailable');
  return { id: user.id, role: row.role };
};

const lockManager = async (user, projectId) => {
  const result = await collection('project_manager').updateOne(
    { project_id: projectId, user_id: user.id },
    { $inc: { discovery_guard: 1 } },
    sessionOptions(),
  );
  check(result.matchedCount, 404, 'Project not found');
};

const create = async (user, data, creationKey) => {
  const { projectId, title, description = '', objective = '', scope: bounds = '' } = data;
  check(validId(projectId) && typeof title === 'string' && title.trim() && title.length <= 256);
  check(
    [description, objective, bounds].every(
      (value) => typeof value === 'string' && value.length <= 65536,
    ),
  );
  if (creationKey === undefined) await lockManager(user, projectId);
  const receipt = await creation.begin({
    userId: user.id,
    projectId,
    kind: 'discovery',
    key: creationKey,
    payload: { title, description, objective, scope: bounds },
  });
  const project = await Project.qm.getOneById(projectId);
  check(project, 404, 'Project not found');
  if (receipt.id) {
    const existing = await collection('discovery').findOne(
      { _id: receipt.id, projectId },
      { ...sessionOptions(), projection: { revision: 1 } },
    );
    check(existing, 404, 'Discovery not found');
    return { replay: { id: receipt.id, revision: existing.revision, result: { id: receipt.id } } };
  }
  const [id] = await generateIds(1);
  const row = {
    _id: id,
    projectId,
    title: title.trim(),
    description,
    objective,
    scope: bounds,
    status: 'draft',
    revision: 0,
    createdAt: new Date(),
  };
  await collection('discovery').insertOne(row, sessionOptions());
  await tabs.place(projectId, { type: 'discovery', id });
  await receipt.finish(id);
  return {
    discovery: present(row),
    project,
    isMember: true,
    isManager: true,
    canInvite: sails.helpers.users.isAdminOrProjectOwner(user),
  };
};

const recipients = async (ctx) => {
  const members = await ctx.all('member');
  const scoper = sails.helpers.projects.makeScoper.with({ record: ctx.project });
  const full = await scoper.getUserIdsWithFullProjectVisibility();
  return [...new Set([...full, ...members.map((m) => m.userId)])];
};

const invalidate = (ids) => {
  ids.forEach((id) => sails.sockets.broadcast(`user:${id}`, 'discoveryUpdate', {}));
};

const execute = async (actor, id, action, data = {}, options = {}) => {
  check(
    typeof action === 'string' && (action === 'create' || Object.hasOwn(commands, action)),
    400,
    'Unknown command',
  );
  check(data && typeof data === 'object' && !Array.isArray(data));
  check(action !== 'addSource' || options.internal === true, 403);
  const response = await transaction(async () => {
    const user = await lockActor(actor);
    const creating = action === 'create';
    const access = creating ? await create(user, data, options.creationKey) : await scope(user, id);
    if (!creating) {
      if (access.isManager) await lockManager(user, access.discovery.projectId);
      authorize({ ...access, user }, action, data);
      check(
        options.expectedRevision === access.discovery.revision,
        409,
        'Discovery changed; refresh',
      );
    }
    if (options.revalidateGrant) await options.revalidateGrant();
    if (access.replay) return { ids: [], outcome: access.replay };
    const { ctx, commit, alerts } = journal(
      access,
      user,
      { ...options, settings: action === 'settings' },
      data.reason,
    );
    let result;
    if (creating) {
      await ctx.put('member', { userId: user.id, projectId: ctx.discovery.projectId });
      result = { id: ctx.discovery.id };
    } else {
      result = await commands[action](ctx, data);
    }
    await commit();
    await inbox.notify(ctx, alerts);
    const ids = await recipients(ctx);
    if (action === 'removeMember') ids.push(data.userId);
    return { ids, outcome: { id: ctx.discovery.id, revision: ctx.revision, result } };
  });
  invalidate(response.ids);
  return response.outcome;
};

const destroy = async (actor, id, { expectedRevision, confirm }) => {
  check(confirm === true, 400, 'Confirmation required');
  const { ids, uploaded } = await transaction(async () => {
    const user = await lockActor(actor);
    const access = await scope(user, id);
    check(access.isManager, 403, 'Manager required');
    await lockManager(user, access.discovery.projectId);
    check(expectedRevision === access.discovery.revision, 409, 'Discovery changed; refresh');
    const { ctx } = journal(access, user, {});
    const notify = await recipients(ctx);
    const removed = await collection('discovery').deleteOne(
      { _id: id, revision: expectedRevision },
      sessionOptions(),
    );
    check(removed.deletedCount, 409);
    await tabs.touch(access.discovery.projectId);
    const released = await files.cleanup(id);
    // Session queries must be sequential.
    // eslint-disable-next-line no-restricted-syntax
    for (const kind of [...kinds, 'draft', 'version', 'stage', 'alert']) {
      // eslint-disable-next-line no-await-in-loop
      await collection(`discovery_${kind}`).deleteMany({ discoveryId: id }, sessionOptions());
    }
    return { ids: notify, uploaded: released };
  });
  if (uploaded?.length) sails.helpers.utils.removeUnreferencedUploadedFiles(uploaded);
  invalidate(ids);
  return { id };
};

module.exports = { execute, destroy, canEditMemberRoleDescription };
