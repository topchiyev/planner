const assert = require('node:assert/strict');
const { createHash, randomBytes } = require('node:crypto');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { mkdtemp, readFile, rm, stat, truncate } = require('node:fs/promises');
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
const { authenticator } = require('otplib');
const request = require('supertest');

const { AccessTokenSteps } = require('../../../constants');
const { hash } = require('../../../mcp/oauth-store');
const searchCases = require('./mcp-search.cases');
const stdioCases = require('./mcp-stdio.cases');
const fileCases = require('./mcp-files.cases');
const bulkCases = require('./mcp-bulk.cases');
const { discoveryRoundTrip } = require('./mcp-discovery.cases');

const REDIRECT = 'http://127.0.0.1:8123/callback';
const INIT = {
  jsonrpc: '2.0',
  id: 1,
  method: 'initialize',
  params: {
    protocolVersion: '2025-11-25',
    capabilities: {},
    clientInfo: { name: 'test', version: '1' },
  },
};

const cookies = (response) =>
  (response.headers['set-cookie'] || []).map((cookie) => cookie.split(';')[0]);

describe('Planner MCP OAuth', () => {
  let user;
  let client;
  let otpSecret;
  let api;
  let host;
  let origin;
  let resource;
  const password = 'mcp-test-password';
  const call = (method, path) => api[method](path).set('Host', host);
  const rpc = (token, body = INIT) =>
    call('post', '/mcp')
      .set('Authorization', `Bearer ${token}`)
      .set('Accept', 'application/json, text/event-stream')
      .send(body);
  const toolNames = async (token) => {
    const { body } = await rpc(token, { jsonrpc: '2.0', id: 2, method: 'tools/list' }).expect(200);
    return body.result.tools.map(({ name }) => name);
  };

  let priorLimits;
  before(async () => {
    // Each run exercises many independent flows through the same fixture accounts.
    const { custom } = sails.config;
    priorLimits = _.pick(custom, [
      'mcpRequestsPerMinute',
      'authRateLimitMaxPerIp',
      'authRateLimitMaxPerIdentifier',
    ]);
    Object.assign(custom, {
      mcpRequestsPerMinute: 1000,
      authRateLimitMaxPerIp: 100,
      authRateLimitMaxPerIdentifier: 50,
    });
    api = request(sails.hooks.http.app);
    origin = sails.config.custom.baseUrl;
    host = new URL(origin).host;
    resource = `${origin}/mcp`;
    otpSecret = authenticator.generateSecret();
    user = await User.qm.createOne({
      email: 'mcp-oauth@example.test',
      name: 'MCP User',
      role: User.Roles.ADMIN,
      password: await bcrypt.hash(password, 4),
      isTotpEnabled: true,
      totpSecret: otpSecret,
    });
    ({ body: client } = await call('post', '/mcp/oauth/register')
      .send({
        client_name: 'Local test',
        redirect_uris: [REDIRECT],
        token_endpoint_auth_method: 'none',
      })
      .expect(201));
  });

  after(() => {
    Object.assign(sails.config.custom, priorLimits);
  });

  const begin = (scope, overrides = {}) => {
    const verifier = randomBytes(32).toString('base64url');
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    return {
      verifier,
      response: call('get', '/mcp/oauth/authorize').query({
        client_id: client.client_id,
        redirect_uri: REDIRECT,
        response_type: 'code',
        code_challenge_method: 'S256',
        code_challenge: challenge,
        scope,
        state: 'check-state',
        resource,
        ...overrides,
      }),
    };
  };

  const form = (interaction, decision, browserCookies) =>
    call('post', `${interaction.headers.location}/${decision}`)
      .set('Origin', origin)
      .set('Cookie', [...cookies(interaction), ...browserCookies].join('; '));

  const exchange = (code, verifier, overrides = {}) =>
    call('post', '/mcp/oauth/token')
      .type('form')
      .send({
        client_id: client.client_id,
        redirect_uri: REDIRECT,
        grant_type: 'authorization_code',
        code,
        code_verifier: verifier,
        resource,
        ...overrides,
      });

  const signIn = async (account = user) => {
    const pending = await api
      .post('/api/access-tokens')
      .send({
        emailOrUsername: account.email,
        password,
        withHttpOnlyToken: true,
      })
      .expect(403);
    assert.equal(pending.body.step, AccessTokenSteps.VERIFY_TOTP);
    const browserCookies = cookies(pending);
    const response = await api
      .post('/api/access-tokens/verify-totp')
      .set('Cookie', browserCookies.join('; '))
      .send({ pendingToken: pending.body.pendingToken, code: authenticator.generate(otpSecret) })
      .expect(200);
    return [...browserCookies, `accessToken=${response.body.item}`];
  };

  const grant = async (browserCookies, scope) => {
    const { response, verifier } = begin(scope);
    const interaction = await response.expect(303);
    const approved = await form(interaction, 'approve', browserCookies).expect(303);
    const url = new URL(approved.headers.location);
    assert.equal(url.searchParams.get('state'), 'check-state');
    return { code: url.searchParams.get('code'), verifier };
  };

  it('advertises OAuth discovery without accepting unauthenticated tool calls', async () => {
    const challenge = await call('post', '/mcp').send(INIT).expect(401);
    assert.match(challenge.headers['www-authenticate'], /oauth-protected-resource\/mcp/);
    const { body: metadata } = await call(
      'get',
      '/.well-known/oauth-protected-resource/mcp',
    ).expect(200);
    assert.equal(metadata.resource, resource);
    assert.deepEqual(metadata.authorization_servers, [origin]);
    await call('get', '/.well-known/oauth-protected-resource').expect(200, metadata);
    const issuer = await call('get', '/.well-known/oauth-authorization-server').expect(200);
    assert.deepEqual(issuer.body.code_challenge_methods_supported, ['S256']);
    assert.equal(issuer.body.registration_endpoint, `${origin}/mcp/oauth/register`);
  });

  it('registers HTTPS callbacks dynamically and requires an exact per-client match', async () => {
    const callback = 'https://connector.example.test/oauth/callback';
    const register = (uri) =>
      call('post', '/mcp/oauth/register').send({
        redirect_uris: [uri],
        token_endpoint_auth_method: 'none',
      });
    const { body: remoteClient } = await register(callback).expect(201);
    assert.deepEqual(remoteClient.redirect_uris, [callback]);

    const authorize = (uri) =>
      begin('workspace:read', {
        client_id: remoteClient.client_id,
        redirect_uri: uri,
      }).response;
    await authorize(callback).expect(303);
    await authorize(`${callback}/other`).expect(400);

    await register('http://connector.example.test/oauth/callback').expect(400);
    await register('https://connector.example.test/oauth/callback#fragment').expect(400);
    await register('https://user@connector.example.test/oauth/callback').expect(400);
  });

  ['approve', 'decline'].forEach((decision) => {
    it(`hands browser ${decision} back to the exact hosted callback only once`, async () => {
      const callback = "https://connector.example.test/o'neil/a&b?first=1&next=a%26b";
      const { body: remote } = await call('post', '/mcp/oauth/register')
        .send({ redirect_uris: [callback], token_endpoint_auth_method: 'none' })
        .expect(201);
      const clientParams = { client_id: remote.client_id, redirect_uri: callback };
      const state = "check-state&'<>";
      const { response, verifier } = begin('workspace:read', { ...clientParams, state });
      const interaction = await response.expect(303);
      const session = await signIn();
      const submit = () =>
        form(interaction, decision, session).set('Accept', 'text/html,application/xhtml+xml,*/*');
      await submit().set('Origin', 'https://other.example.test').expect(403);
      await submit().set('Cookie', session.join('; ')).expect(404);
      const handoff = await submit()
        .query({ redirect_uri: 'https://other.example.test/' })
        .type('form')
        .send({ state: 'ignored' })
        .expect('Content-Type', /text\/html/)
        .expect('Cache-Control', 'no-store')
        .expect('Referrer-Policy', 'no-referrer')
        .expect(200);
      assert.equal(handoff.headers.location, undefined);
      assert.ok(cookies(handoff).includes('plannerMcpConsent='));
      const policy = handoff.headers['content-security-policy'];
      assert.match(policy, /form-action 'self';/);
      assert.doesNotMatch(policy, /connector|other\.example/);
      assert.doesNotMatch(handoff.text, /<script|<form|other\.example|ignored/i);
      const [, target] = handoff.text.match(
        /<meta http-equiv="refresh" content="0;url=&quot;([^"]+)&quot;">/,
      );
      assert.ok(handoff.text.indexOf(target) < handoff.text.indexOf('<main>'));
      assert.ok(handoff.text.includes(`<a href="${target}">`));
      assert.match(target, /o&#39;neil\/a&amp;b\?first=1&amp;next=a%26b&amp;/);
      const url = new URL(target.replaceAll('&#39;', "'").replaceAll('&amp;', '&'));
      const expected = new URL(callback);
      expected.searchParams.set('state', state);
      if (decision === 'approve') {
        const code = url.searchParams.get('code');
        await exchange(code, verifier, clientParams).expect(200);
        expected.searchParams.set('code', code);
      } else {
        expected.searchParams.set('error', 'access_denied');
      }
      assert.equal(url.href, expected.href);

      const replay = await submit().expect(404);
      const revisit = await call('get', interaction.headers.location)
        .set('Cookie', session.join('; '))
        .expect(404);
      assert.equal(replay.headers.location, undefined);
      assert.equal(revisit.headers.location, undefined);
      assert.equal(replay.text, revisit.text);
      assert.match(replay.text, /start a new connection/);
      assert.doesNotMatch(
        replay.text,
        /refresh|<form|<a |connector|check-state|code=|access_denied/i,
      );
    });
  });

  it('accepts the site root as a resource alias but rejects other same-origin paths', async () => {
    await begin('workspace:read', { resource: origin }).response.expect(303);
    const result = await begin('workspace:read', {
      resource: `${origin}/api`,
    }).response.expect(302);
    assert.equal(new URL(result.headers.location).searchParams.get('error'), 'invalid_target');
  });

  it('rejects unregistered callbacks and unauthorized resource audiences', async () => {
    await begin('workspace:read', {
      redirect_uri: 'https://other.example.test/callback',
    }).response.expect(400);
    const result = await begin('workspace:read', {
      resource: 'https://other.example.test/mcp',
    }).response.expect(302);
    assert.equal(new URL(result.headers.location).searchParams.get('error'), 'invalid_target');
  });

  it('requires an authenticated Planner session and honors decline', async () => {
    const { response } = begin('workspace:read');
    const interaction = await response.expect(303);
    const unauthenticated = await call('get', interaction.headers.location)
      .set('Cookie', cookies(interaction).join('; '))
      .expect(200);
    assert.match(unauthenticated.text, /Sign in to Planner/);
    await form(interaction, 'approve', []).expect(401);
    const browserCookies = await signIn();
    await call('get', interaction.headers.location)
      .set('Cookie', [...cookies(interaction), ...browserCookies].join('; '))
      .expect('Referrer-Policy', 'same-origin')
      .expect(
        200,
        /Create, edit and trash cards.*Only permanent card deletion requires your further approval/,
      );
    await form(interaction, 'approve', browserCookies).set('Origin', 'null').expect(403);
    const decline = await form(interaction, 'decline', browserCookies)
      .set('Accept', 'application/json, */*, text/html;q=0')
      .expect(303);
    assert.equal(new URL(decline.headers.location).searchParams.get('error'), 'access_denied');
    await form(interaction, 'approve', browserCookies).expect(404);
  });

  const newReader = async (label) => {
    if (!(await InternalConfig.qm.getOneMain()).isInitialized) await signIn();
    return User.qm.createOne({
      email: `mcp-${label}-reader@example.test`,
      name: 'Reader',
      role: User.Roles.BOARD_USER,
      password: await bcrypt.hash(password, 4),
      isTotpEnabled: true,
      totpSecret: otpSecret,
    });
  };

  it('lists, searches, and fetches only visible workspace records', async function testWorkspaceReads() {
    this.timeout(15000);
    const reader = await newReader('workspace');
    const { project } = await Project.qm.createOne({ name: 'MCP workspace' }, { user });
    const { board, boardMembership } = await Board.qm.createOne(
      { name: 'Visible board', projectId: project.id, position: 100 },
      { user: reader },
    );
    const list = await List.create({
      boardId: board.id,
      name: 'Ready',
      type: List.Types.ACTIVE,
      position: 100,
    }).fetch();
    const card = await Card.qm.createOne({
      boardId: board.id,
      listId: list.id,
      name: 'MCP smoke 100%',
      description: 'Visible record',
      position: 100,
      type: Card.Types.PROJECT,
    });
    const attachment = await Attachment.qm.createOne({
      cardId: card.id,
      type: Attachment.Types.LINK,
      name: 'Reference',
      data: { url: 'https://link.example.test/path' },
    });

    const secondAttachment = await Attachment.qm.createOne({
      cardId: card.id,
      type: Attachment.Types.LINK,
      name: 'Another reference',
      data: { url: 'https://link.example.test/other' },
    });
    const createNotification = (userId) =>
      Notification.create({
        userId,
        cardId: card.id,
        boardId: board.id,
        type: Notification.Types.COMMENT_CARD,
        data: { internal: 'not exposed' },
      }).fetch();
    const [ownNotification, otherNotification] = await Promise.all([
      createNotification(reader.id),
      createNotification(user.id),
    ]);

    const browserCookies = await signIn(reader);
    const { code, verifier } = await grant(browserCookies, 'workspace:read');
    const { body: tokens } = await exchange(code, verifier).expect(200);
    const tool = async (name, args) =>
      (
        await rpc(tokens.access_token, {
          jsonrpc: '2.0',
          id: 2,
          method: 'tools/call',
          params: { name, arguments: args },
        }).expect(200)
      ).body.result;
    const projects = await tool('list_records', { type: 'project' });
    assert.ok(projects.structuredContent.items.some(({ id }) => id === project.id));
    const notifications = await tool('list_records', { type: 'notification' });
    assert.deepEqual(
      notifications.structuredContent.items.map(({ id }) => id),
      [ownNotification.id],
    );
    assert.equal('data' in notifications.structuredContent.items[0], false);
    assert.equal((await Notification.findOne(ownNotification.id)).isRead, false);
    assert.equal(
      (await tool('get_record', { type: 'notification', id: otherNotification.id })).isError,
      true,
    );
    assert.equal((await tool('get_record', { type: 'user', id: user.id })).isError, true);
    assert.equal((await tool('get_record', { type: 'card', id: 'invalid' })).isError, true);
    const search = await tool('search', { query: '100%' });
    assert.ok(search.structuredContent.results.some(({ id }) => id === `card:${card.id}`));
    const fetch = await tool('fetch', { id: `card:${card.id}` });
    assert.equal(fetch.structuredContent.text, 'Visible record');
    const attachments = { type: 'attachment', parent: { type: 'card', id: card.id }, limit: 1 };
    const nested = await tool('list_records', attachments);
    assert.equal(nested.structuredContent.items[0].id, attachment.id);
    assert.equal('data' in nested.structuredContent.items[0], false);
    const continuation = { ...attachments, afterId: nested.structuredContent.nextAfterId };
    assert.equal(continuation.afterId, attachment.id);
    const nextPage = await tool('list_records', continuation);
    assert.equal(nextPage.structuredContent.items[0].id, secondAttachment.id);
    assert.equal(nextPage.structuredContent.nextAfterId, null);
    assert.equal(
      JSON.stringify({ notifications, projects, fetch, nested }).includes(tokens.access_token),
      false,
    );

    // One live grant follows account roles and independent membership.
    await User.qm.updateOne(reader.id, { role: User.Roles.ADMIN });
    await BoardMembership.destroyOne(boardMembership.id);
    assert.equal(
      (await tool('get_record', { type: 'card', id: card.id })).structuredContent.id,
      card.id,
    );
    await User.qm.updateOne(reader.id, { role: User.Roles.PROJECT_OWNER });
    const denied = await tool('get_record', { type: 'card', id: card.id });
    assert.equal(denied.isError, true);
    assert.equal(denied.content[0].text, 'Record not found.');
    assert.equal(
      (await tool('get_record', { type: 'notification', id: ownNotification.id })).isError,
      true,
    );
    assert.deepEqual(
      (await tool('list_records', { type: 'notification' })).structuredContent.items,
      [],
    );
    const deniedPage = await tool('list_records', continuation);
    assert.equal(deniedPage.isError, true);
    assert.equal(deniedPage.content[0].text, denied.content[0].text);
    const deniedSearch = await tool('search', { query: '100%' });
    assert.equal(
      deniedSearch.structuredContent.results.some(({ id }) => id === `card:${card.id}`),
      false,
    );
  });

  it('round-trips bounded attachment files and checks current board access on every call', async function testAttachments() {
    this.timeout(15000);
    const reader = await newReader('files');
    const { project } = await Project.qm.createOne({ name: 'Files' }, { user });
    const { board, boardMembership } = await Board.qm.createOne(
      { name: 'Files', projectId: project.id, position: 100 },
      { user: reader },
    );
    const list = await List.create({
      boardId: board.id,
      type: List.Types.ACTIVE,
      position: 100,
      name: 'Files',
    }).fetch();
    const card = await Card.qm.createOne({
      boardId: board.id,
      listId: list.id,
      name: 'Files',
      type: Card.Types.PROJECT,
      position: 100,
    });
    const { code, verifier } = await grant(await signIn(reader), 'workspace:read');
    const { body: tokens } = await exchange(code, verifier).expect(200);
    const names = await toolNames(tokens.access_token);
    assert.ok(names.includes('upload_attachment') && names.includes('download_attachment'));
    const tool = async (name, args) =>
      (
        await rpc(tokens.access_token, {
          jsonrpc: '2.0',
          id: 2,
          method: 'tools/call',
          params: { name, arguments: args },
        }).expect(200)
      ).body.result;
    const payload = randomBytes(2 * 1024 * 1024);
    const input = {
      cardId: card.id,
      filename: 'example.bin',
      idempotencyKey: 'fixture-file-upload',
    };
    const send = (plan, bytes, token = tokens.access_token) =>
      call('put', new URL(plan.url).pathname)
        .set(plan.headers)
        .set('Authorization', `Bearer ${token}`)
        .send(bytes);
    const receive = (id) =>
      call('get', `/mcp/attachments/${id}`).set('Authorization', `Bearer ${tokens.access_token}`);
    const config = sails.config.custom;
    const { uploadsBasePath, maxUploadFileSize } = config;
    const dir = await mkdtemp(join(tmpdir(), 'planner-mcp-files-test-'));
    try {
      config.uploadsBasePath = dir;
      config.maxUploadFileSize = payload.length - 1;
      const plan = (await tool('upload_attachment', input)).structuredContent;
      assert.equal(plan.method, 'PUT');
      assert.equal(plan.maxBytes, payload.length - 1);
      await send(plan, payload, 'invalid').expect(401);
      await send(plan, payload).expect(413);
      config.maxUploadFileSize = payload.length;
      assert.equal(
        (await tool('upload_attachment', { ...input, filename: '../other' })).isError,
        true,
      );
      const {
        body: { id },
      } = await send(plan, payload).expect(201);
      await send(plan, payload).expect(200, { id, replayed: true });
      await send(plan, Buffer.from('a')).expect(409);
      assert.equal(await Attachment.count({ cardId: card.id }), 1);
      const metadata = (await tool('get_record', { type: 'attachment', id })).structuredContent;
      assert.equal(metadata.name, input.filename);
      assert.equal(metadata.contentBase64, undefined);
      await BoardMembership.updateOne(boardMembership.id).set({
        role: BoardMembership.Roles.VIEWER,
      });
      assert.equal((await tool('upload_attachment', input)).isError, true);
      await send(plan, payload).expect(403);
      const downloaded = (await tool('download_attachment', { id })).structuredContent;
      assert.equal(downloaded.filename, input.filename);
      assert.equal(downloaded.size, payload.length);
      assert.equal(downloaded.method, 'GET');
      assert.equal(downloaded.contentBase64, undefined);
      const response = await receive(id)
        .expect(200)
        .expect('Content-Type', 'application/octet-stream');
      assert.deepEqual(response.body, payload);
      // A stale metadata size must not let an oversized object through.
      const { data } = await Attachment.qm.getOneById(id);
      await truncate(
        join(dir, config.attachmentsPathSegment, data.uploadedFileId, data.filename),
        1024 ** 3 + 1,
      );
      await receive(id).expect(413);
      const link = await Attachment.qm.createOne({
        cardId: card.id,
        type: Attachment.Types.LINK,
        name: 'External',
        data: { url: 'https://example.test/' },
      });
      assert.equal((await tool('download_attachment', { id: link.id })).isError, true);
      await BoardMembership.destroyOne(boardMembership.id);
      assert.equal((await tool('delete_attachment', { id })).content[0].text, 'Record not found.');
      assert.ok(await Attachment.findOne(id));
      await receive(id).expect(404);
      assert.equal(
        (await tool('download_attachment', { id })).content[0].text,
        'Record not found.',
      );
    } finally {
      Object.assign(config, { uploadsBasePath, maxUploadFileSize });
      const { uploadedFiles } = await Attachment.qm.delete({ cardId: card.id });
      await Promise.all(uploadedFiles.map((file) => UploadedFile.qm.deleteOne(file.id)));
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('shares card commands and rechecks editor and destination permissions', async function testCardCommands() {
    this.timeout(15000);
    const { project } = await Project.qm.createOne({ name: 'Write workspace' }, { user });
    const createBoard = (name, position) =>
      Board.qm.createOne({ name, position, projectId: project.id }, { user });
    const source = await createBoard('Write source', 1);
    const destination = await createBoard('Write destination', 2);
    const createList = ({ board }, name) =>
      List.create({
        boardId: board.id,
        type: List.Types.ACTIVE,
        name,
        position: 100,
      }).fetch();
    const [ready, done] = await Promise.all([
      createList(source, 'Ready'),
      createList(destination, 'Done'),
    ]);

    const browserCookies = await signIn();
    const { code, verifier } = await grant(browserCookies, 'workspace:read');
    const { body: tokens } = await exchange(code, verifier).expect(200);
    assert.ok((await toolNames(tokens.access_token)).includes('create_card'));
    const callTool = async (name, args) =>
      (
        await rpc(tokens.access_token, {
          jsonrpc: '2.0',
          id: 2,
          method: 'tools/call',
          params: { name, arguments: args },
        }).expect(200)
      ).body.result;
    const succeeded = async (name, args) => {
      const result = await callTool(name, args);
      assert.equal(result.isError, undefined, JSON.stringify(result));
      return result.structuredContent;
    };
    const denied = async (name, args) => assert.equal((await callTool(name, args)).isError, true);

    const newCard = {
      listId: ready.id,
      type: 'project',
      position: 100,
      name: 'Created from MCP',
      idempotencyKey: 'fixture-key-for-create',
    };
    const socketEvents = [];
    const webhookEvents = [];
    const { broadcast } = sails.sockets;
    const originalFetch = global.fetch;
    const url = 'https://mcp-webhook-fixture.example.test/';
    const webhook = await Webhook.create({
      url,
      name: 'Write fixture',
      boardId: source.board.id,
      events: [Webhook.Events.CARD_CREATE],
    }).fetch();
    let id;
    try {
      sails.sockets.broadcast = (...args) => {
        socketEvents.push(args);
        return broadcast(...args);
      };
      global.fetch = (input, init) => {
        if (input !== url) return originalFetch(input, init);
        webhookEvents.push(JSON.parse(init.body));
        return Promise.resolve(new Response(null, { status: 204 }));
      };
      ({ id } = await succeeded('create_card', newCard));
    } finally {
      sails.sockets.broadcast = broadcast;
      global.fetch = originalFetch;
      await Webhook.destroyOne(webhook.id);
    }
    assert.ok(
      socketEvents.some(
        ([room, event, data]) =>
          room === `board:${source.board.id}` && event === 'cardCreate' && data.item.id === id,
      ),
    );
    assert.ok(
      webhookEvents.some(
        ({ event, data }) => event === Webhook.Events.CARD_CREATE && data.item.id === id,
      ),
    );
    assert.deepEqual(await succeeded('create_card', newCard), { id, replayed: true });
    await denied('create_card', { ...newCard, name: 'Conflicting retry' });
    assert.equal(await Card.count({ listId: ready.id }), 1);
    assert.equal(await Action.count({ cardId: id, type: Action.Types.CREATE_CARD }), 1);
    await succeeded('edit_card', { id, name: 'Edited from MCP' });
    const { id: duplicateId } = await succeeded('duplicate_card', {
      id,
      position: 200,
      idempotencyKey: 'fixture-key-for-duplicate',
    });
    assert.notEqual(duplicateId, id);
    await succeeded('reorder_card', { id, position: 0 });
    assert.equal((await Card.qm.getByListId(ready.id))[0].id, id);

    const archive = source.lists.find(({ type }) => type === List.Types.ARCHIVE);
    const trash = source.lists.find(({ type }) => type === List.Types.TRASH);
    await succeeded('archive_card', { id });
    assert.equal((await Card.findOne(id)).listId, archive.id);
    assert.equal(await Action.count({ cardId: id, type: Action.Types.MOVE_CARD }), 1);
    await succeeded('restore_card', { id, position: 0 });
    await succeeded('trash_card', { id });
    assert.equal((await Card.findOne(id)).listId, trash.id);
    await succeeded('restore_card', { id, position: 0 });
    assert.equal((await Card.findOne(id)).listId, ready.id);

    const label = await Label.create({
      boardId: source.board.id,
      name: 'MCP label',
      position: 100,
      color: 'berry-red',
    }).fetch();
    const labelInput = { cardId: id, labelId: label.id };
    await succeeded('add_card_label', labelInput);
    await succeeded('remove_card_label', labelInput);
    await succeeded('add_card_assignee', { cardId: id, userId: user.id });
    await succeeded('remove_card_assignee', { cardId: id, userId: user.id });
    const { id: commentId } = await succeeded('add_card_comment', {
      cardId: id,
      text: 'Comment from MCP',
      idempotencyKey: 'fixture-key-for-comment',
    });
    await succeeded('edit_card_comment', { id: commentId, text: 'Edited comment' });
    await succeeded('remove_card_comment', { id: commentId });
    assert.equal(await Comment.findOne(commentId), undefined);
    const { id: checklistId } = await succeeded('add_card_checklist', {
      cardId: id,
      name: 'Checklist',
      position: 100,
      idempotencyKey: 'fixture-key-for-checklist',
    });
    const { id: taskId } = await succeeded('add_checklist_task', {
      taskListId: checklistId,
      name: 'Task',
      position: 100,
      idempotencyKey: 'fixture-key-for-task',
    });
    await succeeded('edit_checklist_task', { id: taskId, isCompleted: true });
    assert.equal((await Task.findOne(taskId)).isCompleted, true);
    await denied('edit_checklist_task', { id: taskId, position: -1 });
    await succeeded('remove_checklist_task', { id: taskId });
    await succeeded('remove_card_checklist', { id: checklistId });
    assert.equal(await Task.findOne(taskId), undefined);
    assert.equal(await TaskList.findOne(checklistId), undefined);
    assert.ok(await Card.findOne(id));

    const group = await CustomFieldGroup.create({
      cardId: id,
      name: 'Group',
      position: 100,
    }).fetch();
    const field = await CustomField.create({
      customFieldGroupId: group.id,
      name: 'Code',
      position: 100,
    }).fetch();
    const fieldInput = { cardId: id, customFieldGroupId: group.id, customFieldId: field.id };
    const { id: valueId } = await succeeded('set_card_custom_field_value', {
      ...fieldInput,
      content: 'abc',
    });
    assert.equal((await CustomFieldValue.findOne(valueId)).content, 'abc');
    const otherGroup = await CustomFieldGroup.create({
      cardId: duplicateId,
      name: 'Other',
      position: 100,
    }).fetch();
    await denied('set_card_custom_field_value', {
      ...fieldInput,
      customFieldGroupId: otherGroup.id,
      content: 'abc',
    });
    await succeeded('clear_card_custom_field_value', fieldInput);
    assert.equal(await CustomFieldValue.findOne(valueId), undefined);

    const destinationRole = (role) =>
      BoardMembership.updateOne(destination.boardMembership.id).set({ role });
    await destinationRole(BoardMembership.Roles.VIEWER);
    const move = { id, boardId: destination.board.id, listId: done.id, position: 20 };
    await denied('move_card', move);
    assert.equal((await Card.findOne(id)).listId, ready.id);
    await BoardMembership.updateOne(source.boardMembership.id).set({
      role: BoardMembership.Roles.VIEWER,
    });
    await denied('edit_card', { id, name: 'Not allowed' });
    await denied('add_card_label', labelInput);
    await denied('create_card', { ...newCard, idempotencyKey: 'fixture-key-for-viewer' });
    await BoardMembership.updateOne(source.boardMembership.id).set({
      role: BoardMembership.Roles.EDITOR,
    });
    await destinationRole(BoardMembership.Roles.EDITOR);
    const settings = { ticketingEnabled: true, ticketPrefix: 'WS' };
    await Board.qm.updateOne(source.board.id, settings);
    await Board.qm.updateOne(destination.board.id, settings);
    await denied('create_card', { ...newCard, idempotencyKey: 'fixture-no-ticketkind' });
    const createTicket = (ticketKind) => ({
      ...newCard,
      ticketKind,
      idempotencyKey: `fixture-mcp-ticket-${ticketKind}`,
    });
    const bugArgs = createTicket('bugFixRequest');
    await denied('create_card', { ...bugArgs, ticketIndex: 123 });
    const bug = await succeeded('create_card', bugArgs);
    assert.deepEqual(await succeeded('create_card', bugArgs), { id: bug.id, replayed: true });
    const readCard = (card) => succeeded('get_record', { type: 'card', id: card.id });
    assert.equal((await readCard(bug)).ticketCode, 'WS-BG-001');
    assert.equal(
      (await succeeded('get_record', { type: 'board', id: source.board.id })).ticketPrefix,
      'WS',
    );
    await denied('move_card', { ...move, id: bug.id });
    await denied('edit_card', { id: bug.id, ticketKind: 'generic' });
    await denied('duplicate_card', {
      id: bug.id,
      ticketKind: 'generic',
      position: 1,
      idempotencyKey: 'fixture-mcp-no-copy',
    });
    const generic = await succeeded('create_card', createTicket('generic'));
    const feature = await succeeded('create_card', createTicket('featureRequest'));
    const change = await succeeded('create_card', createTicket('changeRequest'));
    assert.equal((await readCard(feature)).ticketCode, 'WS-FR-001');
    assert.equal((await readCard(change)).ticketCode, 'WS-CR-001');
    const copied = await succeeded('duplicate_card', {
      ...move,
      id: generic.id,
      ticketKind: 'bugFixRequest',
      idempotencyKey: 'fixture-mcp-copy-generic',
    });
    assert.equal((await readCard(copied)).ticketCode, 'WS-BG-001');
    const mirror = await Promise.all(
      ['featureRequest', 'changeRequest', 'generic', 'bugFixRequest'].map(async (ticketKind) => {
        const result = await succeeded('create_card', {
          ...createTicket(ticketKind),
          listId: done.id,
          idempotencyKey: `fixture-mcp-mirror-${ticketKind}`,
        });
        return (await readCard(result)).ticketCode ?? null;
      }),
    );
    assert.deepEqual(mirror, ['WS-FR-001', 'WS-CR-001', null, 'WS-BG-002']);
    const moveCriteria = { cardId: id, type: Action.Types.MOVE_CARD };
    const previousMoves = await Action.count(moveCriteria);
    await succeeded('move_card', move);
    assert.equal((await Card.findOne(id)).listId, done.id);
    // The existing REST command logs same-board list moves, not board transfers.
    assert.equal(await Action.count(moveCriteria), previousMoves);
  });

  describe('expanded card tools', function expandedCardTools() {
    this.timeout(15000);
    let account;
    let token;
    let first;
    let second;

    const invoke = async (name, args) =>
      (
        await rpc(token, {
          jsonrpc: '2.0',
          id: 2,
          method: 'tools/call',
          params: { name, arguments: args },
        }).expect(200)
      ).body.result;
    const run = async (name, args) => {
      const result = await invoke(name, args);
      assert.equal(
        result.isError,
        undefined,
        `${name}: ${result.isError ? result.content[0].text : ''}`,
      );
      return result.structuredContent;
    };
    const read = (card) => run('get_record', { type: 'card', id: card.id });
    const deny = async (name, args) => assert.equal((await invoke(name, args)).isError, true);
    const fixture = async () => {
      const { project } = await Project.qm.createOne({ name: 'Ticket tools' }, { user });
      const { board } = await Board.qm.createOne(
        {
          name: 'Tools',
          projectId: project.id,
          position: 100,
          ticketPrefix: 'CASE',
          ticketingEnabled: true,
        },
        { user },
      );
      const membership = await BoardMembership.qm.createOne({
        boardId: board.id,
        projectId: project.id,
        userId: account.id,
        role: BoardMembership.Roles.EDITOR,
      });
      const list = await List.qm.createOne({
        name: 'Ready',
        boardId: board.id,
        position: 10,
        type: List.Types.ACTIVE,
      });
      const card = await Card.qm.createOne({
        boardId: board.id,
        listId: list.id,
        ticketKind: 'bugFixRequest',
        name: 'A broken filter',
        type: Card.Types.PROJECT,
        position: 1,
      });
      return { board, card, membership };
    };

    before(async () => {
      account = await User.qm.createOne({
        email: 'card-tools@example.test',
        name: 'Card tools',
        role: User.Roles.BOARD_USER,
        password: await bcrypt.hash(password, 4),
        isTotpEnabled: true,
        totpSecret: otpSecret,
      });
      const browserCookies = await signIn(account);
      const { code, verifier } = await grant(browserCookies, 'workspace:read');
      const { body } = await exchange(code, verifier).expect(200);
      token = body.access_token;
      first = await fixture();
      second = await fixture();
    });

    it('uses current permissions for both legacy scope forms without further consent', async () => {
      const session = await signIn(account);
      const { code, verifier } = await grant(session, 'workspace:read cards:write');
      const { body } = await exchange(code, verifier).expect(200);
      const grants = [token, body.access_token];
      const [readTools, writeTools] = await Promise.all(grants.map(toolNames));
      assert.deepEqual(readTools, writeTools);
      const page = await call('get', '/mcp/oauth/connections')
        .set('Cookie', session.join('; '))
        .expect(200);
      assert.match(page.text, /within your current Planner permissions/);
      assert.doesNotMatch(page.text, /workspace:read/);

      const { card, membership } = await fixture();
      const edit = async (bearer, name) =>
        (
          await rpc(bearer, {
            jsonrpc: '2.0',
            id: 3,
            method: 'tools/call',
            params: { name: 'edit_card', arguments: { id: card.id, name } },
          }).expect(200)
        ).body.result;
      assert.equal((await edit(token, 'Allowed')).structuredContent.id, card.id);
      assert.equal((await edit(body.access_token, 'Permitted')).structuredContent.id, card.id);
      await BoardMembership.updateOne(membership.id).set({ role: BoardMembership.Roles.VIEWER });
      const denied = await Promise.all(grants.map((bearer) => edit(bearer, 'Denied')));
      denied.forEach((result) => assert.equal(result.isError, true));
      assert.equal((await Card.findOne(card.id)).name, 'Permitted');
      await BoardMembership.destroyOne(membership.id);
    });

    it('scopes names, kind filters and continuation pages to the selected board', async () => {
      const { card, board } = first;
      const boardId = board.id;
      const scoped = (args) => run('list_board_cards', { boardId, ...args });
      const generic = await Card.create({
        boardId,
        listId: card.listId,
        name: 'Legacy',
        type: 'story',
        position: 20,
      }).fetch();
      const trash = await List.qm.getOneTrashByBoardId(boardId);
      const removed = await Card.qm.createOne({
        boardId,
        listId: trash.id,
        name: 'Removed',
        type: 'story',
        ticketKind: 'generic',
      });
      const initial = await scoped({ limit: 1 });
      assert.equal(initial.items[0].id, card.id);
      assert.equal(initial.nextAfterId, card.id);
      assert.deepEqual(
        (await scoped({ afterId: card.id })).items.map((item) => item.id),
        [generic.id],
      );
      assert.deepEqual(
        (await scoped({ ticketKind: 'generic' })).items.map((item) => item.id),
        [generic.id],
      );
      assert.deepEqual(
        (await scoped({ scope: 'trash' })).items.map((item) => item.id),
        [removed.id],
      );
      assert.equal((await scoped({ scope: 'all' })).items.length, 3);
      assert.equal(
        (await scoped({ query: 'CASE-BG-001', ticketKind: 'bugFixRequest' })).items[0].id,
        card.id,
      );
      assert.equal((await scoped({ listId: second.card.listId })).items.length, 0);
      assert.deepEqual(
        (await run('search', { query: 'broken', boardId })).results.map((r) => r.id),
        [`card:${card.id}`],
      );
    });

    it('disambiguates ticket lookup and hides matches after membership removal', async () => {
      const names = await toolNames(token);
      [
        'get_card_by_ticket',
        'set_card_cover',
        'set_card_subscription',
        'set_card_stopwatch',
        'rename_attachment',
        'delete_attachment',
      ].forEach((name) => assert.ok(names.includes(name)));
      const lookup = (board) => ({ boardId: board.id, ticketCode: ' case-bg-001 ' });
      const search = () => run('search', { query: 'case-bg-001' });
      const { results } = await search();
      assert.deepEqual(
        results.map((item) => item.boardId),
        [first.board.id, second.board.id],
      );
      assert.equal((await run('get_card_by_ticket', lookup(first.board))).id, first.card.id);
      assert.equal((await run('get_card_by_ticket', lookup(second.board))).id, second.card.id);
      assert.equal((await run('fetch', { id: results[0].id })).metadata.ticketCode, 'CASE-BG-001');
      await BoardMembership.destroyOne(second.membership.id);
      assert.equal(
        (await invoke('get_card_by_ticket', lookup(second.board))).content[0].text,
        'Record not found.',
      );
      assert.equal((await search()).results.length, 1);
      await deny('list_board_cards', { boardId: second.board.id });
      await deny('search', { boardId: second.board.id, query: 'CASE-BG-001' });
    });

    it('starts, stops, corrects and clears time; subscriptions are private and work for viewers', async () => {
      const { card, membership } = first;
      const { id } = card;
      const timer = (action, totalSeconds) =>
        run('set_card_stopwatch', { id, action, totalSeconds });
      await timer('set', 30);
      await timer('start');
      assert.ok((await read(card)).stopwatch.startedAt);
      await deny('set_card_stopwatch', { id, action: 'start' });
      await timer('set', 42);
      assert.ok((await read(card)).stopwatch.startedAt);
      await timer('stop');
      const stopped = await read(card);
      assert.equal(stopped.stopwatch.startedAt, null);
      assert.ok(stopped.stopwatch.total >= 42);
      await deny('set_card_stopwatch', { id, action: 'set' });
      await deny('set_card_stopwatch', { id, action: 'set', totalSeconds: -1 });
      await deny('set_card_stopwatch', { id, action: 'stop', totalSeconds: 99 });
      await timer('clear');
      assert.equal((await read(card)).stopwatch, null);
      await BoardMembership.updateOne(membership.id).set({ role: BoardMembership.Roles.VIEWER });
      try {
        await deny('set_card_stopwatch', { id, action: 'start' });
        await run('set_card_subscription', { id, isSubscribed: true });
        assert.equal((await read(card)).isSubscribed, true);
        assert.equal(await CardSubscription.count({ cardId: id, userId: user.id }), 0);
        await deny('set_card_subscription', { id, isSubscribed: true, userId: user.id });
        await run('set_card_subscription', { id, isSubscribed: false });
        assert.equal((await read(card)).isSubscribed, false);
      } finally {
        await BoardMembership.updateOne(membership.id).set({ role: BoardMembership.Roles.EDITOR });
      }
    });

    it('only accepts cover images from the same card and can clear the cover', async () => {
      const { card } = first;
      const file = await UploadedFile.qm.createOne({
        type: UploadedFile.Types.ATTACHMENT,
        size: '10',
      });
      const image = await Attachment.qm.createOne({
        cardId: card.id,
        type: Attachment.Types.FILE,
        name: 'Cover',
        data: {
          uploadedFileId: file.id,
          filename: 'cover.png',
          image: { thumbnailsExtension: 'png' },
        },
      });
      try {
        const metadata = await run('get_record', { type: 'attachment', id: image.id });
        assert.equal(metadata.canBeCover, true);
        assert.equal(metadata.data, undefined);
        const cover = { id: card.id, coverAttachmentId: image.id };
        await run('set_card_cover', cover);
        assert.equal((await read(card)).coverAttachmentId, image.id);
        await run('set_card_cover', { id: card.id, coverAttachmentId: null });
        assert.equal((await read(card)).coverAttachmentId, null);
        const other = await Card.qm.createOne({
          boardId: card.boardId,
          listId: card.listId,
          name: 'Other',
          type: 'story',
          ticketKind: 'generic',
          position: 20,
        });
        await deny('set_card_cover', { ...cover, id: other.id });
        const copy = await Attachment.qm.createOne({
          cardId: other.id,
          type: image.type,
          name: image.name,
          data: image.data,
        });
        await run('set_card_cover', cover);
        await run('delete_attachment', { id: image.id });
        assert.equal((await read(card)).coverAttachmentId, null);
        assert.equal(await Attachment.findOne(image.id), undefined);
        assert.ok(await Attachment.findOne(copy.id));
        assert.ok(await UploadedFile.findOne(file.id));
        await Attachment.qm.deleteOne(copy.id);
      } finally {
        await Attachment.qm.deleteOne(image.id);
        await UploadedFile.qm.deleteOne(file.id);
      }
    });

    it('lets editors delete attachments directly without deleting the card', async () => {
      const { card, membership } = first;
      const link = await Attachment.qm.createOne({
        cardId: card.id,
        type: Attachment.Types.LINK,
        name: 'Reference',
        data: { hostname: 'example.test', url: 'https://example.test/' },
      });
      const { id } = link;
      await deny('set_card_cover', { id: card.id, coverAttachmentId: id });
      await run('rename_attachment', { id, name: 'Updated link' });
      await BoardMembership.updateOne(membership.id).set({ role: BoardMembership.Roles.VIEWER });
      try {
        await deny('rename_attachment', { id, name: 'Denied' });
        await deny('delete_attachment', { id });
        assert.equal((await Attachment.findOne(id)).name, 'Updated link');
      } finally {
        await BoardMembership.updateOne(membership.id).set({ role: BoardMembership.Roles.EDITOR });
      }
      assert.deepEqual(await run('delete_attachment', { id }), { id });
      assert.equal(await Attachment.findOne(id), undefined);
      assert.ok(await Card.findOne(card.id));
      await deny('delete_attachment', { id });
    });
  });

  it('requires single-use browser approval to permanently delete the specific card in Trash', async function testPermanentDeletion() {
    this.timeout(15000);
    const { project } = await Project.qm.createOne({ name: 'Deletion workspace' }, { user });
    const { board, boardMembership, lists } = await Board.qm.createOne(
      {
        projectId: project.id,
        name: 'Deletion board',
        position: 100,
        ticketingEnabled: true,
        ticketPrefix: 'WS',
      },
      { user },
    );
    const trash = lists.find(({ type }) => type === List.Types.TRASH);
    const archive = lists.find(({ type }) => type === List.Types.ARCHIVE);
    const [card, other] = await Promise.all(
      ['Delete this card', 'Do not delete'].map((name) =>
        Card.qm.createOne({
          name,
          ticketKind: name === 'Delete this card' ? 'bugFixRequest' : 'generic',
          boardId: board.id,
          listId: trash.id,
          type: Card.Types.PROJECT,
          listChangedAt: new Date().toISOString(),
        }),
      ),
    );
    const browserCookies = await signIn();
    const browser = (method, path) => call(method, path).set('Cookie', browserCookies.join('; '));
    const { code, verifier } = await grant(browserCookies, 'workspace:read');
    const { body: tokens } = await exchange(code, verifier).expect(200);
    const requestDeletion = async (target) =>
      (
        await rpc(tokens.access_token, {
          jsonrpc: '2.0',
          id: 2,
          method: 'tools/call',
          params: { name: 'request_card_deletion', arguments: { id: target } },
        }).expect(200)
      ).body.result;
    const approvalPath = async () => {
      const result = await requestDeletion(card.id);
      assert.equal(result.structuredContent.status, 'pending_approval');
      assert.equal((await Card.findOne(card.id)).listId, trash.id);
      return new URL(result.structuredContent.approvalUrl).pathname;
    };
    const decide = (path, decision) => browser('post', `${path}/${decision}`).set('Origin', origin);

    const cancelled = await approvalPath();
    const page = await browser('get', cancelled).expect(200);
    assert.match(page.text, /Delete this card/);
    await call('post', `${cancelled}/approve`).set('Origin', origin).expect(401);
    await browser('post', `${cancelled}/approve`)
      .set('Origin', 'https://other.example.test')
      .expect(403);
    await decide(cancelled, 'cancel').expect(200);
    await decide(cancelled, 'approve').expect(404);
    assert.ok(await Card.findOne(card.id));

    const expired = await approvalPath();
    const entries = sails.getDatastore().manager.db.collection('mcp_oauth_entries');
    await entries.updateOne(
      { _id: `card-delete:${hash(expired.split('/').pop())}` },
      { $set: { expiresAt: new Date(0) } },
    );
    await decide(expired, 'approve').expect(404);

    const stale = await approvalPath();
    await Card.updateOne(card.id).set({ listId: archive.id });
    await decide(stale, 'approve').expect(404);
    assert.equal((await requestDeletion(card.id)).isError, true);
    await Card.updateOne(card.id).set({ listId: trash.id });
    const denied = await approvalPath();
    await BoardMembership.updateOne(boardMembership.id).set({ role: BoardMembership.Roles.VIEWER });
    await decide(denied, 'approve').expect(404);
    await BoardMembership.updateOne(boardMembership.id).set({ role: BoardMembership.Roles.EDITOR });

    const approved = await approvalPath();
    await decide(approved, 'approve').expect(200);
    assert.equal(await Card.findOne(card.id), undefined);
    assert.ok(await Card.findOne(other.id));
    await decide(approved, 'approve').expect(404);
    const next = await Card.qm.createOne({
      boardId: board.id,
      listId: trash.id,
      name: 'Next',
      type: 'story',
      ticketKind: 'bugFixRequest',
    });
    assert.equal(next.ticketCode, 'WS-BG-002');
  });

  it('reserves the full batch cost across connections before dispatch', async function rateLimit() {
    this.timeout(10000);
    const editor = await User.qm.createOne({
      email: 'mcp-budget@example.test',
      name: 'Budget',
      role: User.Roles.BOARD_USER,
      password: await bcrypt.hash(password, 4),
      isTotpEnabled: true,
      totpSecret: otpSecret,
    });
    const { project } = await Project.qm.createOne({ name: 'Budget' }, { user });
    const { board } = await Board.qm.createOne(
      { projectId: project.id, name: 'Budget', position: 100 },
      { user },
    );
    await BoardMembership.qm.createOne({
      boardId: board.id,
      projectId: project.id,
      userId: editor.id,
      role: BoardMembership.Roles.EDITOR,
    });
    const list = await List.qm.createOne({
      boardId: board.id,
      type: List.Types.ACTIVE,
      position: 1,
      name: 'Budget',
    });
    if (!(await InternalConfig.qm.getOneMain()).isInitialized) await signIn();
    const session = await signIn(editor);
    const connect = async () => {
      const { code, verifier } = await grant(session, 'workspace:read');
      return (await exchange(code, verifier).expect(200)).body.access_token;
    };
    const first = await connect();
    const second = await connect();
    const items = [1, 2].map((position) => ({
      operation: 'create_card',
      listId: list.id,
      name: 'Charged',
      type: 'story',
      position,
      idempotencyKey: `budget-fixture-item-${position}`,
    }));
    const batch = {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'bulk_card_commands', arguments: { items } },
    };
    const { mcpRequestsPerMinute } = sails.config.custom;
    try {
      sails.config.custom.mcpRequestsPerMinute = 3;
      // Prime this account with a short first window, without changing the app clock.
      sails.helpers.utils.checkRateLimit.with({
        key: `mcp:user:${editor.id}`,
        windowSeconds: 1,
        max: 3,
      });
      await rpc(first).expect(200);
      const denied = await rpc(second, batch).expect(429).expect('Retry-After', '1');
      assert.match(denied.body.error.message, /Retry after 1 second/);
      assert.equal(await Card.count({ listId: list.id }), 0);
      await rpc(second).expect(200);
      await rpc(first).expect(429);
      await new Promise((resolve) => {
        setTimeout(resolve, 1050);
      });
      const accepted = await rpc(second, batch).expect(200);
      assert.equal(accepted.body.result.structuredContent.results.length, 2);
      assert.equal(await Card.count({ listId: list.id }), 2);
      await rpc(first).expect(200);
      await rpc(second).expect(429);
    } finally {
      sails.config.custom.mcpRequestsPerMinute = mcpRequestsPerMinute;
    }
  });

  const exerciseAgentWorkflow = async ({ board, list, editor, peer, viewer }) => {
    const run = async (agent, name, args) => {
      const result = await agent.callTool({ name, arguments: args });
      assert.equal(result.isError, undefined, name);
      return result.structuredContent;
    };
    const description = `${'🗂'.repeat(8192)}end of text`;
    const items = [
      {
        operation: 'create_card',
        listId: list.id,
        name: 'Shared work',
        type: 'project',
        description,
        position: 15,
        idempotencyKey: 'combined-sdk-create',
      },
    ];
    const { results } = await run(editor, 'bulk_card_commands', { items });
    const [{ id, status }] = results;
    assert.equal(status, 'success');
    const replay = await run(peer, 'bulk_card_commands', { items });
    assert.equal(replay.results[0].status, 'replayed');
    assert.equal(replay.results[0].id, id);

    const { results: hits } = await run(viewer, 'search', {
      boardId: board.id,
      query: 'end of text',
      includeContent: true,
    });
    assert.deepEqual(
      hits.map((hit) => hit.id),
      [`card:${id}`],
    );
    const field = { type: 'card', id, field: 'description' };
    const first = await run(editor, 'read_record_text', field);
    assert.ok(first.nextCursor);
    const last = await run(peer, 'read_record_text', { ...field, cursor: first.nextCursor });
    assert.equal(first.text + last.text, description);
    assert.equal(last.nextCursor, null);

    const bytes = randomBytes(101);
    const { uploadId } = await run(editor, 'begin_attachment_upload', {
      cardId: id,
      size: bytes.length,
      filename: 'shared.bin',
      idempotencyKey: 'combined-sdk-attachment',
    });
    await run(peer, 'write_attachment_chunk', {
      uploadId,
      offset: 0,
      dataBase64: bytes.toString('base64'),
    });
    const file = await run(editor, 'finish_attachment_upload', { uploadId });
    const read = await run(viewer, 'read_attachment_chunk', { id: file.id, offset: 0 });
    assert.deepEqual(Buffer.from(read.dataBase64, 'base64'), bytes);
    const denied = await run(viewer, 'bulk_card_commands', {
      items: [
        { operation: 'edit_card', id, name: 'Denied', idempotencyKey: 'combined-sdk-denied' },
      ],
    });
    assert.equal(denied.results[0].status, 'rejected');
    assert.equal((await Card.findOne(id)).name, 'Shared work');
    await run(editor, 'delete_attachment', { id: file.id });
    await run(peer, 'trash_card', { id });
    const pending = await run(editor, 'request_card_deletion', { id });
    assert.equal(pending.status, 'pending_approval');
    assert.ok(await Card.findOne(id));
  };

  it('uses the same tool discovery and card writes through the local SDK HTTP and stdio transports', async function testLocalTransports() {
    this.timeout(30000);
    const folder = await mkdtemp(join(tmpdir(), 'planner-mcp-test-'));
    const filename = join(folder, 'credentials.json');
    const launcher = join(__dirname, '../../../mcp/stdio.js');
    const env = { PLANNER_MCP_URL: resource, PLANNER_MCP_CREDENTIALS: filename };
    const httpClient = new Client({ name: 'planner-http-test', version: '1' });
    const stdioClient = new Client({ name: 'planner-stdio-test', version: '1' });
    const peer = new Client({ name: 'planner-stdio-peer', version: '1' });
    const viewer = new Client({ name: 'planner-viewer', version: '1' });
    const { uploadsBasePath } = sails.config.custom;
    let setup;
    try {
      const browserCookies = await signIn();
      const { code, verifier } = await grant(browserCookies, 'workspace:read cards:write');
      const { body: tokens } = await exchange(code, verifier).expect(200);
      await httpClient.connect(
        new StreamableHTTPClientTransport(new URL(resource), {
          requestInit: { headers: { authorization: `Bearer ${tokens.access_token}` } },
        }),
      );
      setup = spawn(process.execPath, [launcher, 'authorize'], {
        env,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      const setupExit = once(setup, 'exit');
      let setupStdout = '';
      setup.stdout.on('data', (data) => {
        setupStdout += data;
      });
      const authorizeUrl = await new Promise((resolve, reject) => {
        let stderr = '';
        setup.stderr.on('data', (data) => {
          stderr += data;
          const match = stderr.match(/\n(http[^\n]+)\n/);
          if (match) resolve(new URL(match[1]));
        });
        setupExit.then(
          () => reject(new Error('Local authorization process exited before starting.')),
          reject,
        );
      });
      const interaction = await call('get', authorizeUrl.pathname + authorizeUrl.search).expect(
        303,
      );
      const approved = await form(interaction, 'approve', browserCookies).expect(303);
      assert.equal((await fetch(approved.headers.location)).status, 200);
      assert.equal((await setupExit)[0], 0);
      assert.equal(setupStdout, '');
      assert.equal((await stat(filename)).mode.toString(8).slice(-3), '600');
      const { tokens: savedTokens } = JSON.parse(await readFile(filename, 'utf8'));
      await sails
        .getDatastore()
        .manager.db.collection('mcp_oauth_entries')
        .updateOne(
          { _id: `access:${hash(savedTokens.access_token)}` },
          { $set: { expiresAt: new Date(0) } },
        );

      await stdioClient.connect(
        new StdioClientTransport({
          command: process.execPath,
          args: [launcher],
          env,
          stderr: 'pipe',
        }),
      );
      await peer.connect(
        new StdioClientTransport({
          command: process.execPath,
          args: [launcher],
          env,
          stderr: 'pipe',
        }),
      );
      assert.equal(stdioClient.getServerVersion().name, 'planner');
      const { tools: httpTools } = await httpClient.listTools();
      const { tools: stdioTools } = await stdioClient.listTools();
      assert.deepEqual(stdioTools, httpTools);
      assert.ok(stdioTools.some(({ name }) => name === 'batch_discovery_questions'));
      assert.ok(!stdioTools.some(({ name }) => name === 'delete_discovery'));
      assert.ok(!JSON.stringify(stdioTools).includes('draftVersion'));
      assert.ok(stdioTools.some(({ name }) => name === 'move_card'));
      assert.ok(stdioTools.some(({ name }) => name === 'list_board_cards'));
      assert.ok(stdioTools.some(({ name }) => name === 'delete_attachment'));
      assert.ok(
        stdioTools.every(
          ({ name }) => !/^(?:create|edit|delete)_(?:board|list|project)$/.test(name),
        ),
      );

      const { project } = await Project.qm.createOne({ name: 'Local client workspace' }, { user });
      const { board } = await Board.qm.createOne(
        { name: 'Local client board', projectId: project.id, position: 100 },
        { user },
      );
      const [from, to] = await List.createEach([
        { boardId: board.id, type: List.Types.ACTIVE, position: 100, name: 'From' },
        { boardId: board.id, type: List.Types.ACTIVE, position: 200, name: 'To' },
      ]).fetch();
      await Promise.all(
        [httpClient, stdioClient].map(async (local, index) => {
          const get = await local.callTool({
            name: 'get_record',
            arguments: { type: 'board', id: board.id },
          });
          assert.equal(get.structuredContent.id, board.id);
          const create = await local.callTool({
            name: 'create_card',
            arguments: {
              listId: from.id,
              name: `Local fixture ${index}`,
              type: 'project',
              position: index,
              idempotencyKey: `local-fixture-key-${index}`,
            },
          });
          assert.ok(create.structuredContent?.id, JSON.stringify(create));
          const { id } = create.structuredContent;
          const move = await local.callTool({
            name: 'move_card',
            arguments: { id, listId: to.id, position: index },
          });
          assert.equal(move.structuredContent.id, id);
          assert.equal((await Card.findOne(id)).listId, to.id);
          const boardPage = await local.callTool({
            name: 'list_board_cards',
            arguments: { boardId: board.id, listId: to.id, ticketKind: 'generic' },
          });
          assert.ok(boardPage.structuredContent.items.some((item) => item.id === id));
        }),
      );
      const account = await User.qm.createOne({
        email: 'sdk-viewer@example.test',
        name: 'SDK Viewer',
        role: User.Roles.BOARD_USER,
        password: await bcrypt.hash(password, 4),
        isTotpEnabled: true,
        totpSecret: otpSecret,
      });
      await BoardMembership.qm.createOne({
        boardId: board.id,
        projectId: project.id,
        userId: account.id,
        role: BoardMembership.Roles.VIEWER,
      });
      const auth = await grant(await signIn(account), 'workspace:read');
      const { body } = await exchange(auth.code, auth.verifier).expect(200);
      await viewer.connect(
        new StreamableHTTPClientTransport(new URL(resource), {
          requestInit: { headers: { authorization: `Bearer ${body.access_token}` } },
        }),
      );
      assert.deepEqual((await viewer.listTools()).tools, stdioTools);
      sails.config.custom.uploadsBasePath = folder;
      await discoveryRoundTrip(httpClient, stdioClient, project.id, user);
      await exerciseAgentWorkflow({ board, list: from, editor: stdioClient, peer, viewer });
    } finally {
      sails.config.custom.uploadsBasePath = uploadsBasePath;
      if (setup && setup.exitCode === null) setup.kill();
      await Promise.all([httpClient.close(), stdioClient.close(), peer.close(), viewer.close()]);
      await rm(folder, { recursive: true, force: true });
    }
  });

  it('enforces PKCE, one-time codes, scopes, refresh, and revocation', async () => {
    const browserCookies = await signIn();
    const { code, verifier } = await grant(browserCookies, 'workspace:read');
    await exchange(code, 'wrong').expect(400);
    await exchange(code, verifier, { resource: 'https://other.example.test/mcp' }).expect(400);
    const { body: tokens } = await exchange(code, verifier).expect(200);
    assert.equal(tokens.scope, 'workspace:read');
    await rpc(tokens.access_token).expect(200);
    await exchange(code, verifier).expect(400);

    const entries = sails.getDatastore().manager.db.collection('mcp_oauth_entries');
    const key = { _id: `access:${hash(tokens.access_token)}` };
    await entries.updateOne(key, { $set: { resource: 'https://other.example.test/mcp' } });
    await rpc(tokens.access_token).expect(401);
    await entries.updateOne(key, { $set: { resource, expiresAt: new Date(0) } });
    await rpc(tokens.access_token).expect(401);

    const refresh = (data) =>
      call('post', '/mcp/oauth/token')
        .type('form')
        .send({
          client_id: client.client_id,
          grant_type: 'refresh_token',
          refresh_token: tokens.refresh_token,
          ...data,
        });
    await refresh({ scope: 'workspace:read cards:write' }).expect(400);
    const refreshed = await refresh({}).expect(200);
    await refresh({}).expect(400);
    assert.ok((await toolNames(refreshed.body.access_token)).includes('create_card'));

    const { code: writeCode, verifier: writeVerifier } = await grant(
      browserCookies,
      'workspace:read cards:write',
    );
    const write = await exchange(writeCode, writeVerifier).expect(200);
    assert.equal(write.body.scope, 'workspace:read cards:write');

    await call('post', '/mcp/oauth/revoke')
      .type('form')
      .send({
        client_id: client.client_id,
        token: refreshed.body.access_token,
      })
      .expect(200);
    await rpc(tokens.access_token).expect(401);
    await rpc(refreshed.body.access_token).expect(401);
    await User.updateOne(user.id).set({ isDeactivated: true });
    try {
      await rpc(write.body.access_token).expect(401);
    } finally {
      await User.updateOne(user.id).set({ isDeactivated: false });
    }
  });

  [searchCases, stdioCases, fileCases, bulkCases].forEach((register) => {
    register({
      session: () => ({ user, client, resource, otpSecret }),
      grant,
      exchange,
      signIn,
      password,
      call,
      rpc,
      toolNames,
      REDIRECT,
    });
  });
});
