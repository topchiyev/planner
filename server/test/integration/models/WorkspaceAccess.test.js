const assert = require('node:assert/strict');
const request = require('supertest');

const {
  hasBoardRead,
  getProjectReadScope,
  getWorkspaceReadScope,
} = require('../../../utils/workspace-access');

describe('Shared workspace visibility', () => {
  it('uses the same private-project and board membership checks as REST', async () => {
    const [owner, viewer] = await Promise.all([
      User.qm.createOne({ email: 'mcp-owner@example.test', name: 'Owner', role: User.Roles.ADMIN }),
      User.qm.createOne({
        email: 'mcp-viewer@example.test',
        name: 'Viewer',
        role: User.Roles.BOARD_USER,
      }),
    ]);
    const { project } = await Project.qm.createOne(
      { name: 'Private project', type: Project.Types.PRIVATE },
      { user: owner },
    );
    const allowed = await Board.create({
      projectId: project.id,
      name: 'Visible board',
      position: 100,
    }).fetch();
    const hidden = await Board.create({
      projectId: project.id,
      name: 'Hidden board',
      position: 200,
    }).fetch();
    await BoardMembership.qm.createOne({
      boardId: allowed.id,
      projectId: project.id,
      userId: viewer.id,
      role: BoardMembership.Roles.VIEWER,
    });

    assert.equal(await hasBoardRead(viewer, allowed.id, project), true);
    assert.equal(await hasBoardRead(viewer, hidden.id, project), false);
    assert.equal((await getProjectReadScope(viewer, project)).full, false);
    assert.deepEqual(
      (await getWorkspaceReadScope(viewer)).partialBoards.map(({ id }) => id),
      [allowed.id],
    );

    const { token } = sails.helpers.utils.createJwtToken(viewer.id, new Date(), 60 * 60);
    await Session.qm.createOne({
      userId: viewer.id,
      accessToken: token,
      remoteAddress: '127.0.0.1',
    });
    const api = request(sails.hooks.http.app);
    await api.get(`/api/boards/${allowed.id}`).set('Authorization', `Bearer ${token}`).expect(200);
    await api.get(`/api/boards/${hidden.id}`).set('Authorization', `Bearer ${token}`).expect(404);
  });
});
