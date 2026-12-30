const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');

const { collection } = require('../../../db/mongo');
const { exportFindings } = require('../../../discovery/knowledge');
const { createSpool } = require('../../../mcp/attachment-spool');
const { discoveryTools } = require('../../../mcp/discovery-tools');
const { account, fixture } = require('../../helpers/discovery');

const upload = async (userId) => {
  // Persist the upload helper's JSON shape without creating files or changing storage totals.
  const uploadedFileId = randomUUID();
  const user = await User.updateOne(userId).set({
    avatar: { uploadedFileId, extension: 'png', size: 1234 },
  });
  const url = `${sails.config.custom.baseUrl}/user-avatars/${uploadedFileId}/cover-180.png`;
  assert.equal(sails.helpers.users.presentOne(user).avatar.thumbnailUrls.cover180, url);
  return url;
};

const participant = ({ id, name }) => ({ id, name, eligible: true });

describe('Discovery live participant thumbnails', function suite() {
  this.timeout(20000);

  it('shares only the thumbnail with Discovery-only and full readers, not board-only users', async () => {
    const { project, manager, member, other, read } = await fixture();
    const admin = await account('Nonmember', User.Roles.ADMIN);
    const board = await Board.create({
      projectId: project.id,
      name: 'Board',
      position: 100,
    }).fetch();
    await BoardMembership.qm.createOne({
      projectId: project.id,
      boardId: board.id,
      userId: other.id,
      role: BoardMembership.Roles.VIEWER,
    });
    const avatarUrl = await upload(manager.id);
    const live = await read(member);
    assert.deepEqual(
      live.members.find(({ id }) => id === manager.id),
      {
        ...participant(manager),
        avatarUrl,
      },
    );
    assert.deepEqual(
      live.members.find(({ id }) => id === member.id),
      participant(member),
    );
    assert.deepEqual((await read(admin)).members, live.members);
    await assert.rejects(read(other), { status: 404 });
  });

  it('refreshes replacements and clears without changing responsibility, revisions or alerts', async () => {
    const { member, discoveryId, run, read } = await fixture();
    const topic = await run('saveTopic', { title: 'Eligibility' });
    const question = await run('saveQuestion', {
      topicId: topic.id,
      type: 'text',
      prompt: 'Who can register?',
      respondents: { mode: 'selected', userIds: [member.id] },
    });
    await run('publish', { questionIds: [question.id] });
    const alerts = () => collection('discovery_alert').find({ discoveryId }).toArray();
    const before = await alerts();
    const baseline = await read();
    const check = async (avatarUrl) => {
      const state = await read();
      assert.deepEqual(state.item, baseline.item);
      assert.deepEqual(state.questions, baseline.questions);
      assert.equal(state.eligibilityToken, baseline.eligibilityToken);
      assert.deepEqual(
        state.members.find(({ id }) => id === member.id),
        {
          ...participant(member),
          ...(avatarUrl && { avatarUrl }),
        },
      );
    };
    await check(await upload(member.id));
    await check(await upload(member.id));
    await User.updateOne(member.id).set({ avatar: null });
    await check();
    assert.deepEqual(await alerts(), before);
  });

  it('omits photos for removed, deactivated and missing accounts', async () => {
    const { member, other, run, read } = await fixture();
    await run('addMember', { userId: other.id });
    await upload(other.id);
    await upload(member.id);
    await run('removeMember', { userId: other.id });
    await assert.rejects(read(other), { status: 404 });
    await User.qm.updateOne(member.id, { isDeactivated: true });
    const { members } = await read();
    assert.ok(!members.some(({ id }) => id === other.id));
    assert.deepEqual(
      members.find(({ id }) => id === member.id),
      {
        id: member.id,
        name: member.name,
        eligible: false,
      },
    );
    await User.destroyOne(member.id);
    assert.deepEqual(
      (await read()).members.find(({ id }) => id === member.id),
      {
        id: member.id,
        name: null,
        eligible: false,
      },
    );
  });

  it('keeps avatar data out of stored records, history, snapshots, comparisons, pages and MCP', async () => {
    const { member, discoveryId, run, read } = await fixture();
    const userId = member.id;
    await upload(userId);
    await run('saveDocument', { type: 'findings', text: 'Findings' });
    const snapshot = await run('snapshot', { title: 'Before', reason: 'Audit', summary: 'Roles' });
    const roleDescription = 'Reviewer';
    const updates = [];
    const { broadcast } = sails.sockets;
    sails.sockets.broadcast = (room, event, data) => {
      if (event === 'discoveryUpdate' && room === `user:${userId}`) updates.push(data);
    };
    try {
      await run('setMemberRoleDescription', { userId, roleDescription });
    } finally {
      sails.sockets.broadcast = broadcast;
    }
    assert.deepEqual(updates, [{}]);
    const page = await read(member, { view: 'records', section: 'members' });
    const grant = { user: member, id: randomUUID() };
    const tool = discoveryTools(async () => grant, createSpool()).find(
      ({ name }) => name === 'list_discovery_records',
    );
    const mcp = await tool.run(grant, tool.schema.parse({ discoveryId, section: 'members' }));
    assert.deepEqual(mcp.items, page.items);
    assert.deepEqual(
      page.items.find(({ id }) => id === userId),
      {
        ...participant(member),
        roleDescription,
      },
    );
    const snapshotId = snapshot.id;
    const evidence = {
      membership: await collection('discovery_member').findOne({ discoveryId, userId }),
      versions: await collection('discovery_version').find({ discoveryId }).toArray(),
      history: await read(member, { view: 'history', kind: 'member', entityId: userId }),
      snapshot: await read(member, { view: 'snapshot', snapshotId }),
      comparison: await read(member, { view: 'compare', snapshotId }),
      page,
      mcp,
    };
    assert.equal(evidence.comparison.counts.updated, 1);
    assert.doesNotMatch(JSON.stringify(evidence), /avatar|uploadedFileId|thumbnailUrls|email/i);
    const report = await exportFindings(member, discoveryId, 'md', snapshotId);
    assert.equal(report.buffer.toString(), 'Findings');
  });
});
