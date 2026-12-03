const request = require('supertest');

describe('MCP disabled', () => {
  it('does not expose the protocol and leaves Planner bootstrap available', async () => {
    const app = request(sails.hooks.http.app);

    const wasEnabled = sails.config.custom.mcpEnabled;
    sails.config.custom.mcpEnabled = false;
    try {
      await app.post('/mcp').send({ jsonrpc: '2.0', method: 'initialize', id: 1 }).expect(404);
      await app.get('/api/bootstrap').expect(200);
    } finally {
      sails.config.custom.mcpEnabled = wasEnabled;
    }
  });
});
