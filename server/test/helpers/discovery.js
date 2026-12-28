const { randomUUID } = require('node:crypto');
const { execute, read, destroy } = require('../../discovery');
const { scope } = require('../../discovery/access');

const account = (name, role = User.Roles.BOARD_USER) =>
  User.qm.createOne({
    email: `${randomUUID()}@example.test`,
    name,
    role,
  });

const fixture = async () => {
  const manager = await account('Manager', User.Roles.ADMIN);
  const member = await account('Member');
  const other = await account('Other');
  const { project } = await Project.qm.createOne(
    { name: 'Registration', type: Project.Types.PRIVATE },
    { user: manager },
  );
  const { id: discoveryId } = await execute(manager, null, 'create', {
    projectId: project.id,
    title: 'Discovery',
  });
  const run = async (action, data = {}, user = manager, options = {}) => {
    const { discovery } = await scope(manager, discoveryId);
    if (action === 'delete')
      return destroy(user, discoveryId, { expectedRevision: discovery.revision, ...data });
    const { result } = await execute(user, discoveryId, action, data, {
      expectedRevision: discovery.revision,
      ...options,
    });
    return result;
  };
  await run('addMember', { userId: member.id });
  await run('settings', { status: 'active' });
  return {
    manager,
    member,
    other,
    project,
    discoveryId,
    run,
    read: (user = manager, query = {}) => read(user, discoveryId, query),
  };
};

module.exports = { account, fixture };
