import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createServer } from 'node:http';
import jwt from 'jsonwebtoken';
import { escapeRegex, parsePagination, pickFields, round2 } from '../src/common/utils/query.js';

const secret = 'security-test-secret';
let server;
let origin;

before(async () => {
  process.env.JWT_SECRET = secret;
  process.env.LAB_MODE = 'false';
  const { default: app } = await import('../src/app.js');
  server = createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
});

const get = (path, token) =>
  fetch(origin + path, token ? { headers: { Authorization: `Bearer ${token}` } } : {});

test('a refresh token is not accepted as a bearer credential', async () => {
  const access = jwt.sign({ id: 'user-1', role: 'admin', typ: 'access' }, secret);
  const refresh = jwt.sign({ id: 'user-1', typ: 'refresh' }, secret);

  assert.equal((await get('/api/services', access)).status, 200);
  assert.equal((await get('/api/services', refresh)).status, 401);
  assert.equal((await get('/api/services', jwt.sign({ id: 'user-1', role: 'admin' }, secret))).status, 200);
  assert.equal((await get('/api/services', 'not-a-token')).status, 401);
  assert.equal((await get('/api/services')).status, 401);
});

test('a token with no role cannot reach a role-restricted route', async () => {
  const token = jwt.sign({ id: 'user-1', typ: 'access' }, secret);
  const response = await fetch(origin + '/api/auth/staff', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ firstName: 'A', lastName: 'B', email: 'a@b.co', password: 'password123', role: 'admin' })
  });
  assert.equal(response.status, 403);
});

test('lab mode stays off on a production deployment', async () => {
  const previous = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  process.env.LAB_MODE = 'true';
  const warn = console.warn;
  console.warn = () => {};
  try {
    const { default: app } = await import('../src/app.js?lab-production-test');
    const prodServer = createServer(app);
    await new Promise((resolve) => prodServer.listen(0, '127.0.0.1', resolve));
    const prodOrigin = `http://127.0.0.1:${prodServer.address().port}`;
    try {
      const workspace = await fetch(prodOrigin + '/api/workspace');
      assert.equal((await workspace.json()).data.labMode, false);
      // no administrator token is minted, so the request is simply unauthenticated
      const patients = await fetch(prodOrigin + '/api/patients');
      assert.equal(patients.status, 401);
    } finally {
      await new Promise((resolve) => prodServer.close(resolve));
    }
  } finally {
    console.warn = warn;
    process.env.NODE_ENV = previous;
    process.env.LAB_MODE = 'false';
  }
});

test('search terms are escaped before they become patterns', () => {
  assert.equal(escapeRegex('.*'), '\\.\\*');
  assert.equal(escapeRegex('a+b(c)'), 'a\\+b\\(c\\)');
  assert.equal(escapeRegex('plain'), 'plain');
  assert.equal(escapeRegex('[x]'), '\\[x\\]');
});

test('page size is capped and the offset follows the page size', () => {
  assert.deepEqual(parsePagination({}), { page: 1, limit: 10, skip: 0 });
  assert.deepEqual(parsePagination({ page: '3', limit: '25' }), { page: 3, limit: 25, skip: 50 });
  assert.equal(parsePagination({ limit: '1000000' }).limit, 100);
  assert.equal(parsePagination({ page: '-4', limit: '0' }).page, 1);
  assert.equal(parsePagination({ limit: '0' }).limit, 1);
  assert.equal(parsePagination({ limit: 'abc' }).limit, 10);
});

test('money helpers stay on two decimals and update bodies are whitelisted', () => {
  assert.equal(round2(0.1 + 0.2), 0.3);
  assert.equal(round2(3 * 33.333), 100);
  assert.deepEqual(pickFields({ name: 'A', stock: 999, extra: 1 }, ['name']), { name: 'A' });
  assert.deepEqual(pickFields({}, ['name']), {});
});
