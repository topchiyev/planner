const { randomUUID } = require('node:crypto');
const request = require('supertest');

const account = async (role) => {
  const user = await User.qm.createOne({
    email: `${randomUUID()}@example.test`,
    name: 'Test',
    role,
  });
  const { token } = sails.helpers.utils.createJwtToken(user.id, new Date(), 3600);
  await Session.qm.createOne({ userId: user.id, accessToken: token, remoteAddress: '127.0.0.1' });
  const authorization = `Bearer ${token}`;
  const api = request(sails.hooks.http.app);
  const call = (method, path, body) =>
    api[method](`/api/${path}`).set('Authorization', authorization).send(body);
  return { user, call, authorization };
};

const setup = async () => {
  const creator = await account(User.Roles.PROJECT_OWNER);
  const { project, projectManager } = await Project.qm.createOne(
    { name: 'Restricted title' },
    creator,
  );
  return { creator, project, projectManager, path: `projects/${project.id}` };
};

module.exports = { account, setup };
