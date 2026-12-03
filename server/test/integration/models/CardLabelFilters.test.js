const assert = require('node:assert/strict');

describe('Card filters on MongoDB', () => {
  let listId;
  let boardId;
  let included;
  let excluded;
  let membershipUserId;
  let cards;

  before(async () => {
    [boardId, listId, included, excluded, membershipUserId] =
      await sails.helpers.utils.generateIds(5);
    cards = await Card.createEach(
      ['Frontend task', 'Backend task', 'Frontend unlabelled', 'Docs'].map((name) => ({
        boardId,
        listId,
        name,
        type: Card.Types.PROJECT,
        listChangedAt: '2026-01-01T00:00:00.000Z',
      })),
    ).fetch();
    await CardLabel.createEach([
      { cardId: cards[0].id, labelId: included },
      { cardId: cards[1].id, labelId: included },
      { cardId: cards[1].id, labelId: excluded },
    ]);
    await CardMembership.create({ cardId: cards[0].id, userId: membershipUserId });
    const taskList = await TaskList.create({
      cardId: cards[2].id,
      position: 1,
      name: 'Tasks',
    }).fetch();
    await Task.create({
      taskListId: taskList.id,
      assigneeUserId: membershipUserId,
      position: 1,
      name: 'Assigned task',
    });
  });

  const assertCards = async (filters, expected) => {
    const found = await Card.qm.getByEndlessListId(listId, filters);
    assert.deepEqual(
      found.map(({ id }) => id),
      expected.map((index) => cards[index].id),
    );
  };

  it('includes matching labels and returns newest IDs first', () =>
    assertCards({ labelIds: [included] }, [1, 0]));

  it('excludes a card with any excluded label and retains unlabelled cards', () =>
    assertCards({ excludedLabelIds: [excluded] }, [3, 2, 0]));

  it('combines inclusion and exclusion', () =>
    assertCards({ labelIds: [included], excludedLabelIds: [excluded] }, [0]));

  it('matches literal search and search expressions with label filters', async () => {
    await assertCards({ search: 'task', excludedLabelIds: [included] }, []);
    await assertCards({ search: '/^frontend', excludedLabelIds: [included] }, [2]);
    await assertCards({ search: '/[' }, []);
  });

  it('includes members and task assignees without duplicates', () =>
    assertCards({ userIds: [membershipUserId] }, [2, 0]));

  it('uses the ID as a tiebreaker for cards with the same cursor date', () =>
    assertCards({ before: { listChangedAt: cards[1].listChangedAt, id: cards[1].id } }, [0]));
});
