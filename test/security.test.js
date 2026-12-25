import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import jwt from 'jsonwebtoken';
import User from '../src/modules/auth/models/User.js';
import { forgotPassword, register } from '../src/modules/auth/controllers/authController.js';
import { isLabModeEnabled, validateJwtSecret } from '../src/config/security.js';
import { callHandler } from './helpers.js';

const secret = 'security-test-jwt-secret-0123456789abcdef';
process.env.JWT_SECRET = secret;

test('registration ignores a client-supplied role and creates a patient', async () => {
  const originalFindOne = User.findOne;
  const originalCreate = User.create;
  const created = [];
  try {
    User.findOne = async () => null;
    User.create = async (data) => {
      created.push(data);
      return {
        _id: 'synthetic-user-1',
        email: data.email,
        role: data.role,
        tokenVersion: 0,
        save: async () => {},
      };
    };

    const result = await callHandler(register, {
      body: {
        firstName: 'Synthetic',
        lastName: 'Patient',
        email: 'synthetic.patient@example.test',
        password: 'Synthetic-Passw0rd!',
        role: 'admin',
        phone: '9000000001',
      },
    });

    assert.equal(result.status, 201);
    assert.equal(created[0].role, 'patient');
    assert.equal(result.body.data.user.role, 'patient');
    const decoded = jwt.verify(result.body.data.accessToken, secret);
    assert.equal(decoded.role, 'patient');
  } finally {
    User.findOne = originalFindOne;
    User.create = originalCreate;
  }
});

test('forgot-password returns the same generic response for known and unknown emails without exposing a reset token', async () => {
  const originalFindOne = User.findOne;
  try {
    let savedUser;
    User.findOne = async ({ email }) =>
      email === 'known@example.test'
        ? (savedUser = {
            email,
            passwordResetToken: undefined,
            passwordResetExpires: undefined,
            save: async () => {},
          })
        : null;

    const known = await callHandler(forgotPassword, {
      body: { email: 'known@example.test' },
    });
    const unknown = await callHandler(forgotPassword, {
      body: { email: 'unknown@example.test' },
    });

    assert.equal(known.status, 200);
    assert.equal(unknown.status, 200);
    assert.deepEqual(known.body, unknown.body);
    assert.equal('resetToken' in known.body, false);
    assert.doesNotMatch(JSON.stringify(known.body), /resetToken/);
    assert.match(savedUser.passwordResetToken, /^[a-f0-9]{64}$/);
    assert.ok(savedUser.passwordResetExpires instanceof Date);
  } finally {
    User.findOne = originalFindOne;
  }
});

test('lab mode defaults off and is blocked in production unless explicitly allowed', async () => {
  assert.equal(isLabModeEnabled({}), false);
  assert.equal(isLabModeEnabled({ LAB_MODE: 'true' }), true);
  assert.equal(
    isLabModeEnabled({ LAB_MODE: 'true', NODE_ENV: 'production' }),
    false,
  );
  assert.equal(
    isLabModeEnabled({
      LAB_MODE: 'true',
      NODE_ENV: 'production',
      ALLOW_LAB_MODE: 'true',
    }),
    true,
  );
  assert.equal(isLabModeEnabled({ LAB_MODE: 'true', VERCEL: '1' }), false);

  const example = await readFile(new URL('../.env.example', import.meta.url), 'utf8');
  assert.match(example, /^LAB_MODE=false$/m);

  const previous = {
    NODE_ENV: process.env.NODE_ENV,
    LAB_MODE: process.env.LAB_MODE,
    ALLOW_LAB_MODE: process.env.ALLOW_LAB_MODE,
    VERCEL: process.env.VERCEL,
  };
  const restore = () => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  };
  const listen = (server) =>
    new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
  let server;
  try {
    process.env.NODE_ENV = 'production';
    process.env.LAB_MODE = 'true';
    delete process.env.ALLOW_LAB_MODE;
    delete process.env.VERCEL;
    const { default: blockedApp } = await import('../src/app.js?lab-mode-blocked-test');
    server = createServer(blockedApp);
    const blockedOrigin = `http://127.0.0.1:${await listen(server)}`;
    const blocked = await fetch(`${blockedOrigin}/api/workspace`);
    assert.equal((await blocked.json()).data.labMode, false);
    await new Promise((resolve) => server.close(resolve));

    process.env.ALLOW_LAB_MODE = 'true';
    const { default: allowedApp } = await import('../src/app.js?lab-mode-allowed-test');
    server = createServer(allowedApp);
    const allowedOrigin = `http://127.0.0.1:${await listen(server)}`;
    const allowed = await fetch(`${allowedOrigin}/api/workspace`);
    assert.equal((await allowed.json()).data.labMode, true);
  } finally {
    if (server?.listening) await new Promise((resolve) => server.close(resolve));
    restore();
  }
});

test('startup validation rejects missing, placeholder, and weak JWT secrets', async () => {
  assert.equal(validateJwtSecret(secret), secret);
  const previous = process.env.JWT_SECRET;
  try {
    delete process.env.JWT_SECRET;
    assert.throws(() => validateJwtSecret(), /JWT_SECRET/);
  } finally {
    process.env.JWT_SECRET = previous;
  }
  for (const weak of [
    '',
    'short-secret',
    'your_jwt_secret_here',
    'replace-with-a-real-secret-0123456789',
    'a'.repeat(40),
    'abcdefgh'.repeat(4),
    '12345678901234567890123456789012',
  ]) {
    assert.throws(() => validateJwtSecret(weak), /JWT_SECRET/);
  }

  try {
    process.env.JWT_SECRET = 'your_jwt_secret_here';
    await assert.rejects(
      import('../src/app.js?invalid-jwt-secret-test'),
      /JWT_SECRET/,
    );
  } finally {
    process.env.JWT_SECRET = previous;
  }
});
