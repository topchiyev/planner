// Both explicit grants and account-deletion replacements publish after commit.
module.exports = {
  inputs: {
    projectManager: { type: 'ref', required: true },
    user: { type: 'ref', required: true },
    project: { type: 'ref', required: true },
    actorUser: { type: 'ref', required: true },
    webhooks: { type: 'ref' },
    request: { type: 'ref' },
  },

  async fn(inputs) {
    const {
      projectManager,
      project,
      user,
      actorUser,
      request,
      webhooks = await Webhook.qm.getAll(),
    } = inputs;
    const scoper = sails.helpers.projects.makeScoper.with({ record: project });
    const recipients = await scoper.getProjectRelatedUserIds();
    recipients.forEach((userId) => {
      sails.sockets.broadcast(
        `user:${userId}`,
        'projectManagerCreate',
        {
          item: projectManager,
          included: { users: [sails.helpers.users.presentOne(user, {})] },
        },
        request,
      );
    });
    sails.sockets.broadcast(`user:${user.id}`, 'discoveryUpdate', {});
    sails.helpers.utils.sendWebhooks.with({
      webhooks,
      event: Webhook.Events.PROJECT_MANAGER_CREATE,
      buildData: () => ({
        item: projectManager,
        included: { users: [sails.helpers.users.presentOne(user)], projects: [project] },
      }),
      user: actorUser,
    });
  },
};
