// Navigation metadata belongs only to the project strip, not to public
// Discovery summaries, historical evidence, or versioned content updates.
const headFields = [
  'id',
  'projectId',
  'title',
  'description',
  'objective',
  'scope',
  'status',
  'revision',
  'createdAt',
  'updatedAt',
  'outstandingQuestionIds',
];

const content = (head) =>
  Object.fromEntries(
    headFields.filter((field) => Object.hasOwn(head, field)).map((field) => [field, head[field]]),
  );

module.exports = { content };
