const { collection } = require('../db/mongo');

const pageSize = 15;

// Match authorizeRead's card/list placement rule before computing a page boundary.
const validPlacement = [
  { $lookup: { from: 'list', localField: 'list_id', foreignField: '_id', as: 'parent' } },
  { $unwind: '$parent' },
  { $match: { $expr: { $eq: ['$parent.board_id', '$board_id'] } } },
];

// Start from scoped cards and use the comment (card_id, _id) index. Unwind
// immediately so Mongo can stream the join even on very large threads.
const commentStages = (pattern, after) => [
  {
    $lookup: {
      from: 'comment',
      localField: '_id',
      foreignField: 'card_id',
      pipeline: [{ $match: { ...after, text: pattern } }, { $project: { _id: 1 } }],
      as: 'hit',
    },
  },
  { $unwind: '$hit' },
  { $replaceWith: '$hit' },
];

const searchPage = async (type, scope, { pattern, ticketCode, includeContent }, afterId) => {
  const after = afterId ? { _id: { $gt: afterId } } : {};
  const comment = type === 'comment';
  const match = [{ name: pattern }];
  if (type === 'card') {
    if (ticketCode) match.push({ ticket_code: ticketCode });
    if (includeContent) match.push({ description: pattern });
  }
  const pipeline = [
    { $match: comment ? scope : { $and: [scope, after, { $or: match }] } },
    ...(comment || type === 'card' ? validPlacement : []),
    ...(comment ? commentStages(pattern, after) : []),
    { $project: { _id: 1 } },
    { $sort: { _id: 1 } },
    { $limit: pageSize + 1 },
  ];
  try {
    const rows = await collection(comment ? 'card' : type)
      .aggregate(pipeline, { maxTimeMS: 5000 })
      .toArray();
    const ids = rows.slice(0, pageSize).map((row) => row._id);
    return { ids, next: rows.length > pageSize ? ids[pageSize - 1] : null };
  } catch (error) {
    if (error.code !== 50) throw error;
    const toolMessage = 'Search timed out. Narrow the query or specify a board.';
    throw Object.assign(new Error(toolMessage), { toolMessage });
  }
};

module.exports = { searchPage };
