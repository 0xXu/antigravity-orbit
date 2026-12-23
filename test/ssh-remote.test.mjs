import assert from 'node:assert/strict';
import { it } from 'node:test';
import { runInNewContext } from 'node:vm';
import { probeSshRemoteContext } from '../packages/core/dist/main.js';

const origin = 'https://127.0.0.1:9390';

function probe(window) {
  return probeSshRemoteContext({
    async send(method, { expression, awaitPromise }) {
      assert.equal(method, 'Runtime.evaluate');
      const value = runInNewContext(expression, { window, location: { origin } });
      return { result: { value: awaitPromise ? await value : value } };
    },
  });
}

it('treats a local Antigravity window with an empty SSH bridge as local', async () => {
  for (const sshRemote of [undefined, {}, { host: ' ', authority: null }, { host: 99, authority: '' }]) {
    assert.deepEqual(await probe({ sshRemote }), { isRemoteSsh: false, host: null, origin });
  }
});

it('recognizes a non-empty SSH host or authority on either bridge', async () => {
  for (const window of [
    { sshRemote: { host: ' dev-gpu ' } },
    { sshRemote: { host: '', authority: 'dev-gpu' } },
    { sshRemote: {}, __antigravitySshRemote: { host: 'dev-gpu' } },
  ]) {
    assert.deepEqual(await probe(window), { isRemoteSsh: true, host: 'dev-gpu', origin });
  }
});

it('reads the active host from the async SSH bridge and ignores other connected hosts', async () => {
  const sshRemote = {
    kind: 'ssh',
    getState: async () => ({ currentHost: ' dev-gpu ', connectedHosts: ['other'] }),
  };
  assert.deepEqual(await probe({ sshRemote }), { isRemoteSsh: true, host: 'dev-gpu', origin });
});

it('does not infer SSH from a local bridge, an untyped state, or an unavailable current host', async () => {
  let calls = 0;
  const getState = async () => {
    calls++;
    return { currentHost: 'unrelated' };
  };
  for (const window of [
    { sshRemote: { kind: 'local', getState, host: 'stale' }, __antigravitySshRemote: { host: 'stale' } },
    { sshRemote: { kind: 'wsl', authority: 'distro', getState } },
    { sshRemote: { getState } },
    { sshRemote: { kind: 'ssh' } },
    { sshRemote: { kind: 'ssh', getState: async () => ({ currentHost: ' ', connectedHosts: ['other'] }) } },
    { sshRemote: { kind: 'ssh', getState: async () => { throw Error('offline'); } } },
  ]) {
    assert.deepEqual(await probe(window), { isRemoteSsh: false, host: null, origin });
  }
  assert.equal(calls, 0);
});
