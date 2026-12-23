import assert from 'node:assert/strict';
import { it } from 'node:test';
import { runInNewContext } from 'node:vm';
import { probeSshRemoteContext } from '../packages/core/dist/main.js';

const origin = 'https://127.0.0.1:9390';

function probe(window) {
  return probeSshRemoteContext({
    async send(method, { expression }) {
      assert.equal(method, 'Runtime.evaluate');
      return { result: { value: runInNewContext(expression, { window, location: { origin } }) } };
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
