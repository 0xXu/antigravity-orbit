import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { it } from 'node:test';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import * as core from '../packages/core/dist/main.js';

const alice = 'alice@example.com';
const bob = 'bob@example.com';
function session(email) {
  return core.encodeKeychainOAuthPayload(email, {
    access_token: 'test-access', refresh_token: 'test-refresh-' + email, token_type: 'Bearer',
    expiry_timestamp: 1_900_000_000, expires_in: 3000, email,
  }, 'raw');
}

function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'orbit-native-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const store = {
    value: session(alice),
    async readPassword() { return this.value; },
    async writePassword(_s, _a, value) { this.value = value; },
    async deletePassword() { assert.fail('should never delete an existing native session'); },
  };
  const manager = new core.AccountManager(dir, store, { homeDir: dir });
  const options = { stateDbPath: path.join(dir, 'missing', 'state.vscdb'), isHostRunning: false };
  manager.save({
    email: bob, active: false, oauthToken: 'legacy', keychainPayload: session(bob),
  });
  return { manager, store, options, dir };
}

it('captures and switches a native desktop session without creating a legacy database', async (t) => {
  const { manager, store, options, dir } = setup(t);
  const captured = await manager.captureCurrentAccountAsync({ ...options, liveEmail: alice });
  assert.equal(captured.email, alice);
  assert.equal('keychainPayload' in captured, false);
  await assert.rejects(manager.switchAccountAsync(bob, { ...options, isHostRunning: true }), /still running/);
  const result = await manager.switchAccountAsync(bob, options);
  assert.equal(result.previousEmail, alice);
  assert.equal(result.keychainSynced, true);
  assert.equal(core.decodeKeychainOAuthToken(store.value).email, bob);
  assert.equal(manager.list().find(a => a.active).email, bob);
  assert.equal(fs.existsSync(options.stateDbPath), false);
  const journal = fs.readFileSync(path.join(dir, 'account-switch-journal.json'), 'utf8');
  assert.equal(JSON.parse(journal).status, 'complete');
  assert.doesNotMatch(journal, /test-refresh|previousKeychainPayload/);
});

it('rolls back the active session and index on a native-only switch failure', async (t) => {
  const { manager, store, options, dir } = setup(t);
  await manager.captureCurrentAccountAsync(options);
  const before = store.value;
  await assert.rejects(manager.switchAccountAsync(bob, {
    ...options, simulateFailureAfterMutate: true,
  }), /Simulated/);
  assert.equal(store.value, before);
  assert.equal(manager.list().find(a => a.active).email, alice);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'account-switch-journal.json'))).status, 'rolled_back');
});

it('rejects mismatched sessions and refuses to overwrite an unreadable native store', async (t) => {
  const { manager, store, options } = setup(t);
  await assert.rejects(manager.captureCurrentAccountAsync({ ...options, liveEmail: bob }), /不一致/);
  await assert.rejects(manager.harvestOutgoingAccountAsync({
    ...options, targetEmail: bob, liveEmail: bob,
  }), /不一致/);
  await assert.rejects(manager.switchAccountAsync(bob, options), /重新抓取/);
  assert.equal(core.decodeKeychainOAuthToken(store.value).email, alice);
  assert.equal(await manager.harvestOutgoingAccountAsync({ ...options, targetEmail: bob, liveEmail: alice }), true);
  store.value = session('new@example.com');
  await assert.rejects(manager.switchAccountAsync(bob, options), /重新抓取/);
  assert.equal(core.decodeKeychainOAuthToken(store.value).email, 'new@example.com');
  store.value = 'unrecognized';
  await assert.rejects(manager.switchAccountAsync(bob, options), /凭据/);
  assert.equal(store.value, 'unrecognized');
  store.value = null;
  await assert.rejects(manager.switchAccountAsync(bob, options), /凭据/);
  assert.equal(store.value, null);
  await assert.rejects(manager.captureCurrentAccountAsync(options), /登录/);
});

it('uses the bundled Windows keyring with an isolated test entry', {
  skip: process.platform !== 'win32' || process.arch !== 'x64',
}, async () => {
  const require = createRequire(import.meta.url);
  const binding = require('../packages/desktop/src-tauri/resources/core/keyring.win32-x64-msvc.node');
  const service = 'orbit-test-' + randomUUID();
  const account = 'fixture';
  const entry = binding.AsyncEntry.withTarget(service + ':' + account, service, account);
  const store = new core.WindowsKeychainStore();
  const payload = session(alice);
  try {
    await store.writePassword(service, account, payload);
    assert.equal(Buffer.from(await entry.getSecret()).toString('utf8'), payload);
    assert.equal(await store.readPassword(service, account), payload);
  } finally {
    await store.deletePassword(service, account);
  }
  assert.equal(await store.readPassword(service, account), null);
});
