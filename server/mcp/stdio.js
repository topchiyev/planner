#!/usr/bin/env node

const { createServer } = require('node:http');
const { randomBytes, randomUUID } = require('node:crypto');
const { constants, promises: fs } = require('node:fs');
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
const withCredentialLock = require('./credential-lock');

class BridgeError extends Error {}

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
  const file = await fs.open(
    filename,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.mode & 0o077 || stat.uid !== process.getuid() || stat.size > 16384) {
      throw new Error('MCP credentials must be a private regular file owned by the current user.');
    }
    const data = JSON.parse(await file.readFile('utf8'));
    if (data.endpoint !== endpoint.href || !data.tokens?.access_token || !data.client?.client_id) {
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
  const data = { endpoint: endpoint.href, connectionId: randomUUID() };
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
    await withCredentialLock(filename, () => saveCredentials(filename, data));
    say('Planner MCP connection saved.');
  } finally {
    clearTimeout(deadline);
    listener.close();
    listener.closeAllConnections();
  }
};

const reconnect = () => {
  throw new BridgeError('Check the Planner MCP credentials. Run authorize again to reconnect.');
};

const refresh = async (endpoint, filename, data) => {
  const signal = AbortSignal.timeout(10000);
  const request = fetchFor(endpoint);
  const provider = {
    redirectUrl: data.redirectUrl,
    clientMetadata: {},
    tokens: () => data.tokens,
    clientInformation: () => data.client,
    saveTokens: (tokens) => saveCredentials(filename, { ...data, tokens }),
    // Never let the SDK retry a consumed refresh token or initiate consent.
    invalidateCredentials: reconnect,
    redirectToAuthorization: reconnect,
    saveCodeVerifier: reconnect,
    codeVerifier: reconnect,
  };
  await auth(provider, {
    serverUrl: endpoint,
    fetchFn: (input, init) => request(input, { ...init, signal }),
  }).catch(reconnect);
};

const authenticatedFetch = async (endpoint, filename) => {
  const request = fetchFor(endpoint);
  const { clientId, connectionId } = await withCredentialLock(filename, async () => {
    const data = await readCredentials(filename, endpoint);
    // Give pre-upgrade files a stable identity independent of rotating tokens.
    if (!data.connectionId) {
      data.connectionId = randomUUID();
      await saveCredentials(filename, data);
    }
    return { clientId: data.client.client_id, connectionId: data.connectionId };
  });
  const current = async () => {
    const data = await readCredentials(filename, endpoint).catch(reconnect);
    if (data.client.client_id !== clientId || data.connectionId !== connectionId) {
      throw new BridgeError('Planner MCP connection changed. Restart the launcher.');
    }
    return data;
  };

  // One pending refresh per process: never open/close a second descriptor
  // for the SQLite lock inode while this process holds its POSIX lock.
  let pending;
  const renew = (rejected) => {
    if (!pending) {
      pending = withCredentialLock(filename, async () => {
        const data = await current();
        if (data.tokens.access_token === rejected) await refresh(endpoint, filename, data);
      }).finally(() => {
        pending = null;
      });
    }
    return pending;
  };

  return async (input, init) => {
    const send = (token) => {
      const headers = new Headers(init.headers);
      headers.set('Authorization', `Bearer ${token}`);
      return request(input, { ...init, headers });
    };
    const { tokens } = await current();
    let response = await send(tokens.access_token);
    // Planner rejects 401 before dispatch. Never replay on ambiguous delivery.
    if (response.status === 401) {
      await response.body?.cancel();
      await renew(tokens.access_token);
      response = await send((await current()).tokens.access_token);
      if (response.status === 401) {
        await response.body?.cancel();
        reconnect();
      }
    }
    const seconds = response.headers.get('retry-after');
    if (response.status === 429 && /^\d+$/.test(seconds)) {
      await response.body?.cancel();
      throw new BridgeError(
        `Planner MCP rate limit exceeded. Retry after ${seconds} seconds. Split the batch if it exceeds the account limit.`,
      );
    }
    return response;
  };
};

const bridge = async (endpoint, filename) => {
  const client = new Client({ name: 'planner-stdio-bridge', version });
  const http = new StreamableHTTPClientTransport(endpoint, {
    fetch: await authenticatedFetch(endpoint, filename),
  });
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
  main().catch((error) => {
    say(
      error instanceof BridgeError
        ? error.message
        : 'Planner MCP could not start or authorize. Check the URL and credential file, or run authorize again.',
    );
    process.exitCode = 1;
  });
}
