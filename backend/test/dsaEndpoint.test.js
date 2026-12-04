import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import app from '../src/app.js';

test('mounts the DSA API routes behind student authentication', async (context) => {
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  context.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
    server.closeAllConnections();
  }));

  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/dsa/problems?status=all`);
  const payload = await response.json();

  assert.equal(response.status, 401);
  assert.equal(payload.error.code, 'AUTHENTICATION_REQUIRED');
  assert.notEqual(payload.error.code, 'NOT_FOUND');
});
