const assert = require('node:assert/strict');

const { collection, transaction } = require('../../../db/mongo');

describe('MongoDB persistence', () => {
  let user;
  let board;
  let list;
  let card;

  before(async () => {
    user = await User.qm.createOne({
      email: 'mongo@example.test',
      name: 'Owner',
      role: User.Roles.ADMIN,
    });
    const { project } = await Project.qm.createOne(
      {
        name: 'Persistence test',
        type: Project.Types.PRIVATE,
      },
      { user },
    );
    ({ board } = await Board.qm.createOne(
      {
        projectId: project.id,
        position: 1,
        name: 'Mongo board',
      },
      { user },
    ));
    list = await List.qm.createOne({
      boardId: board.id,
      type: List.Types.ACTIVE,
      position: 10,
      name: 'List',
    });
    card = await Card.qm.createOne({
      boardId: board.id,
      listId: list.id,
      name: 'Main card',
      type: Card.Types.PROJECT,
      position: 5,
    });
  });

  it('creates a project manager, board membership and system lists', async () => {
    const membership = await BoardMembership.findOne({ boardId: board.id, userId: user.id });
    assert.equal(membership.role, BoardMembership.Roles.EDITOR);
    const lists = await List.find({ boardId: board.id });
    assert.deepEqual(
      new Set(lists.map(({ type }) => type)),
      new Set([List.Types.ARCHIVE, List.Types.TRASH, List.Types.ACTIVE]),
    );
    assert.equal(await ProjectManager.count({ projectId: board.projectId, userId: user.id }), 1);
  });

  it('rolls back Waterline mutations across collections', async () => {
    await assert.rejects(
      transaction(async () => {
        await Card.updateOne(card.id).set({ name: 'Temporary' });
        await Comment.create({ cardId: card.id, userId: user.id, text: 'Not committed' });
        throw new Error('force rollback');
      }),
      /force rollback/,
    );

    assert.equal((await Card.findOne(card.id)).name, 'Main card');
    assert.equal(await Comment.count({ cardId: card.id }), 0);
  });

  it('maintains comment and file reference counts and exact byte totals', async () => {
    const size = '9007199254740993';
    const comment = await Comment.qm.createOne({ cardId: card.id, userId: user.id, text: 'Hello' });
    assert.equal((await Card.findOne(card.id)).commentsTotal, 1);
    await Comment.qm.deleteOne(comment.id);
    assert.equal((await Card.findOne(card.id)).commentsTotal, 0);

    const file = await UploadedFile.qm.createOne({ type: UploadedFile.Types.ATTACHMENT, size });
    assert.equal(file.size, size);
    assert.equal((await StorageUsage.findOne(StorageUsage.MAIN_ID)).total, size);
    const attachment = await Attachment.qm.createOne({
      cardId: card.id,
      type: Attachment.Types.FILE,
      name: 'File',
      data: { uploadedFileId: file.id },
    });
    assert.equal((await UploadedFile.findOne(file.id)).referencesTotal, 1);
    const { uploadedFile } = await Attachment.qm.deleteOne(attachment.id);
    assert.equal(uploadedFile.referencesTotal, null);
    assert.equal(uploadedFile.size, size);
    await UploadedFile.qm.deleteOne(file.id);
    assert.equal((await StorageUsage.findOne(StorageUsage.MAIN_ID)).total, '0');
  });

  it('rolls back a batch if a document violates a unique index', async () => {
    await assert.rejects(
      async () =>
        User.createEach([
          { email: 'batch@example.test', name: 'Batch user', role: User.Roles.ADMIN },
          { email: user.email, name: 'Duplicate', role: User.Roles.ADMIN },
        ]),
      { code: 'E_UNIQUE', attrNames: ['email'] },
    );
    assert.equal(await User.count({ email: 'batch@example.test' }), 0);
  });

  it('keeps one custom field value when writes race', async () => {
    const [customFieldGroupId, customFieldId] = await sails.helpers.utils.generateIds(2);
    const key = { cardId: card.id, customFieldGroupId, customFieldId };
    const [first, second] = await Promise.all(
      ['One', 'Two'].map((content) => CustomFieldValue.qm.createOrUpdateOne({ ...key, content })),
    );
    assert.equal(first.id, second.id);
    assert.equal(await CustomFieldValue.count(key), 1);
    assert.equal([first, second].filter(({ updatedAt }) => updatedAt === null).length, 1);
  });

  it('updates linked tasks in the same list-state transaction', async () => {
    const tasks = await TaskList.create({
      cardId: card.id,
      name: 'Checklist',
      position: 1,
    }).fetch();
    const task = await Task.create({
      taskListId: tasks.id,
      linkedCardId: card.id,
      name: 'Linked',
      position: 1,
    }).fetch();
    await List.qm.updateOne(list.id, { type: List.Types.CLOSED });
    assert.equal((await Card.findOne(card.id)).isClosed, true);
    assert.equal((await Task.findOne(task.id)).isCompleted, true);
  });

  it('maps MongoDB uniqueness errors to the correct model field', async () => {
    await User.updateOne(user.id).set({ username: 'board-owner' });
    await assert.rejects(
      User.qm.createOne({
        email: 'unique@example.test',
        username: 'board-owner',
        name: 'Duplicate',
        role: User.Roles.ADMIN,
      }),
      { code: 'E_UNIQUE', attrNames: ['username'] },
    );
  });

  it('serializes competing writes when there is one active account slot', async () => {
    const active = await User.count({ isDeactivated: false });
    await InternalConfig.qm.updateOneMain({ activeUsersLimit: active + 1 });
    try {
      const results = await Promise.allSettled(
        ['first', 'second'].map((name) =>
          User.qm.createOne({ email: `${name}@limit.test`, name, role: User.Roles.ADMIN }),
        ),
      );
      assert.equal(results.filter(({ status }) => status === 'fulfilled').length, 1);
      const rejected = results.find(({ status }) => status === 'rejected');
      assert.equal(rejected.reason.message, 'activeLimitReached');
      assert.equal(await User.count({ isDeactivated: false }), active + 1);
    } finally {
      await InternalConfig.qm.updateOneMain({ activeUsersLimit: null });
    }
  });

  it('allocates unique consecutive decimal ids across concurrent reservations', async () => {
    const batches = await Promise.all(
      Array.from({ length: 10 }, () => sails.helpers.utils.generateIds(3)),
    );
    const ids = batches.flat();
    assert.equal(new Set(ids).size, ids.length);
    assert.match(ids[0], /^\d{19}$/);
    batches.forEach(([first, second, third]) =>
      assert.equal(
        BigInt(first) + 1n === BigInt(second) && BigInt(second) + 1n === BigInt(third),
        true,
      ),
    );
    assert.equal(await collection('planner_sequence').countDocuments(), 1);
  });
});
