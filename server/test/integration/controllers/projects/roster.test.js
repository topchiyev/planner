const assert = require('node:assert/strict');
const { collection, sessionOptions, transaction } = require('../../../../db/mongo');
const { execute } = require('../../../../discovery');
const { account, setup } = require('./fixture');

const roster = async (project) =>
  (await ProjectManager.qm.getByProjectId(project.id)).map(({ userId }) => userId);

describe('Project roster and deletion', function suite() {
  this.timeout(60000);

  it('respects field, manager and recipient permissions; removing creator retains independent memberships', async () => {
    const { creator, project, projectManager, path } = await setup();
    const admin = await account(User.Roles.ADMIN);
    const manager = await account(User.Roles.PROJECT_OWNER);
    const member = await account(User.Roles.BOARD_USER);
    const grant = (actor, recipient) =>
      actor.call('post', `${path}/project-managers`, { userId: recipient.user.id });
    await grant(admin, member).expect(422);
    await grant(manager, manager).expect(404);
    await admin.call('delete', path).expect(404);
    await admin.call('patch', path, { name: 'Forbidden', isFavorite: true }).expect(403);
    assert.equal(await ProjectFavorite.count({ projectId: project.id }), 0);
    const hidden = await admin.call('patch', path, { isHidden: true }).expect(200);
    assert.equal(hidden.body.item.isHidden, true);
    await grant(admin, manager).expect(200);
    await grant(creator, manager).expect(409);
    const { board } = await Board.qm.createOne(
      { projectId: project.id, position: 100, name: 'Board' },
      creator,
    );
    const { id } = await execute(
      creator.user,
      null,
      'create',
      { projectId: project.id, title: 'Evidence' },
      { channel: 'browser' },
    );
    await manager.call('delete', `project-managers/${projectManager.id}`).expect(200);
    assert.deepEqual(await roster(project), [manager.user.id]);
    assert.ok(await BoardMembership.qm.getOneByBoardIdAndUserId(board.id, creator.user.id));
    assert.ok(
      await collection('discovery_member').findOne({ discoveryId: id, userId: creator.user.id }),
    );
    await creator.call('patch', path, { isFavorite: true, isHidden: false }).expect(403);
    await creator.call('patch', path, { isFavorite: true }).expect(200);
    assert.equal(await ProjectFavorite.count({ projectId: project.id }), 1);
    await manager.call('patch', path, { isHidden: false, name: 'Renamed' }).expect(200);
    await grant(manager, creator).expect(200);
  });

  it('serializes competing removals, never deleting the last manager', async () => {
    const { creator, project, projectManager, path } = await setup();
    const admin = await account(User.Roles.ADMIN);
    const { body } = await creator
      .call('post', `${path}/project-managers`, { userId: admin.user.id })
      .expect(200);
    const results = await Promise.all([
      creator.call('delete', `project-managers/${projectManager.id}`),
      admin.call('delete', `project-managers/${body.item.id}`),
    ]);
    assert.deepEqual(results.map(({ status }) => status).sort(), [200, 422]);
    assert.equal((await roster(project)).length, 1);
  });

  it('keeps boards, files, archived evidence and history while replacing only sole managers', async () => {
    const { creator, project, path } = await setup();
    const admin = await account(User.Roles.ADMIN);
    const second = await account(User.Roles.PROJECT_OWNER);
    const { project: other } = await Project.qm.createOne({ name: 'Two managers' }, creator);
    await ProjectManager.qm.createOne({ projectId: other.id, userId: second.user.id });
    const { board } = await Board.qm.createOne(
      { projectId: project.id, position: 10, name: 'Retained' },
      creator,
    );
    const list = await List.qm.createOne({
      boardId: board.id,
      type: List.Types.ACTIVE,
      position: 10,
      name: 'List',
    });
    const card = await Card.qm.createOne({
      boardId: board.id,
      listId: list.id,
      name: 'Work',
      type: Card.Types.PROJECT,
      position: 5,
      creatorUserId: creator.user.id,
    });
    const file = await UploadedFile.qm.createOne({
      type: UploadedFile.Types.ATTACHMENT,
      size: '0',
    });
    const attachment = await Attachment.qm.createOne({
      cardId: card.id,
      type: Attachment.Types.FILE,
      name: 'Evidence',
      data: { uploadedFileId: file.id },
      creatorUserId: creator.user.id,
    });
    const discovery = await execute(
      creator.user,
      null,
      'create',
      { projectId: project.id, title: 'Evidence' },
      { channel: 'browser' },
    );
    await execute(
      creator.user,
      discovery.id,
      'settings',
      { status: 'archived' },
      { channel: 'browser', expectedRevision: discovery.revision },
    );
    const history = () =>
      collection('discovery_version')
        .find({ discoveryId: discovery.id })
        .sort({ _id: 1 })
        .toArray();
    const before = await history();
    assert.ok(before.length);
    await admin.call('delete', `users/${creator.user.id}`).expect(200);
    assert.ok(!(await User.qm.getOneById(creator.user.id)));
    assert.deepEqual(await roster(project), [admin.user.id]);
    assert.deepEqual(await roster(other), [second.user.id]);
    assert.ok(await Board.findOne(board.id));
    assert.equal((await Card.findOne(card.id)).name, 'Work');
    assert.equal((await Attachment.findOne(attachment.id)).data.uploadedFileId, file.id);
    assert.equal((await UploadedFile.findOne(file.id)).referencesTotal, 1);
    assert.equal((await collection('discovery').findOne({ _id: discovery.id })).status, 'archived');
    assert.deepEqual(await history(), before);
    await admin.call('delete', path).expect(422);
  });

  it('rolls back account, session and every roster if the second replacement fails', async () => {
    const { creator, project, path } = await setup();
    const admin = await account(User.Roles.ADMIN);
    const { project: other } = await Project.qm.createOne({ name: 'Another' }, creator);
    const { createOne } = ProjectManager.qm;
    const { broadcast } = sails.sockets;
    const events = [];
    let attempts = 0;
    try {
      sails.sockets.broadcast = (...args) => events.push(args);
      ProjectManager.qm.createOne = (values) => {
        attempts += 1;
        if (attempts === 2) throw new Error('injected failure');
        return createOne(values);
      };
      await assert.rejects(
        async () =>
          sails.helpers.users.deleteOne.with({ record: creator.user, actorUser: admin.user }),
        /injected failure/,
      );
    } finally {
      ProjectManager.qm.createOne = createOne;
      sails.sockets.broadcast = broadcast;
    }
    assert.equal(attempts, 2);
    assert.deepEqual(events, []);
    assert.deepEqual(await roster(project), [creator.user.id]);
    assert.deepEqual(await roster(other), [creator.user.id]);
    await creator.call('patch', path, { name: 'Still managed' }).expect(200);
  });

  it('refuses deletion with a board alone, even at the low-level transactional guard', async () => {
    const { creator, project, path } = await setup();
    await creator.call('post', `${path}/boards`, { name: 'Work', position: 100 }).expect(200);
    await assert.rejects(Project.qm.deleteOne(project.id), /mustNotHaveBoards/);
    await creator.call('delete', path).expect(422);
    assert.equal(await Board.count({ projectId: project.id }), 1);
    assert.deepEqual(await roster(project), [creator.user.id]);
  });

  it('rechecks authority inside deletion after an earlier manager lookup became stale', async () => {
    const { creator, project, projectManager } = await setup();
    const admin = await account(User.Roles.ADMIN);
    await ProjectManager.qm.createOne({ projectId: project.id, userId: admin.user.id });
    await admin.call('delete', `project-managers/${projectManager.id}`).expect(200);
    const removed = await sails.helpers.projects.deleteOne.with({
      record: project,
      actorUser: creator.user,
    });
    assert.ok(!removed);
    assert.ok(await Project.qm.getOneById(project.id));
    assert.deepEqual(await roster(project), [admin.user.id]);
  });

  it('retries public deletion when a board commits after its initial snapshot', async () => {
    const { creator, project, path } = await setup();
    let resume;
    let signal;
    const paused = new Promise((resolve) => {
      signal = resolve;
    });
    const inserted = new Promise((resolve) => {
      resume = resolve;
    });
    const { destroyOne } = Project;
    let attempts = 0;
    let deletion;
    try {
      Project.destroyOne = async (...args) => {
        attempts += 1;
        assert.ok(sessionOptions().session.inTransaction());
        signal();
        await inserted;
        return destroyOne.apply(Project, args);
      };
      deletion = creator
        .call('delete', path)
        .expect(422)
        .then((response) => response);
      await Promise.race([paused, deletion]);
      await transaction(async () => {
        const lock = await collection('project').updateOne(
          { _id: project.id },
          { $inc: { tabs_revision: 1 } },
          sessionOptions(),
        );
        assert.equal(lock.matchedCount, 1);
        await Board.create({
          name: 'Committed board',
          projectId: project.id,
          position: 100,
        }).fetch();
      });
      resume();
      await deletion;
    } finally {
      resume();
      Project.destroyOne = destroyOne;
    }
    assert.ok(attempts >= 2);
    assert.equal(await Board.count({ projectId: project.id }), 1);
    assert.ok(await Project.qm.getOneById(project.id));
    assert.deepEqual(await roster(project), [creator.user.id]);
  });

  ['board', 'discovery'].forEach((kind) => {
    it(`serializes public project deletion and first ${kind} creation`, async () => {
      const { creator, project, path } = await setup();
      const create =
        kind === 'board'
          ? creator.call('post', `${path}/boards`, { name: 'First', position: 100 })
          : creator.call('post', 'discoveries', { projectId: project.id, title: 'First' });
      const [created, deleted] = await Promise.all([create, creator.call('delete', path)]);
      const exists = !!(await Project.qm.getOneById(project.id));
      assert.equal(deleted.status, exists ? 422 : 200);
      if (exists) assert.equal(created.status, 200);
      else
        assert.ok(
          [403, 404].includes(created.status),
          `unexpected creation status ${created.status}`,
        );
      const count =
        kind === 'board'
          ? await Board.count({ projectId: project.id })
          : await collection('discovery').countDocuments({ projectId: project.id });
      assert.equal(count, Number(exists));
      assert.equal((await roster(project)).length, Number(exists));
    });
  });
});
