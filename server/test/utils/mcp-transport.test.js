const assert = require('node:assert/strict');
const { createServer } = require('node:http');
const { once } = require('node:events');
const { z } = require('zod');

/* eslint-disable import/no-unresolved, import/extensions -- SDK export-map subpaths */
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const {
  StreamableHTTPClientTransport,
} = require('@modelcontextprotocol/sdk/client/streamableHttp.js');
/* eslint-enable import/no-unresolved, import/extensions */

const { createMcpHandler, toolCost } = require('../../mcp/transport');
const { registerPlannerTools } = require('../../mcp/tool-registry');

describe('MCP Streamable HTTP', () => {
  let httpServer;
  let url;

  before(async () => {
    let handler;
    httpServer = createServer((req, res) => {
      handler(req, res).catch(() => {
        res.statusCode = 500;
        res.end();
      });
    });
    httpServer.listen(0, '127.0.0.1');
    await once(httpServer, 'listening');
    const baseUrl = `http://127.0.0.1:${httpServer.address().port}`;
    url = new URL('/mcp', baseUrl);
    handler = createMcpHandler({
      baseUrl,
      authorize: async (req) =>
        req.headers.authorization === 'Bearer test-grant' ? { scopes: ['workspace:read'] } : null,
      registerTools: (server, grant) =>
        registerPlannerTools(server, grant, [
          { name: 'test_read', scope: 'workspace:read', schema: {}, run: () => ({ ok: true }) },
          { name: 'test_write', scope: 'cards:write', schema: {}, run: () => ({ mutated: true }) },
        ]),
    });
  });

  after(async () => {
    await new Promise((resolve) => {
      httpServer.close(resolve);
    });
  });

  it('initializes with an authenticated SDK client', async () => {
    const client = new Client({ name: 'planner-test', version: '1' });
    const transport = new StreamableHTTPClientTransport(url, {
      requestInit: { headers: { authorization: 'Bearer test-grant' } },
    });

    try {
      await client.connect(transport);
      assert.equal(client.getServerVersion().name, 'planner');
      const { tools } = await client.listTools();
      assert.deepEqual(
        tools.map(({ name }) => name),
        ['test_read', 'test_write'],
      );
      const response = await client.callTool({ name: 'test_write' });
      assert.deepEqual(response.structuredContent, { mutated: true });
    } finally {
      await client.close();
    }
  });

  it('rejects invalid protocol payloads', async () => {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        authorization: 'Bearer test-grant',
        accept: 'application/json, text/event-stream',
        'content-type': 'application/json',
      },
      body: '{',
    });
    assert.equal(response.status, 400);
    assert.ok((await response.json()).error);
  });

  it('rejects missing credentials and untrusted origins', async () => {
    const response = await fetch(url, { method: 'POST' });
    assert.equal(response.status, 401);
    assert.equal(response.headers.get('www-authenticate'), 'Bearer');
    const crossOrigin = await fetch(url, {
      method: 'POST',
      headers: { authorization: 'Bearer test-grant', origin: 'https://other.example.test' },
    });
    assert.equal(crossOrigin.status, 403);
  });

  it('limits requests before tools run and never audits credentials or tool inputs', async () => {
    const secret = 'fixture-bearer-secret';
    const privateText = 'private card body';
    const records = [];
    let total = 0;
    let handler;
    const limited = createServer((req, res) => {
      handler(req, res).catch(() => res.writeHead(500).end());
    }).listen(0, '127.0.0.1');
    await once(limited, 'listening');
    const baseUrl = `http://127.0.0.1:${limited.address().port}`;
    handler = createMcpHandler({
      baseUrl,
      authorize: async (req) =>
        req.headers.authorization === `Bearer ${secret}`
          ? { user: { id: '1' }, scopes: ['cards:write'] }
          : null,
      checkLimit: () => {
        total += 1;
        return { isExceeded: total > 1, retryAfterSeconds: 13 };
      },
      registerTools: (server, grant) =>
        registerPlannerTools(
          server,
          grant,
          [
            {
              name: 'fixture',
              schema: { text: z.string() },
              scope: 'cards:write',
              run: () => ({ id: '2' }),
            },
          ],
          (event) => records.push(event),
        ),
    });
    try {
      const send = () =>
        fetch(`${baseUrl}/mcp`, {
          method: 'POST',
          headers: {
            authorization: `Bearer ${secret}`,
            accept: 'application/json, text/event-stream',
            'content-type': 'application/json',
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            method: 'tools/call',
            params: { name: 'fixture', arguments: { text: privateText } },
          }),
        });
      const first = await send();
      assert.equal(first.status, 200);
      const data = await first.text();
      assert.equal(data.includes(secret), false);
      assert.equal(data.includes(privateText), false);
      const second = await send();
      assert.equal(second.status, 429);
      assert.equal(second.headers.get('retry-after'), '13');
      assert.match((await second.json()).error.message, /Retry after 13 seconds/);
      assert.deepEqual(records, [
        { tool: 'fixture', outcome: 'success', userId: '1', recordId: '2' },
      ]);
    } finally {
      limited.close();
      limited.closeAllConnections();
    }
  });

  it('prices Discovery publishes and atomic batches by total question count', () => {
    const data = { questionIds: ['1', '2', '3'] };
    assert.equal(toolCost('publish_discovery_questions', { data }), 3);
    const items = [
      { action: 'publish', data },
      { action: 'saveQuestion', data: {} },
    ];
    assert.equal(toolCost('batch_discovery_questions', { data: { items } }), 4);
    assert.equal(toolCost('batch_discovery_questions', { data: { items: [] } }), 1);
    assert.equal(toolCost('bulk_card_commands', { items }), 2);
    assert.equal(toolCost('save_discovery_topic', { data }), 1);
  });

  it('requires HTTPS away from loopback', () => {
    assert.throws(() => createMcpHandler({ baseUrl: 'http://planner.example.test' }), /HTTPS/);
  });
});
