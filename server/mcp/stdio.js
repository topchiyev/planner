#!/usr/bin/env node

const { createServer } = require('node:http');
const { randomBytes } = require('node:crypto');
const { constants, promises: fs } = require('node:fs');
const { dirname } = require('node:path');
const { once } = require('node:events');

/* eslint-disable import/no-unresolved, import/extensions -- SDK export-map subpaths */
const { auth } = require('@modelcontextprotocol/sdk/client/auth.js');
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const {
  StreamableHTTPClientTransport,
} = require('@modelcontextprotocol/sdk/client/streamableHttp.js');
const { Server } = require('@modelcontextprotocol/sdk/server/index.js');
const { StdioServerTransport } = require('@modelcontextprotocol/sdk/server/stdio.js');
const {
  ListToolsRequestSchema,
  CallToolRequestSchema,
} = require('@modelcontextprotocol/sdk/types.js');
/* eslint-enable import/no-unresolved, import/extensions */

const version = require('../version');

const say = (message) => process.stderr.write(`${message}\n`);

const endpointFor = (value) => {
  const url = new URL(value);
  const local = ['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname);
  if (
    !(url.protocol === 'https:' || (local && url.protocol === 'http:')) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !url.pathname.endsWith('/mcp')
  ) {
    throw new Error('Invalid Planner MCP endpoint.');
  }
  return url;
};

const fetchFor = (endpoint) => (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input);
  if (url.origin !== endpoint.origin || url.username || url.password) {
    throw new Error('Planner MCP requests must stay on the configured origin.');
  }
  return fetch(input, { ...init, redirect: 'error' });
};

// File modes and fs.open flags are bit masks.
/* eslint-disable no-bitwise */
const readCredentials = async (filename, endpoint) => {
  const file = await fs.open(filename, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.mode & 0o077 || stat.uid !== process.getuid() || stat.size > 16384) {
      throw new Error('MCP credentials must be a private regular file owned by the current user.');
    }
    const data = JSON.parse(await file.readFile('utf8'));
    if (data.endpoint !== endpoint.href || !data.tokens || !data.client) {
      throw new Error('MCP credentials do not match the endpoint.');
    }
    return data;
  } finally {
    await file.close();
  }
};

/* eslint-enable no-bitwise */
const saveCredentials = async (filename, data) => {
  const tempfile = `${filename}.${randomBytes(8).toString('hex')}.tmp`;
  await fs.mkdir(dirname(filename), { recursive: true, mode: 0o700 });
  try {
    await fs.writeFile(tempfile, JSON.stringify(data), { flag: 'wx', mode: 0o600 });
    await fs.rename(tempfile, filename);
  } finally {
    await fs.rm(tempfile, { force: true });
  }
};

const configure = async (endpoint, filename, write) => {
  const scope = write ? 'workspace:read cards:write' : 'workspace:read';
  const state = randomBytes(32).toString('base64url');
  const data = { endpoint: endpoint.href };
  let verifier;
  const listener = createServer();
  listener.listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const redirectUrl = `http://127.0.0.1:${listener.address().port}/callback`;
  const callback = new Promise((resolve) => {
    listener.on('request', (req, res) => {
      const url = new URL(req.url, redirectUrl);
      const code = url.searchParams.get('code');
      const decline = url.searchParams.has('error');
      if (
        req.method !== 'GET' ||
        req.headers.host !== new URL(redirectUrl).host ||
        url.pathname !== '/callback' ||
        url.searchParams.get('state') !== state ||
        (!code && !decline)
      ) {
        res.writeHead(400).end('Invalid Planner MCP callback.');
        return;
      }
      res
        .writeHead(200, {
          'Content-Type': 'text/plain; charset=utf-8',
          'Cache-Control': 'no-store',
          'Referrer-Policy': 'no-referrer',
        })
        .end(code ? 'Return to the Planner MCP setup terminal.' : 'Planner access was declined.');
      resolve(code);
    });
  });
  const provider = {
    redirectUrl,
    clientMetadata: {
      client_name: 'Planner local stdio',
      redirect_uris: [redirectUrl],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
      scope,
    },
    clientInformation: () => data.client,
    saveClientInformation(client) {
      data.client = client;
    },
    tokens: () => data.tokens,
    saveTokens(tokens) {
      data.tokens = tokens;
    },
    state: () => state,
    saveCodeVerifier(value) {
      verifier = value;
    },
    codeVerifier: () => verifier,
    redirectToAuthorization(url) {
      if (url.origin !== endpoint.origin) throw new Error('Unexpected authorization origin.');
      say(`Open this Planner URL to authorize the connection:\n${url.href}`);
    },
  };
  let deadline;
  try {
    const options = { serverUrl: endpoint, scope, fetchFn: fetchFor(endpoint) };
    if ((await auth(provider, options)) !== 'REDIRECT') throw new Error('Expected authorization.');
    const code = await Promise.race([
      callback,
      new Promise((resolve) => {
        deadline = setTimeout(() => resolve(null), 10 * 60 * 1000);
      }),
    ]);
    if (!code || (await auth(provider, { ...options, authorizationCode: code })) !== 'AUTHORIZED') {
      throw new Error('Authorization declined or timed out.');
    }
    data.redirectUrl = redirectUrl;
    await saveCredentials(filename, data);
    say('Planner MCP connection saved.');
  } finally {
    clearTimeout(deadline);
    listener.close();
    listener.closeAllConnections();
  }
};

const createHttpClient = (endpoint, provider) => {
  const client = new Client({ name: 'planner-stdio-bridge', version });
  const http = new StreamableHTTPClientTransport(endpoint, {
    authProvider: provider,
    fetch: fetchFor(endpoint),
  });
  return { client, http };
};

const bridge = async (endpoint, filename) => {
  const data = await readCredentials(filename, endpoint);
  const stale = () => {
    throw new Error('Reauthorize the Planner MCP connection.');
  };
  const provider = {
    redirectUrl: data.redirectUrl,
    clientMetadata: {},
    tokens: () => data.tokens,
    clientInformation: () => data.client,
    async saveTokens(tokens) {
      data.tokens = tokens;
      await saveCredentials(filename, data);
    },
    redirectToAuthorization: stale,
    saveCodeVerifier: stale,
    codeVerifier: stale,
  };
  const { client, http } = createHttpClient(endpoint, provider);
  await client.connect(http);

  const server = new Server({ name: 'planner', version }, { capabilities: { tools: {} } });
  server.setRequestHandler(ListToolsRequestSchema, ({ params }) => client.listTools(params));
  server.setRequestHandler(CallToolRequestSchema, ({ params }) => client.callTool(params));
  server.onclose = () => {
    client.close().catch(() => {});
  };
  await server.connect(new StdioServerTransport());
  process.stdin.once('end', () => {
    server.close().catch(() => {});
  });
};

const main = async () => {
  const [, , command, flag, extra] = process.argv;
  const endpoint = endpointFor(process.env.PLANNER_MCP_URL);
  const filename = process.env.PLANNER_MCP_CREDENTIALS;
  if (!filename || !filename.startsWith('/')) throw new Error('Use an absolute credentials path.');
  if (command === 'authorize' && (!flag || flag === '--write') && !extra) {
    await configure(endpoint, filename, !!flag);
    return;
  }
  if (!command) {
    await bridge(endpoint, filename);
    return;
  }
  throw new Error('Invalid arguments.');
};

if (require.main === module) {
  main().catch(() => {
    say(
      'Planner MCP could not start or authorize. Check the URL and credential file, or run authorize again.',
    );
    process.exitCode = 1;
  });
}
