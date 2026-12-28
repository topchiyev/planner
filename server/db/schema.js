const { Long } = require('mongodb');

const index = (...fields) => ({ key: Object.fromEntries(fields.map((field) => [field, 1])) });
const unique = (...fields) => ({ ...index(...fields), unique: true });
const optionalUnique = (field) => ({
  ...unique(field),
  partialFilterExpression: { [field]: { $type: 'string' } },
});

const indexes = {
  user_account: [
    unique('email'),
    optionalUnique('username'),
    optionalUnique('api_key_hash'),
    index('is_deactivated', 'role'),
  ],
  session: [
    optionalUnique('access_token'),
    optionalUnique('pending_token'),
    index('user_id'),
    index('remote_address'),
  ],
  trusted_device: [index('user_id', 'expires_at')],
  project: [index('owner_project_manager_id')],
  project_manager: [unique('project_id', 'user_id'), index('user_id')],
  project_favorite: [unique('project_id', 'user_id'), index('user_id')],
  background_image: [index('project_id')],
  base_custom_field_group: [index('project_id')],
  discovery: [index('projectId', '_id')],
  discovery_member: [unique('discoveryId', 'userId'), index('userId', 'projectId')],
  discovery_link: [unique('discoveryId', 'cardId'), index('cardId', 'discoveryId')],
  discovery_version: [
    unique('discoveryId', 'revision', 'ordinal'),
    index('discoveryId', 'kind', 'entityId', 'revision'),
    {
      ...index('cardId', 'discoveryId'),
      partialFilterExpression: { kind: 'link' },
    },
  ],
  discovery_topic: [index('discoveryId', 'position')],
  discovery_question: [index('discoveryId', 'topicId', 'parentId', 'position')],
  discovery_answer: [unique('discoveryId', 'questionId', 'userId', 'promptVersion')],
  discovery_comment: [index('discoveryId', 'answerId')],
  discovery_document: [unique('discoveryId', 'type')],
  discovery_source: [index('discoveryId', 'revision')],
  discovery_snapshot: [index('discoveryId', 'revision')],
  discovery_draft: [unique('discoveryId', 'userId', 'questionId')],
  discovery_stage: [index('discoveryId', 'userId'), index('expiresAt')],
  discovery_alert: [
    unique('discoveryId', 'userId', 'revision', 'type'),
    { key: { userId: 1, isRead: 1, createdAt: -1, revision: -1 } },
  ],
  board: [index('project_id', 'position')],
  board_membership: [unique('board_id', 'user_id'), index('project_id'), index('user_id')],
  board_subscription: [unique('board_id', 'user_id'), index('user_id')],
  list: [index('board_id', 'position'), index('board_id', 'type')],
  label: [index('board_id', 'position')],
  card: [
    {
      ...unique('board_id', 'ticket_kind', 'ticket_index'),
      partialFilterExpression: { ticket_index: { $type: 'number' } },
    },
    {
      ...unique('board_id', 'ticket_code'),
      partialFilterExpression: { ticket_code: { $type: 'string' } },
    },
    index('board_id'),
    { key: { list_id: 1, list_changed_at: -1, _id: -1 } },
    index('list_id', 'position'),
    index('creator_user_id'),
  ],
  card_membership: [unique('card_id', 'user_id'), index('user_id', 'card_id')],
  card_subscription: [unique('card_id', 'user_id'), index('user_id')],
  card_label: [unique('card_id', 'label_id'), index('label_id', 'card_id')],
  task_list: [index('card_id', 'position')],
  task: [index('task_list_id', 'position'), index('assignee_user_id'), index('linked_card_id')],
  attachment: [index('card_id'), index('creator_user_id')],
  custom_field_group: [index('board_id'), index('card_id'), index('base_custom_field_group_id')],
  custom_field: [index('base_custom_field_group_id'), index('custom_field_group_id')],
  custom_field_value: [
    unique('card_id', 'custom_field_group_id', 'custom_field_id'),
    index('custom_field_group_id'),
    index('custom_field_id'),
  ],
  comment: [index('card_id', '_id'), index('user_id')],
  action: [index('board_id', '_id'), index('card_id', '_id'), index('user_id')],
  notification: [
    index('user_id', 'is_read', '_id'),
    index('creator_user_id'),
    index('card_id'),
    index('comment_id'),
    index('action_id'),
  ],
  uploaded_file: [index('type'), index('references_total')],
  webhook: [index('project_id'), index('board_id'), index('user_id')],
};

const seedDefaults = (now = new Date()) => ({
  planner_sequence: {
    value: Long.fromString('1000000000000000000'),
  },
  internal_config: {
    storage_limit: null,
    active_users_limit: null,
    is_initialized: false,
    created_at: now,
    updated_at: null,
  },
  config: {
    smtp_host: null,
    smtp_port: null,
    smtp_name: null,
    smtp_secure: false,
    smtp_tls_reject_unauthorized: true,
    smtp_user: null,
    smtp_password: null,
    smtp_from: null,
    created_at: now,
    updated_at: null,
  },
  storage_usage: {
    total: Long.ZERO,
    user_avatars: Long.ZERO,
    background_images: Long.ZERO,
    attachments: Long.ZERO,
    created_at: now,
    updated_at: null,
  },
});

const ensureSchema = async (db) => {
  await Promise.all(
    Object.entries(indexes).map(([name, specs]) => db.collection(name).createIndexes(specs)),
  );
  await Promise.all(
    Object.entries(seedDefaults()).map(([name, values]) =>
      db
        .collection(name)
        .updateOne(
          { _id: name === 'planner_sequence' ? 'main' : '1' },
          { $setOnInsert: values },
          { upsert: true },
        ),
    ),
  );
};

// Bulk insert errors can report only the generated index name, without
// the key pattern that a single-document error supplies.
const getUniqueFields = (table, name) =>
  (indexes[table] || [])
    .filter(
      (spec) =>
        spec.unique &&
        Object.keys(spec.key)
          .map((field) => `${field}_1`)
          .join('_') === name,
    )
    .flatMap((spec) => Object.keys(spec.key));

const assertStartupAllowed = async (db) => {
  const guard = await db.collection('planner_import_guard').findOne({ _id: 'main' });
  if (guard && guard.committed !== true) {
    throw new Error(
      'Planner has an incomplete database import. Resume the migration before starting Planner.',
    );
  }
};

module.exports = {
  assertStartupAllowed,
  ensureSchema,
  getUniqueFields,
  seedDefaults,
  workspaceCollections: Object.keys(indexes),
};
