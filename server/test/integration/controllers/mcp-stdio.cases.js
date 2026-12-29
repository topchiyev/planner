const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { chmod, mkdtemp, readFile, rm, stat, symlink, writeFile } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
/* eslint-disable import/no-unresolved, import/extensions -- SDK export-map subpaths */
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { StdioClientTransport } = require('@modelcontextprotocol/sdk/client/stdio.js');
const {
  StreamableHTTPClientTransport,
} = require('@modelcontextprotocol/sdk/client/streamableHttp.js');
/* eslint-enable import/no-unresolved, import/extensions */
const bcrypt = require('bcrypt');
const { checkScope, describeMember, fragmentedMembers } = require('./mcp-discovery.cases');

const { hash } = require('../../../mcp/oauth-store');

module.exports = ({ call, grant, exchange, signIn, password, REDIRECT, session }) => {
  describe('shared Planner stdio launchers', function sharedLaunchers() {
    this.timeout(25000);
    const launcher = join(__dirname, '../../../mcp/stdio.js');
    let account;
    let browser;
    let folder;
    let filename;
    let tokens;
    let clients;
    let refreshes;
    const observe = (req) => {
      if (req.url === '/mcp/oauth/token') refreshes += 1;
    };
    const saved = async () => JSON.parse(await readFile(filename, 'utf8'));
    const expire = (token) =>
      sails
        .getDatastore()
        .manager.db.collection('mcp_oauth_entries')
        .updateOne({ _id: `access:${hash(token)}` }, { $set: { expiresAt: new Date(0) } });
    const launch = async () => {
      const local = new Client({ name: 'planner-shared-test', version: '1' });
      clients.push(local);
      await local.connect(
        new StdioClientTransport({
          command: process.execPath,
          args: [launcher],
          env: { PLANNER_MCP_URL: session().resource, PLANNER_MCP_CREDENTIALS: filename },
          stderr: 'pipe',
        }),
      );
      return local;
    };

    before(async () => {
      account = await User.qm.createOne({
        email: 'shared-stdio@example.test',
        name: 'Shared stdio',
        role: User.Roles.ADMIN,
        password: await bcrypt.hash(password, 4),
        isTotpEnabled: true,
        totpSecret: session().otpSecret,
      });
      browser = await signIn(account);
    });

    beforeEach(async () => {
      clients = [];
      folder = await mkdtemp(join(tmpdir(), 'planner-shared-'));
      filename = join(folder, 'credentials.json');
      const { code, verifier } = await grant(browser, 'workspace:read');
      ({ body: tokens } = await exchange(code, verifier).expect(200));
      // Pre-upgrade credential format, one grant for both launchers.
      await writeFile(
        filename,
        JSON.stringify({
          endpoint: session().resource,
          client: session().client,
          tokens,
          redirectUrl: REDIRECT,
        }),
        { mode: 0o600 },
      );
      refreshes = 0;
      sails.hooks.http.server.prependListener('request', observe);
    });

    afterEach(async () => {
      sails.hooks.http.server.off('request', observe);
      await Promise.all(clients.map((local) => local.close()));
      await rm(folder, { recursive: true, force: true });
    });

    const connectHttp = async () => {
      const http = new Client({ name: 'planner-read-test', version: '1' });
      clients.push(http);
      await http.connect(
        new StreamableHTTPClientTransport(new URL(session().resource), {
          requestInit: { headers: { authorization: `Bearer ${tokens.access_token}` } },
        }),
      );
      return http;
    };

    it('rechecks project roles and independent memberships over HTTP and stdio', async () => {
      await checkScope(await connectHttp(), await launch(), account);
    });

    it('resumes fragmented member descriptions across HTTP and stdio as a read-only admin', async () => {
      await fragmentedMembers(await connectHttp(), await launch());
    });

    ['HTTP', 'stdio'].forEach((transport) => {
      it(`checks documented member edits, demotion and revocation over ${transport}`, async () => {
        const http = await connectHttp();
        const stdio = await launch();
        const [client, peer] = transport === 'HTTP' ? [http, stdio] : [stdio, http];
        try {
          const requests = await describeMember(client, peer, account);
          await call('post', '/mcp/oauth/revoke')
            .type('form')
            .send({ client_id: session().client.client_id, token: tokens.access_token })
            .expect(200);
          const denied = transport === 'HTTP' ? { code: 401 } : /authorize again/;
          await assert.rejects(client.callTool(requests[0]), denied);
          await assert.rejects(client.callTool(requests[1]), denied);
        } finally {
          await User.qm.updateOne(account.id, { role: User.Roles.ADMIN });
        }
      });
    });

    it('rotates once across processes and concurrent calls after lock-holder death, then denies both on disconnect', async () => {
      const [first, second] = await Promise.all([launch(), launch()]);
      const { project } = await Project.qm.createOne(
        { name: 'Shared workspace' },
        { user: account },
      );
      const { board } = await Board.qm.createOne(
        { name: 'Shared board', projectId: project.id, position: 100 },
        { user: account },
      );
      const list = await List.qm.createOne({
        name: 'Ready',
        boardId: board.id,
        position: 1,
        type: List.Types.ACTIVE,
      });
      const holder = spawn(process.execPath, [
        '-e',
        `require('./mcp/credential-lock')(process.argv[1], () => new Promise(() => {
          process.stdout.write('locked'); setInterval(() => {}, 1000);
        }))`,
        filename,
      ]);
      let denied = 0;
      const release = (req, res) => {
        if (req.url !== '/mcp' || req.method !== 'POST') return;
        res.on('finish', () => {
          if (res.statusCode === 401) denied += 1;
          if (denied === 3) holder.kill('SIGKILL');
        });
      };
      try {
        await once(holder.stdout, 'data');
        await expire(tokens.access_token);
        sails.hooks.http.server.prependListener('request', release);
        const [created, a, b] = await Promise.all([
          first.callTool({
            name: 'create_card',
            arguments: {
              listId: list.id,
              name: 'Only once',
              type: 'project',
              position: 1,
              idempotencyKey: 'shared-stdio-create-1',
            },
          }),
          first.listTools(),
          second.listTools(),
        ]);
        assert.equal(denied, 3);
        assert.equal(refreshes, 1);
        assert.ok(a.tools.length);
        assert.deepEqual(a.tools, b.tools);
        assert.ok(created.structuredContent?.id);
        assert.equal(await Card.count({ listId: list.id }), 1);
      } finally {
        sails.hooks.http.server.off('request', release);
        if (!holder.killed) holder.kill('SIGKILL');
      }
      const rotated = (await saved()).tokens;
      assert.ok(rotated.refresh_token !== tokens.refresh_token);
      assert.equal((await stat(filename)).mode.toString(8).slice(-3), '600');
      assert.equal((await stat(`${filename}.lock`)).mode.toString(8).slice(-3), '600');
      await call('post', '/mcp/oauth/revoke')
        .type('form')
        .send({
          client_id: session().client.client_id,
          token: rotated.access_token,
        })
        .expect(200);
      await Promise.all(
        clients.map((local) => assert.rejects(local.listTools(), /authorize again/)),
      );
    });

    it('refuses private-file violations, replacement grants and lost rotation without repeated refresh', async () => {
      const local = await launch();
      const original = await saved();
      await chmod(filename, 0o644);
      await assert.rejects(local.listTools(), /credentials/);
      await chmod(filename, 0o600);
      await writeFile(
        filename,
        JSON.stringify({ ...original, endpoint: `${session().resource}/other` }),
      );
      await assert.rejects(local.listTools(), /credentials/);
      await writeFile(filename, JSON.stringify({ ...original, client: { client_id: 'changed' } }));
      await assert.rejects(local.listTools(), /connection changed/);
      await writeFile(filename, JSON.stringify({ ...original, connectionId: 'replacement' }));
      await assert.rejects(local.listTools(), /connection changed/);
      await writeFile(filename, JSON.stringify(original));
      await expire(tokens.access_token);
      await rm(`${filename}.lock`);
      await symlink(filename, `${filename}.lock`);
      await assert.rejects(local.listTools());
      await rm(`${filename}.lock`);
      await writeFile(`${filename}.lock`, '', { mode: 0o600 });
      await chmod(`${filename}.lock`, 0o644);
      await assert.rejects(local.listTools(), /credential lock/);
      assert.equal(refreshes, 0);
      await chmod(`${filename}.lock`, 0o600);
      // Simulate death after the exchange, before saving the replacement.
      await call('post', '/mcp/oauth/token')
        .type('form')
        .send({
          client_id: session().client.client_id,
          grant_type: 'refresh_token',
          refresh_token: tokens.refresh_token,
        })
        .expect(200);
      await assert.rejects(local.listTools(), /authorize again/);
      assert.equal(refreshes, 1);
    });

    it('surfaces Retry-After on 429 over stdio without refreshing or replaying', async () => {
      const local = await launch();
      const previous = sails.config.custom.mcpRequestsPerMinute;
      let requests = 0;
      let seconds;
      const timing = (req, res) => {
        if (req.url !== '/mcp' || req.method !== 'POST') return;
        requests += 1;
        res.on('finish', () => {
          seconds = res.getHeader('Retry-After');
        });
      };
      sails.hooks.http.server.prependListener('request', timing);
      try {
        sails.config.custom.mcpRequestsPerMinute = 1;
        await assert.rejects(
          local.callTool({ name: 'bulk_card_commands', arguments: { items: [{}, {}] } }),
          (error) =>
            error.message.includes(`Retry after ${seconds} seconds`) &&
            error.message.includes('Split the batch'),
        );
        assert.equal(requests, 1);
        assert.equal(refreshes, 0);
      } finally {
        sails.hooks.http.server.off('request', timing);
        sails.config.custom.mcpRequestsPerMinute = previous;
      }
      assert.ok((await local.listTools()).tools.length);
    });
  });
};
