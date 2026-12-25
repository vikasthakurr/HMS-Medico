import assert from 'node:assert/strict';
import { test } from 'node:test';
import jwt from 'jsonwebtoken';
import User from '../src/modules/auth/models/User.js';
import { forgotPassword, register } from '../src/modules/auth/controllers/authController.js';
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
