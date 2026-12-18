const fields = (...names) => ['id', ...names, 'createdAt', 'updatedAt'];

const records = {
  project: {
    model: 'project',
    fields: fields('name', 'description', 'isHidden'),
    route: 'projects',
  },
  board: {
    model: 'board',
    parents: { project: 'projectId' },
    fields: fields(
      'projectId',
      'name',
      'position',
      'defaultView',
      'defaultCardType',
      'ticketingEnabled',
      'ticketPrefix',
    ),
    route: 'boards',
  },
  list: {
    model: 'list',
    parents: { board: 'boardId' },
    fields: fields('boardId', 'type', 'name', 'position'),
  },
  card: {
    model: 'card',
    parents: { list: 'listId' },
    fields: fields(
      'boardId',
      'listId',
      'ticketKind',
      'ticketIndex',
      'ticketCode',
      'name',
      'description',
      'type',
      'position',
      'dueDate',
      'isDueCompleted',
      'isClosed',
      'coverAttachmentId',
      'commentsTotal',
      'creatorUserId',
    ),
    route: 'cards',
  },
  project_manager: {
    model: 'projectmanager',
    parents: { project: 'projectId' },
    fields: fields('projectId', 'userId'),
  },
  board_member: {
    model: 'boardmembership',
    parents: { board: 'boardId' },
    fields: fields('boardId', 'userId', 'role', 'canComment'),
  },
  card_assignee: {
    model: 'cardmembership',
    parents: { card: 'cardId' },
    fields: fields('cardId', 'userId'),
  },
  label: {
    model: 'label',
    parents: { board: 'boardId' },
    fields: fields('boardId', 'name', 'color', 'position'),
  },
  card_label: {
    model: 'cardlabel',
    parents: { card: 'cardId' },
    fields: fields('cardId', 'labelId'),
  },
  checklist: {
    model: 'tasklist',
    parents: { card: 'cardId' },
    fields: fields('cardId', 'name', 'position', 'showOnFrontOfCard', 'hideCompletedTasks'),
  },
  task: {
    model: 'task',
    parents: { checklist: 'taskListId' },
    fields: fields('taskListId', 'name', 'position', 'isCompleted', 'assigneeUserId'),
  },
  comment: {
    model: 'comment',
    parents: { card: 'cardId' },
    fields: fields('cardId', 'userId', 'text'),
  },
  base_custom_field_group: {
    model: 'basecustomfieldgroup',
    parents: { project: 'projectId' },
    fields: fields('projectId', 'name'),
  },
  custom_field_group: {
    model: 'customfieldgroup',
    parents: { board: 'boardId', card: 'cardId' },
    fields: fields('boardId', 'cardId', 'name', 'position', 'baseCustomFieldGroupId'),
  },
  custom_field: {
    model: 'customfield',
    parents: {
      base_custom_field_group: 'baseCustomFieldGroupId',
      custom_field_group: 'customFieldGroupId',
    },
    fields: fields(
      'baseCustomFieldGroupId',
      'customFieldGroupId',
      'name',
      'position',
      'showOnFrontOfCard',
    ),
  },
  custom_field_value: {
    model: 'customfieldvalue',
    parents: { card: 'cardId' },
    fields: fields('cardId', 'customFieldGroupId', 'customFieldId', 'content'),
  },
  attachment: {
    model: 'attachment',
    parents: { card: 'cardId' },
    fields: fields('cardId', 'creatorUserId', 'name', 'type'),
  },
  activity: {
    model: 'action',
    parents: { board: 'boardId', card: 'cardId' },
    fields: fields('boardId', 'cardId', 'userId', 'type'),
  },
  notification: { model: 'notification', fields: fields('type', 'isRead') },
};

module.exports = { records };
