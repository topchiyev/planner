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

const createMcpHandler = ({
  baseUrl,
  authorize,
  challenge = 'Bearer',
  allowRequest = () => true,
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
    if (!allowRequest(grant)) {
      return reject(res, 429, 'MCP rate limit exceeded');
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

module.exports = { createMcpHandler, isTrustedRequest };
