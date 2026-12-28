const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');

const { fixture } = require('../../helpers/discovery');
const { collection, sessionOptions } = require('../../../db/mongo');
const { createSpool } = require('../../../mcp/attachment-spool');
const { discoveryTools } = require('../../../mcp/discovery-tools');
const { createOAuth } = require('../../../mcp/oauth-http');

describe('Discovery upload grant transactions', function suite() {
  this.timeout(30000);

  ['publication', 'private staging', 'answer promotion'].forEach((operation) => {
    it(`rechecks a revoked grant on ${operation} retry`, async () => {
      const { member, discoveryId, read, run } = await fixture();
      let questionId;
      if (operation !== 'publication') {
        const { id: topicId } = await run('saveTopic', { title: 'Topic' });
        const question = await run('saveQuestion', { topicId, prompt: 'Why?', type: 'text' });
        questionId = question.id;
        await run('publish', { questionIds: [questionId] });
      }
      const before = await read();
      const grant = { id: randomUUID(), clientId: randomUUID(), user: member };
      const grants = collection('mcp_oauth_grants');
      const baseUrl = 'http://localhost';
      await grants.insertOne({
        _id: grant.id,
        clientId: grant.clientId,
        userId: member.id,
        resource: `${baseUrl}/mcp`,
        grantedAt: new Date(),
        revokedAt: null,
      });
      let attempts = 0;
      let armed = operation !== 'answer promotion';
      const oauth = createOAuth({
        baseUrl,
        db: sails.getDatastore().manager.db,
        secret: randomUUID(),
        async findUser() {
          if (sessionOptions().session && attempts === 1) {
            // Block the first attempt after OAuth read its snapshot. A separate
            // writer commits revocation before the transaction can promote.
            await grants.updateOne({ _id: grant.id }, { $set: { revokedAt: new Date() } });
          }
          return member;
        },
      });
      const spool = createSpool();
      const tools = discoveryTools((...args) => {
        if (armed && sessionOptions().session) attempts += 1;
        return oauth.getGrant(...args);
      }, spool);
      const call = (name, args) => {
        const tool = tools.find((entry) => entry.name === name);
        return tool.run(grant, tool.schema.parse({ discoveryId, ...args }));
      };
      const idempotencyKey = randomUUID();
      const { uploadId } = await call('begin_discovery_upload', {
        expectedRevision: before.item.revision,
        questionId,
        filename: 'evidence.txt',
        size: 3,
        idempotencyKey,
      });
      await call('write_discovery_chunk', { uploadId, offset: 0, dataBase64: 'YWJj' });
      const finish = () => call('finish_discovery_upload', { uploadId, idempotencyKey });
      if (armed) {
        await assert.rejects(finish(), /authorization required/);
      } else {
        const { id } = await finish();
        armed = true;
        await assert.rejects(
          call('answer_discovery_question', {
            idempotencyKey: randomUUID(),
            expectedRevision: before.item.revision,
            data: { questionId, promptVersion: 1, text: 'Not shared', fileIds: [id] },
          }),
          /authorization required/,
        );
        assert.equal((await read()).answers.length, 0);
      }
      assert.ok(attempts >= 2);
      assert.equal(await spool.current(member.id), null);
      const stage = await collection('discovery_stage').findOne({ grantId: grant.id });
      assert.equal(!!stage, operation === 'answer promotion');
      const after = await read();
      assert.equal(after.item.revision, before.item.revision);
      assert.deepEqual(after.sources, before.sources);
      if (stage) await run('delete', { confirm: true });
    });
  });
});
