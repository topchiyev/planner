const { expect } = require('chai');

const mongo = require('../../../db/mongo');
const inbox = require('../../../discovery/inbox');
const { fixture } = require('../../helpers/discovery');

const unread = async (user, discoveryId) =>
  (await inbox.list(user)).items.filter((item) => item.discoveryId === discoveryId);

describe('Discovery inbox', function suite() {
  this.timeout(30000);

  it('groups a publication, excludes self, and leaves later changes unread', async () => {
    const { run, discoveryId, manager, member } = await fixture();
    const questionIds = [];
    const topicIds = [];
    const { sendWebhooks } = sails.helpers.utils;
    const original = sendWebhooks.with;
    const events = [];
    sendWebhooks.with = ({ event }) => events.push(event);
    try {
      // Each command needs the revision committed by the previous one.
      /* eslint-disable no-await-in-loop */
      for (let i = 0; i < 3; i += 1) {
        const topic = await run('saveTopic', { title: `Topic ${i}`, position: i + 1 });
        topicIds.push(topic.id);
        for (let j = 0; j < 4; j += 1) {
          const question = await run('saveQuestion', {
            topicId: topic.id,
            prompt: `Question ${j}`,
            position: j + 1,
            type: 'text',
          });
          questionIds.push(question.id);
        }
      }
      /* eslint-enable no-await-in-loop */
      await run('publish', { questionIds });
      const publications = (await unread(member, discoveryId)).filter((a) => a.type === 'publish');
      expect(publications).to.have.length(1);
      expect(publications[0].count).to.equal(12);
      expect(publications[0].topicIds).to.have.members(topicIds);
      expect(await unread(manager, discoveryId)).to.have.length(0);

      const beforeAnswer = await unread(member, discoveryId);
      const answer = await run('answer', {
        questionId: questionIds[0],
        promptVersion: 1,
        text: 'Yes',
      });
      expect(await unread(member, discoveryId)).to.deep.equal(beforeAnswer);
      await run('comment', {
        answerId: answer.id,
        text: 'Please check',
        mentionUserIds: [member.id],
      });
      await inbox.read(member, discoveryId, publications[0].revision);
      const remaining = await unread(member, discoveryId);
      expect(remaining.map((a) => a.type)).to.deep.equal(['mention']);
      expect(remaining[0].questionId).to.equal(questionIds[0]);

      const next = await run('saveQuestion', {
        topicId: topicIds[0],
        prompt: 'Follow-up',
        position: 5,
        type: 'text',
      });
      // Independent requests: a concurrent publish must survive the displayed watermark.
      await Promise.all([
        inbox.read(member, discoveryId, remaining[0].revision),
        run('publish', { questionIds: [next.id] }),
      ]);
      const later = await unread(member, discoveryId);
      expect(later.map((a) => a.type)).to.deep.equal(['publish']);
      expect(later[0].count).to.equal(1);

      await run('comment', { answerId: answer.id, text: 'OK' }, member);
      expect((await unread(manager, discoveryId)).map((a) => a.type)).to.deep.equal(['comment']);
      expect(events).to.have.length(0);
    } finally {
      sendWebhooks.with = original;
    }
  });

  it('deduplicates retries even after reading, and never revives a former membership', async () => {
    const { run, read, discoveryId, manager, member, other } = await fixture();
    const { item } = await read();
    const ctx = {
      user: manager,
      discovery: item,
      revision: item.revision,
      all: (kind) =>
        mongo
          .collection(`discovery_${kind}`)
          .find({ discoveryId }, mongo.sessionOptions())
          .map(({ _id, ...record }) => ({ id: _id, ...record }))
          .toArray(),
    };
    const send = () =>
      mongo.transaction(() =>
        inbox.notify(ctx, [
          { type: 'reopen', userIds: [member.id, member.id, manager.id, other.id] },
        ]),
      );
    await send();
    await send();
    const alerts = await unread(member, discoveryId);
    expect(alerts.filter((a) => a.type === 'reopen').map((a) => a.count)).to.deep.equal([1]);
    expect(await unread(manager, discoveryId)).to.have.length(0);
    expect(await unread(other, discoveryId)).to.have.length(0);
    await inbox.read(member, discoveryId, item.revision);
    await send();
    expect(await unread(member, discoveryId)).to.have.length(0);

    await run('settings', { title: 'New name' });
    ctx.revision = (await read()).item.revision;
    await send();
    expect(await unread(member, discoveryId)).to.have.length(1);
    await run('removeMember', { userId: member.id });
    expect(await unread(member, discoveryId)).to.have.length(0);
    await run('addMember', { userId: member.id });
    expect((await unread(member, discoveryId)).map((a) => a.type)).to.deep.equal(['invite']);
  });
});
