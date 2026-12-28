const { createHmac, timingSafeEqual } = require('node:crypto');

// Only the position travels with the cursor, never the grant, query or field digest.
const readCursor = (context) => {
  const sign = (position) =>
    createHmac('sha256', sails.config.session.secret)
      .update(JSON.stringify(['planner-mcp-read-v1', ...context, position]))
      .digest('base64url');
  return {
    encode(value) {
      const position = Buffer.from(JSON.stringify(value)).toString('base64url');
      return `${position}.${sign(position)}`;
    },
    decode(cursor) {
      const [position] = cursor.split('.');
      const expected = Buffer.from(`${position}.${sign(position)}`);
      const actual = Buffer.from(cursor);
      if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
        const toolMessage = 'Invalid or stale cursor. Restart without a cursor.';
        throw Object.assign(new Error(toolMessage), { toolMessage });
      }
      return JSON.parse(Buffer.from(position, 'base64url').toString());
    },
  };
};

module.exports = { readCursor };
