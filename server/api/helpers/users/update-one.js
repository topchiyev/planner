/*!
 * Copyright (c) 2024 PLANKA Software GmbH
 * Licensed under the Fair Use License: https://github.com/plankanban/planka/blob/master/LICENSE.md
 */

const bcrypt = require('bcrypt');
const { v4: uuid } = require('uuid');
const { leaveBoardRooms } = require('../../../utils/workspace-access');
const { invalidateMember } = require('../../../discovery/placement');

module.exports = {
  inputs: {
    record: {
      type: 'ref',
      required: true,
    },
    values: {
      type: 'json',
      required: true,
    },
    actorUser: {
      type: 'ref',
      required: true,
    },
    request: {
      type: 'ref',
    },
  },

  exits: {
    emailAlreadyInUse: {},
    usernameAlreadyInUse: {},
    activeLimitReached: {},
  },

  async fn(inputs) {
    const { values } = inputs;

    if (!_.isUndefined(values.email)) {
      values.email = values.email.toLowerCase();
    }

    if (_.isNull(values.apiKey)) {
      Object.assign(values, {
        apiKeyPrefix: null,
        apiKeyHash: null,
        apiKeyCreatedAt: null,
      });

      delete values.apiKey;
    }

    let isOnlyPrivateFieldsChange = false;
    let isOnlyPersonalFieldsChange = false;
    let isOnlyPasswordChange = false;
    let isDeactivatedChangeToTrue = false;

    if (_.difference(Object.keys(values), User.PRIVATE_FIELD_NAMES).length === 0) {
      isOnlyPrivateFieldsChange = true;
    }

    if (_.difference(Object.keys(values), User.PERSONAL_FIELD_NAMES).length === 0) {
      isOnlyPersonalFieldsChange = true;
    }

    if (!_.isUndefined(values.password)) {
      if (Object.keys(values).length === 1) {
        isOnlyPasswordChange = true;
      }

      values.password = await bcrypt.hash(values.password, 10);
      values.passwordChangedAt = new Date().toUTCString(); // FIXME: hack
    }

    if (values.username) {
      values.username = values.username.toLowerCase();
    }

    if (values.apiKeyHash) {
      values.apiKeyCreatedAt = new Date().toISOString();
    }

    if (values.isDeactivated && values.isDeactivated !== inputs.record.isDeactivated) {
      isDeactivatedChangeToTrue = true;
    }

    let user;
    let uploadedFile;

    try {
      ({ user, uploadedFile } = await User.qm.updateOne(inputs.record.id, values));
    } catch (error) {
      if (error.code === 'E_UNIQUE') {
        if (error.attrNames.includes('username')) {
          throw 'usernameAlreadyInUse';
        }
        if (error.attrNames.includes('email')) {
          throw 'emailAlreadyInUse';
        }
      }

      if (error.message === 'activeLimitReached') {
        throw 'activeLimitReached';
      }

      throw error;
    }

    if (user) {
      if (isDeactivatedChangeToTrue) {
        sails.sockets.broadcast(`user:${user.id}`, 'discoveryUpdate', {});
        sails.sockets.broadcast(`user:${user.id}`, 'logout', undefined, inputs.request);
        await new Promise((resolve) => {
          sails.sockets.leaveAll(`@user:${user.id}`, (error) => {
            if (error) sails.log.error('Account socket eviction failed', error);
            resolve();
          });
        });
      }
      // Evict before publishing the new role. Keep independently readable boards subscribed.
      if (inputs.record.role === User.Roles.ADMIN && user.role !== User.Roles.ADMIN) {
        const managed = await sails.helpers.users.getManagerProjectIds(user.id);
        const memberships = await BoardMembership.qm.getByUserId(user.id);
        const lost = await Board.find({
          projectId: { '!=': managed },
          id: { '!=': memberships.map(({ boardId }) => boardId) },
        }).select(['id']);
        await leaveBoardRooms(
          user.id,
          lost.map(({ id }) => id),
        );
      }
      if (values.isDeactivated !== undefined) await invalidateMember(user.id);
      if (
        !isDeactivatedChangeToTrue &&
        (user.role !== inputs.record.role || values.isDeactivated !== undefined)
      ) {
        sails.sockets.broadcast(`user:${user.id}`, 'discoveryUpdate', {});
      }
      if (uploadedFile) {
        sails.helpers.utils.removeUnreferencedUploadedFiles(uploadedFile);
      }

      if (!isDeactivatedChangeToTrue && !_.isUndefined(values.password)) {
        sails.sockets.broadcast(`user:${user.id}`, 'logout', undefined, inputs.request);

        if (user.id === inputs.actorUser.id && inputs.request && inputs.request.isSocket) {
          const tempRoom = uuid();

          sails.sockets.addRoomMembersToRooms(`@user:${user.id}`, tempRoom, () => {
            sails.sockets.leave(inputs.request, tempRoom, () => {
              sails.sockets.leaveAll(tempRoom);
            });
          });
        } else {
          sails.sockets.leaveAll(`@user:${user.id}`);
        }
      }

      if (!isOnlyPasswordChange) {
        if (isOnlyPersonalFieldsChange) {
          sails.sockets.broadcast(
            `user:${user.id}`,
            'userUpdate',
            {
              item: sails.helpers.users.presentOne(user, user),
            },
            inputs.request,
          );
        } else {
          const scoper = sails.helpers.users.makeScoper(user);
          const privateUserRelatedUserIds = await scoper.getPrivateUserRelatedUserIds();

          privateUserRelatedUserIds.forEach((userId) => {
            sails.sockets.broadcast(
              `user:${userId}`,
              'userUpdate',
              {
                // FIXME: hack
                item: sails.helpers.users.presentOne(user, {
                  id: userId,
                  role: User.Roles.ADMIN,
                }),
              },
              inputs.request,
            );
          });

          if (!isOnlyPrivateFieldsChange) {
            const publicUserRelatedUserIds = await scoper.getPublicUserRelatedUserIds();

            publicUserRelatedUserIds.forEach((userId) => {
              sails.sockets.broadcast(
                `user:${userId}`,
                'userUpdate',
                {
                  // FIXME: hack
                  item: sails.helpers.users.presentOne(user, {
                    id: userId,
                  }),
                },
                inputs.request,
              );
            });
          }
        }

        const webhooks = await Webhook.qm.getAll();

        sails.helpers.utils.sendWebhooks.with({
          webhooks,
          event: Webhook.Events.USER_UPDATE,
          buildData: () => ({
            item: sails.helpers.users.presentOne(user),
          }),
          buildPrevData: () => ({
            item: sails.helpers.users.presentOne(inputs.record),
          }),
          user: inputs.actorUser,
        });
      }
    }

    return user;
  },
};
