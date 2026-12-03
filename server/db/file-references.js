const { collection, sessionOptions } = require('./mongo');

const updateReferences = (id, delta) =>
  collection('uploaded_file').findOneAndUpdate(
    { _id: id, references_total: { $gte: Math.max(0, -delta) } },
    [
      {
        $set: {
          references_total:
            delta > 0
              ? { $add: ['$references_total', delta] }
              : {
                  $cond: [
                    { $eq: ['$references_total', -delta] },
                    null,
                    { $add: ['$references_total', delta] },
                  ],
                },
          updated_at: new Date(),
        },
      },
    ],
    { ...sessionOptions(), returnDocument: 'after' },
  );

const updateReferenceGroups = async (rows, getId, direction) => {
  const countById = new Map();
  rows.forEach((row) => {
    const id = getId(row);
    countById.set(id, (countById.get(id) || 0) + 1);
  });

  const files = [];
  // MongoDB does not support parallel queries inside the same transaction.
  // eslint-disable-next-line no-restricted-syntax
  for (const [id, count] of countById) {
    // eslint-disable-next-line no-await-in-loop
    const file = await updateReferences(id, direction * count);
    if (file) files.push(file);
  }
  return files;
};

module.exports = { updateReferences, updateReferenceGroups };
