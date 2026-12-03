const assert = require('node:assert/strict');

const request = require('supertest');

describe('POST /api/projects/:projectId/boards', () => {
  let project;
  let token;

  before(async () => {
    const user = await User.qm.createOne({
      email: 'create-board@example.test',
      name: 'Board creator',
      role: User.Roles.ADMIN,
    });
    ({ project } = await Project.qm.createOne(
      { name: 'Board creation', type: Project.Types.PRIVATE },
      { user },
    ));
    ({ token } = sails.helpers.utils.createJwtToken(user.id, new Date(), 60 * 60));
    await Session.qm.createOne({ userId: user.id, accessToken: token, remoteAddress: '127.0.0.1' });
  });

  const createBoard = () =>
    request(sails.hooks.http.app)
      .post(`/api/projects/${project.id}/boards`)
      .set('Authorization', `Bearer ${token}`);

  it('creates a board and its system lists from JSON', async () => {
    const response = await createBoard().send({ name: 'New board', position: 100 }).expect(200);
    const board = response.body.item;
    assert.equal(board.name, 'New board');
    assert.equal(board.projectId, project.id);
    assert.equal(response.body.included.boardMemberships.length, 1);
    const lists = await List.find({ boardId: board.id });
    assert.deepEqual(
      new Set(lists.map(({ type }) => type)),
      new Set([List.Types.ARCHIVE, List.Types.TRASH]),
    );
  });

  it('rejects file uploads without creating a board', async () => {
    const before = await Board.count({ projectId: project.id });
    await createBoard()
      .field('name', 'Unsupported board upload')
      .field('position', '100')
      .attach('importFile', Buffer.from('{}'), 'board.json')
      .expect(400);
    assert.equal(await Board.count({ projectId: project.id }), before);
  });
});
