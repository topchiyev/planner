const assert = require('node:assert/strict');
const { setTimeout: delay } = require('node:timers/promises');
const S3FileManager = require('../../../api/hooks/file-manager/S3FileManager');
const { collection, generateIds } = require('../../../db/mongo');
const { updateReferences } = require('../../../db/file-references');
const { storageId } = require('../../../discovery/file-storage');
const files = require('../../../discovery/files');

const total = async () => BigInt((await StorageUsage.findOne(StorageUsage.MAIN_ID)).total);

describe('Storage cleanup', () => {
  it('scopes every list page to the directory and propagates later page failures', async () => {
    const calls = [];
    const responses = [
      { IsTruncated: true, NextContinuationToken: 'next' },
      { Contents: [{ Key: '12/original' }] },
      { Errors: [{ Code: 'AccessDenied' }] },
    ];
    const manager = new S3FileManager({
      async send({ input }) {
        calls.push(input);
        return responses.shift();
      },
    });
    await assert.rejects(manager.deleteDir('12/'), /AccessDenied/);
    assert.equal(calls[0].Prefix, '12/');
    assert.equal(calls[1].Prefix, '12/');
    assert.equal(calls[1].ContinuationToken, 'next');
    assert.deepEqual(calls[2].Delete.Objects, [{ Key: '12/original' }]);
  });

  it('keeps failed objects charged until sweep succeeds and skips stale live references', async () => {
    const initial = await total();
    const [id, liveId] = (await generateIds(2)).map(storageId);
    const values = { type: UploadedFile.Types.ATTACHMENT, size: '17', referencesTotal: 1 };
    await UploadedFile.qm.createOne({ ...values, id });
    const live = await UploadedFile.qm.createOne({ ...values, id: liveId });
    const released = UploadedFile.qm.transformRowToModel(await updateReferences(id, -1));
    const prefix = `${sails.config.custom.attachmentsPathSegment}/${id}/`;
    const original = `${prefix}original`;
    const preview = `${prefix}preview.png`;
    const keys = new Set([original, preview]);
    const lists = [];
    let denied = true;
    const manager = new S3FileManager({
      async send({ input }) {
        if (input.Delete) {
          const Errors = [];
          input.Delete.Objects.forEach(({ Key }) => {
            if (Key === preview && denied) Errors.push({ Key, Code: 'AccessDenied' });
            else keys.delete(Key);
          });
          return { Errors };
        }
        if (input.Prefix !== prefix) return { Contents: [] };
        lists.push(input.Prefix);
        return { Contents: [...keys].map((Key) => ({ Key })) };
      },
    });
    const hook = sails.hooks['file-manager'];
    const { getInstance } = hook;
    const { error } = sails.log;
    const errors = [];
    hook.getInstance = () => manager;
    sails.log.error = (...args) => errors.push(args);
    try {
      sails.helpers.utils.removeUnreferencedUploadedFiles([
        { ...live, referencesTotal: null },
        released,
      ]);
      for (let i = 0; i < 100 && !errors.length; i += 1) {
        // eslint-disable-next-line no-await-in-loop
        await delay(10);
      }
      assert.equal(errors.length, 1);
      assert.match(errors[0].join(' '), /AccessDenied/);
      assert.deepEqual([...keys], [preview]);
      assert.equal((await UploadedFile.findOne(id)).referencesTotal, null);
      assert.equal(await total(), initial + 34n);
      await collection('uploaded_file').updateOne(
        { _id: id },
        { $set: { updated_at: new Date(0) } },
      );
      const [abandoned] = await generateIds(1);
      await UploadedFile.qm.createOne({ ...values, id: storageId(abandoned) });
      await collection('discovery_stage').insertOne({ _id: abandoned, expiresAt: new Date(0) });
      await assert.rejects(files.sweep(), /AccessDenied/);
      assert.equal((await UploadedFile.findOne(id)).referencesTotal, null);
      assert.equal(await UploadedFile.findOne(storageId(abandoned)), undefined);
      await files.sweep();
      assert.equal(lists.length, 2);
      denied = false;
      await collection('uploaded_file').updateOne(
        { _id: id },
        { $set: { updated_at: new Date(0) } },
      );
      await files.sweep();
      await files.sweep();
      assert.deepEqual(lists, [prefix, prefix, prefix]);
      assert.equal(keys.size, 0);
      assert.equal(await UploadedFile.findOne(id), undefined);
      assert.equal((await UploadedFile.findOne(liveId)).referencesTotal, 1);
      assert.equal(await total(), initial + 17n);

      // A successful post-commit dispatch also settles an already empty directory.
      const last = await updateReferences(liveId, -1);
      sails.helpers.utils.removeUnreferencedUploadedFiles(
        UploadedFile.qm.transformRowToModel(last),
      );
      for (let i = 0; i < 100; i += 1) {
        // eslint-disable-next-line no-await-in-loop
        if (!(await UploadedFile.findOne(liveId))) break;
        // eslint-disable-next-line no-await-in-loop
        await delay(10);
      }
      assert.equal(await UploadedFile.findOne(liveId), undefined);
      assert.equal(await total(), initial);
    } finally {
      sails.log.error = error;
      hook.getInstance = getInstance;
      await UploadedFile.qm.deleteOne(liveId);
      await UploadedFile.qm.deleteOne(id);
    }
  });
});
