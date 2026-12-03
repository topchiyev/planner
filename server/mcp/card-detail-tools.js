// Controller definitions are loaded after Sails has installed its model globals.
/* eslint-disable global-require */
const { z } = require('zod');

const { writeTool } = require('./write-command');
const { id, idempotencyKey, position, name } = require('./card-tools');

const checklistFields = {
  position: position.optional(),
  name: z.string().trim().min(1).max(128).optional(),
  showOnFrontOfCard: z.boolean().optional(),
  hideCompletedTasks: z.boolean().optional(),
};
const isCompleted = z.boolean().optional();
const text = z.string().trim().min(1).max(32768);
const customFieldLocator = { cardId: id, customFieldGroupId: id, customFieldId: id };

const cardDetailTools = [
  writeTool({
    name: 'add_card_label',
    description: 'Apply an existing board label to one card.',
    action: () => require('../api/controllers/card-labels/create'),
    schema: { cardId: id, labelId: id },
    destructive: false,
  }),
  writeTool({
    name: 'remove_card_label',
    description: 'Remove a label association without deleting the board label.',
    action: () => require('../api/controllers/card-labels/delete'),
    schema: { cardId: id, labelId: id },
  }),
  writeTool({
    name: 'add_card_assignee',
    description: 'Assign one existing board member to a card.',
    action: () => require('../api/controllers/card-memberships/create'),
    schema: { cardId: id, userId: id },
    destructive: false,
  }),
  writeTool({
    name: 'remove_card_assignee',
    description: 'Unassign one user from a card without removing their board membership.',
    action: () => require('../api/controllers/card-memberships/delete'),
    schema: { cardId: id, userId: id },
  }),
  writeTool({
    name: 'add_card_comment',
    description: 'Post a comment on a card. Planner board comment permissions apply.',
    action: () => require('../api/controllers/comments/create'),
    type: 'comment',
    schema: { cardId: id, text, idempotencyKey },
    destructive: false,
  }),
  writeTool({
    name: 'edit_card_comment',
    description: 'Edit a card comment where Planner permits it.',
    action: () => require('../api/controllers/comments/update'),
    schema: { id, text },
  }),
  writeTool({
    name: 'remove_card_comment',
    description: 'Delete an individual card comment where Planner permits it.',
    action: () => require('../api/controllers/comments/delete'),
    schema: { id },
  }),
  writeTool({
    name: 'add_card_checklist',
    description: 'Add a checklist to a card.',
    action: () => require('../api/controllers/task-lists/create'),
    type: 'checklist',
    schema: {
      ...checklistFields,
      cardId: id,
      name: checklistFields.name.unwrap(),
      position,
      idempotencyKey,
    },
    destructive: false,
  }),
  writeTool({
    name: 'edit_card_checklist',
    description: 'Update the checklist name, ordering, or display options.',
    action: () => require('../api/controllers/task-lists/update'),
    schema: { id, ...checklistFields },
  }),
  writeTool({
    name: 'remove_card_checklist',
    description: 'Delete one checklist and its tasks from a card.',
    action: () => require('../api/controllers/task-lists/delete'),
    schema: { id },
  }),
  writeTool({
    name: 'add_checklist_task',
    description: 'Add a task to one card checklist.',
    action: () => require('../api/controllers/tasks/create'),
    type: 'task',
    schema: { taskListId: id, name, position, isCompleted, idempotencyKey },
    destructive: false,
  }),
  writeTool({
    name: 'edit_checklist_task',
    description: 'Edit or move a task to another checklist on the same card.',
    action: () => require('../api/controllers/tasks/update'),
    schema: {
      id,
      taskListId: id.optional(),
      name: name.optional(),
      position: position.optional(),
      assigneeUserId: id.nullable().optional(),
      isCompleted,
    },
  }),
  writeTool({
    name: 'remove_checklist_task',
    description: 'Delete one task from a card checklist.',
    action: () => require('../api/controllers/tasks/delete'),
    schema: { id },
  }),
  writeTool({
    name: 'set_card_custom_field_value',
    description: 'Set one card’s value for an existing custom field.',
    action: () => require('../api/controllers/custom-field-values/create-or-update'),
    schema: { ...customFieldLocator, content: z.string().min(1).max(512) },
  }),
  writeTool({
    name: 'clear_card_custom_field_value',
    description: 'Clear one card’s custom field value without deleting the field.',
    action: () => require('../api/controllers/custom-field-values/delete'),
    schema: customFieldLocator,
  }),
];

module.exports = { cardDetailTools };
