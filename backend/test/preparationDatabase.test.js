import assert from 'node:assert/strict';
import test from 'node:test';
import { __test } from '../src/services/preparationDatabase.js';

test('classifies preparation database DNS, network, authentication, and configuration errors', () => {
  assert.equal(__test.connectionCategory(Object.assign(new Error('resolver refused'), {
    code: 'ECONNREFUSED',
    syscall: 'querySrv'
  })), 'dns');
  assert.equal(__test.connectionCategory(Object.assign(new Error('socket refused'), {
    code: 'ECONNREFUSED',
    syscall: 'connect'
  })), 'network');
  assert.equal(__test.connectionCategory(Object.assign(new Error('bad credentials'), {
    code: 18,
    codeName: 'AuthenticationFailed'
  })), 'authentication');
  assert.equal(__test.connectionCategory(Object.assign(new Error('bad URI'), {
    name: 'MongoParseError'
  })), 'configuration');
});

test('returns safe retryable errors without exposing the underlying connection message', () => {
  const cause = new Error('mongodb+srv://private-user:private-password@example.invalid');
  const error = __test.publicConnectionError('dns', cause);

  assert.equal(error.code, 'PREPARATION_DATABASE_DNS');
  assert.equal(error.statusCode, 503);
  assert.match(error.message, /DNS lookup failed/);
  assert.doesNotMatch(error.message, /private-user|private-password|mongodb\+srv/);
  assert.equal(error.cause, cause);
});

test('retries transient connection failures but not configuration or authentication failures', () => {
  assert.equal(__test.retryableConnectionError(Object.assign(new Error('temporary DNS failure'), {
    syscall: 'queryTxt',
    code: 'ECONNREFUSED'
  })), true);
  assert.equal(__test.retryableConnectionError(Object.assign(new Error('authentication failed'), {
    code: 18,
    codeName: 'AuthenticationFailed'
  })), false);
  assert.equal(__test.retryableConnectionError(Object.assign(new Error('invalid URI'), {
    name: 'MongoParseError'
  })), false);
});
