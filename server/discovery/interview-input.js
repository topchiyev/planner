const { z } = require('zod');

const { check } = require('./errors');

const parse = (schema, input) => {
  const result = schema.safeParse(input);
  check(result.success, 400, 'Invalid interview fields or limits');
  return result.data;
};

const id = z
  .string()
  .max(128)
  .regex(/^[A-Za-z0-9_-]+$/);
const version = z.int().positive();
const position = z.number().min(-Number.MAX_SAFE_INTEGER).max(Number.MAX_SAFE_INTEGER);
const required = (max) => z.string().max(max).trim().min(1);
const optional = (max) => z.string().max(max).optional();
const distinct = (items) => new Set(items).size === items.length;
const ids = (max) => z.array(id).max(max).refine(distinct);
const mentions = ids(100).default([]);
const placement = {
  topicId: id,
  parentId: id.nullable().optional(),
  position: position.optional(),
};
const optionList = z.array(required(500)).max(100).refine(distinct);
const saveQuestion = z.strictObject({
  id: id.optional(),
  ...placement,
  prompt: required(20000),
  type: z.enum(['text', 'single', 'multiple', 'yesNo']),
  options: optionList.optional(),
  reopen: z.literal(true).optional(),
});
const publish = z.strictObject({ questionIds: ids(100).min(1) });
const reason = required(10000).optional();
const conclusion = z.strictObject({
  text: required(50000),
  evidence: z
    .array(z.strictObject({ answerId: id, revision: version }))
    .min(1)
    .max(100),
  reason,
});
const response = {
  promptVersion: version,
  text: optional(50000),
  choices: optionList.optional(),
  alternative: optional(20000),
  explanation: optional(50000),
  fileIds: ids(20).optional(),
};

const inputs = {
  saveTopic: z.strictObject({
    id: id.optional(),
    title: required(500),
    introduction: z.string().max(50000).optional(),
    position: position.optional(),
  }),
  saveQuestion,
  publish,
  moveQuestion: z.strictObject({ questionId: id, ...placement, position }),
  transition: z.strictObject({
    questionId: id,
    state: z.enum(['open', 'clarification', 'resolved', 'obsolete']),
    reason,
    conclusion: conclusion.optional(),
    branch: z.boolean().optional(),
    replacementId: id.optional(),
    mentionUserIds: mentions,
  }),
  batch: z.strictObject({
    items: z
      .array(
        z.discriminatedUnion('action', [
          z.strictObject({ action: z.literal('saveQuestion'), data: saveQuestion }),
          z.strictObject({ action: z.literal('publish'), data: publish }),
        ]),
      )
      .min(1)
      .max(20),
  }),
  answer: z.strictObject({ questionId: id, ...response, draftVersion: version.optional() }),
  comment: z.strictObject({
    id: id.optional(),
    answerId: id,
    text: required(20000),
    mentionUserIds: mentions,
  }),
  removeComment: z.strictObject({ commentId: id }),
};

const draft = z.strictObject({
  version: z.int().nonnegative(),
  content: z.strictObject({ questionId: id.optional(), ...response }),
});

module.exports = { parse, inputs, draft, id };
