/* eslint-disable import/no-unresolved, import/extensions -- SDK export-map subpaths */
const { McpServer } = require('@modelcontextprotocol/sdk/server/mcp.js');
const {
  StreamableHTTPServerTransport,
} = require('@modelcontextprotocol/sdk/server/streamableHttp.js');
/* eslint-enable import/no-unresolved, import/extensions */

const version = require('../version');

const reject = (res, status, message) => {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify({ jsonrpc: '2.0', error: { code: -32000, message }, id: null }));
};

const isTrustedRequest = (req, { host, origin, protocol }) =>
  req.headers.host === host &&
  (protocol !== 'https:' || req.secure || req.socket.encrypted) &&
  (!req.headers.origin || req.headers.origin === origin);

const toolCost = (name, args) => {
  const size = (items) => (Array.isArray(items) && items.length ? items.length : 1);
  if (name === 'bulk_card_commands') return size(args?.items);
  if (name === 'publish_discovery_questions') return size(args?.data?.questionIds);
  if (name === 'batch_discovery_questions' && Array.isArray(args?.data?.items)) {
    return Math.max(
      1,
      args.data.items.reduce((cost, item) => cost + size(item?.data?.questionIds), 0),
    );
  }
  return 1;
};

const createMcpHandler = ({
  baseUrl,
  authorize,
  challenge = 'Bearer',
  checkLimit = () => ({ isExceeded: false }),
  registerTools = () => {},
}) => {
  const { host, origin, protocol, hostname } = new URL(baseUrl);
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(hostname);
  if (!(protocol === 'https:' || (protocol === 'http:' && local))) {
    throw new Error('MCP requires an HTTPS BASE_URL unless running on loopback.');
  }

  return async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!isTrustedRequest(req, { host, origin, protocol })) {
      return reject(res, 403, 'Invalid MCP host or origin');
    }

    const grant = await authorize(req);
    if (!grant) {
      res.setHeader('WWW-Authenticate', challenge);
      return reject(res, 401, 'MCP authorization required');
    }
    const { method, params } = req.body || {};
    const cost = method === 'tools/call' ? toolCost(params?.name, params?.arguments) : 1;
    const { isExceeded, retryAfterSeconds } = checkLimit(grant, cost);
    if (isExceeded) {
      res.setHeader('Retry-After', String(retryAfterSeconds));
      const split = cost > 1 ? ' Split the batch if it exceeds the account limit.' : '';
      return reject(
        res,
        429,
        `MCP rate limit exceeded. Retry after ${retryAfterSeconds} second${retryAfterSeconds === 1 ? '' : 's'}.${split}`,
      );
    }
    if (Array.isArray(req.body)) {
      return reject(res, 400, 'MCP request batches are not supported');
    }

    const server = new McpServer({ name: 'planner', version }, { capabilities: { tools: {} } });
    const transport = new StreamableHTTPServerTransport({ enableJsonResponse: true });

    try {
      registerTools(server, grant);
      await server.connect(transport);
      return await transport.handleRequest(req, res, req.body);
    } finally {
      await server.close();
    }
  };
};

module.exports = { createMcpHandler, isTrustedRequest, toolCost };
