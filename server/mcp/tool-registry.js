/* eslint-disable import/no-unresolved, import/extensions -- SDK export-map subpaths */
const { ListToolsRequestSchema } = require('@modelcontextprotocol/sdk/types.js');
/* eslint-enable import/no-unresolved, import/extensions */

const { WRITE_SCOPE } = require('./oauth-provider');
const { isId } = require('../utils/validators');

const registerScopedTools = (server, grant, tools, audit = () => {}) => {
  const available = tools.filter(({ scope }) => grant.scopes.includes(scope));
  if (available.length === 0) {
    server.server.setRequestHandler(ListToolsRequestSchema, () => ({ tools: [] }));
  }

  available.forEach(({ name, description, scope, schema, run, destructive = false }) => {
    server.registerTool(
      name,
      {
        description,
        inputSchema: schema,
        annotations: {
          readOnlyHint: scope !== WRITE_SCOPE,
          destructiveHint: destructive,
          openWorldHint: false,
        },
      },
      async (args) => {
        try {
          const result = await run(grant, args);
          audit({
            tool: name,
            outcome: 'success',
            userId: grant.user?.id,
            ...(scope === WRITE_SCOPE &&
              typeof result.id === 'string' &&
              isId(result.id) && { recordId: result.id }),
          });
          return {
            content: [{ type: 'text', text: JSON.stringify(result) }],
            structuredContent: result,
          };
        } catch (error) {
          const target = args.cardId || args.id || args.listId;
          audit({
            tool: name,
            outcome: error.toolMessage ? 'rejected' : 'error',
            userId: grant.user?.id,
            ...(scope === WRITE_SCOPE &&
              typeof target === 'string' &&
              isId(target) && { recordId: target }),
          });
          const message = error.toolMessage || 'Planner could not complete this tool call.';
          return { isError: true, content: [{ type: 'text', text: message }] };
        }
      },
    );
  });
};

module.exports = { registerScopedTools };
