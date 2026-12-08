const { createMcpHandler } = require('../../../mcp/transport');
const { createOAuth } = require('../../../mcp/oauth-http');
const { registerPlannerTools } = require('../../../mcp/tool-registry');
const { workspaceTools } = require('../../../mcp/workspace-tools');
const { cardTools } = require('../../../mcp/card-tools');
const { attachmentTools } = require('../../../mcp/attachment-tools');
const { cardDetailTools } = require('../../../mcp/card-detail-tools');
const { initializeCommandKeys } = require('../../../mcp/write-command');

const tools = [...workspaceTools, ...cardTools, ...cardDetailTools, ...attachmentTools];

module.exports = function defineMcpHook(sails) {
  let handle;
  let oauth;

  return {
    async initialize() {
      if (!sails.config.custom.mcpEnabled) {
        return;
      }

      if (!process.env.SECRET_KEY || process.env.SECRET_KEY.length < 32) {
        throw new Error('MCP requires a SECRET_KEY of at least 32 characters.');
      }

      await new Promise((resolve) => {
        sails.after('hook:orm:loaded', resolve);
      });
      const { baseUrl } = sails.config.custom;
      oauth = createOAuth({
        baseUrl,
        db: sails.getDatastore().manager.db,
        secret: process.env.SECRET_KEY,
        findUser: (id) => sails.models.user.qm.getOneById(id, { withDeactivated: false }),
        resolveSession: (accessToken, httpOnlyToken) =>
          sails.helpers.utils.resolveAccessToken.with({ accessToken, httpOnlyToken }),
      });
      await Promise.all([oauth.initialize(), initializeCommandKeys()]);

      handle = createMcpHandler({
        baseUrl,
        authorize: oauth.authorize,
        challenge: oauth.challenge,
        allowRequest: ({ user }) =>
          !sails.helpers.utils.checkRateLimit.with({
            key: `mcp:user:${user.id}`,
            windowSeconds: 60,
            max: sails.config.custom.mcpRequestsPerMinute,
          }).isExceeded,
        registerTools: (server, grant) =>
          registerPlannerTools(server, grant, [...tools, oauth.deleteTool], (event) => {
            if (event.outcome === 'error') sails.log.warn('MCP tool failure', event);
            else sails.log.info('MCP tool call', event);
          }),
      });
    },

    handleAuthorization(req, res, next) {
      return sails.config.custom.mcpEnabled && oauth ? oauth.middleware(req, res, next) : next();
    },

    async handle(req, res, next) {
      const expectedPath = `${sails.config.custom.baseUrlPath}/mcp`;
      if (
        !sails.config.custom.mcpEnabled ||
        !handle ||
        (req.path !== '/mcp' && req.path !== expectedPath)
      ) {
        return next();
      }

      try {
        return await handle(req, res);
      } catch (error) {
        sails.log.error('MCP request failed');
        if (res.headersSent) {
          res.end();
          return undefined;
        }
        return res.status(500).end();
      }
    },
  };
};
