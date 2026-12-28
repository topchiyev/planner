const { createMcpHandler, isTrustedRequest } = require('../../../mcp/transport');
const { createOAuth } = require('../../../mcp/oauth-http');
const { registerPlannerTools } = require('../../../mcp/tool-registry');
const { workspaceTools } = require('../../../mcp/workspace-tools');
const { discoveryTools } = require('../../../mcp/discovery-tools');
const { cardTools } = require('../../../mcp/card-tools');
const { createAttachmentTransfers, streamDownload } = require('../../../mcp/attachment-tools');
const { bulkCardCommands } = require('../../../mcp/bulk-card-commands');
const { cardDetailTools } = require('../../../mcp/card-detail-tools');
const { initializeCommandKeys } = require('../../../mcp/write-command');

module.exports = function defineMcpHook(sails) {
  let handle;
  let oauth;
  let base;
  let attachments;
  const checkLimit = ({ user }, cost = 1) =>
    sails.helpers.utils.checkRateLimit.with({
      cost,
      key: `mcp:user:${user.id}`,
      windowSeconds: 60,
      max: sails.config.custom.mcpRequestsPerMinute,
    });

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
      base = new URL(baseUrl);
      oauth = createOAuth({
        baseUrl,
        db: sails.getDatastore().manager.db,
        secret: process.env.SECRET_KEY,
        findUser: (id) => sails.models.user.qm.getOneById(id, { withDeactivated: false }),
        resolveSession: (accessToken, httpOnlyToken) =>
          sails.helpers.utils.resolveAccessToken.with({ accessToken, httpOnlyToken }),
      });
      await Promise.all([oauth.initialize(), initializeCommandKeys()]);

      attachments = await createAttachmentTransfers(oauth.getGrant);
      const tools = [
        ...workspaceTools,
        ...cardTools,
        ...cardDetailTools,
        ...attachments.tools,
        ...discoveryTools(oauth.getGrant, attachments.spool),
        bulkCardCommands(oauth.getGrant),
        oauth.deleteTool,
      ];
      handle = createMcpHandler({
        baseUrl,
        authorize: oauth.authorize,
        challenge: oauth.challenge,
        checkLimit,
        registerTools: (server, grant) =>
          registerPlannerTools(server, grant, tools, (event) => {
            if (event.outcome === 'error') sails.log.warn('MCP tool failure', event);
            else sails.log.info('MCP tool call', event);
          }),
      });
    },

    handleAuthorization(req, res, next) {
      return sails.config.custom.mcpEnabled && oauth ? oauth.middleware(req, res, next) : next();
    },

    async handleTransfer(req, res, next) {
      if (!sails.config.custom.mcpEnabled || !oauth || !handle) return next();
      const prefix = '/mcp/attachments/';
      const basePath = sails.config.custom.baseUrlPath;
      const pathname =
        basePath && req.path.startsWith(`${basePath}/`)
          ? req.path.slice(basePath.length)
          : req.path;
      if (!pathname.startsWith(prefix)) return next();
      const match = /^(cards\/)?([1-9][0-9]{0,18})$/.exec(pathname.slice(prefix.length));
      if (!match) return res.sendStatus(404);
      const [, card, recordId] = match;
      const method = card ? 'PUT' : 'GET';
      res.set('Cache-Control', 'no-store');
      if (!isTrustedRequest(req, base)) return res.sendStatus(403);
      if (req.method !== method) return res.set('Allow', method).sendStatus(405);
      try {
        const grant = await oauth.authorize(req);
        if (!grant) return res.set('WWW-Authenticate', oauth.challenge).sendStatus(401);
        const limit = checkLimit(grant);
        if (limit.isExceeded) {
          return res.set('Retry-After', String(limit.retryAfterSeconds)).sendStatus(429);
        }
        if (!card) return await streamDownload(res, grant.user, recordId);
        const userId = grant.user.id;
        const result = await attachments.streamUpload(req, grant, recordId);
        sails.log.info('MCP attachment upload', { userId, recordId: result.id });
        return res.status(result.replayed ? 200 : 201).json(result);
      } catch (error) {
        if (res.headersSent || res.destroyed || req.aborted) {
          res.destroy();
          return undefined;
        }
        if (!error.toolMessage) {
          sails.log.error('MCP attachment transfer failed');
          return res.sendStatus(500);
        }
        const status =
          error.status ||
          {
            'Record not found.': 404,
            'Not enough rights.': 403,
          }[error.toolMessage] ||
          409;
        return res.status(status).json({ error: error.toolMessage });
      }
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
