import type { CdpClientLike } from '../cdp/client.js';

export interface SshRemoteContext {
  readonly isRemoteSsh: boolean;
  readonly host: string | null;
  readonly origin: string | null;
}

/**
 * Probes an Antigravity page target via CDP to detect 2.33+ SSH Remote windows
 * without invoking any external `ssh` binary.
 */
export async function probeSshRemoteContext(
  client: CdpClientLike,
  contextId?: number,
): Promise<SshRemoteContext> {
  const res = await client.send<{
    result?: { value?: { isRemoteSsh?: boolean; host?: string | null; origin?: string | null } };
  }>('Runtime.evaluate', {
    ...(typeof contextId === 'number' ? { contextId } : {}),
    awaitPromise: true,
    returnByValue: true,
    expression: `(async () => {
      try {
        const origin = location.origin || null;
        for (const remote of [window.sshRemote, window.__antigravitySshRemote]) {
          if (!remote || typeof remote !== 'object') continue;
          // The 2.x local bridge can list other SSH sessions. Only an SSH
          // window's currentHost identifies the target being inspected.
          if (remote.kind !== undefined && remote.kind !== 'ssh') break;
          let currentHost;
          if (remote.kind === 'ssh' && typeof remote.getState === 'function') {
            try {
              currentHost = (await remote.getState())?.currentHost;
            } catch {
              // Older bridges may still expose host or authority directly.
            }
          }
          for (const value of [currentHost, remote.host, remote.authority]) {
            if (typeof value === 'string' && value.trim()) {
              return { isRemoteSsh: true, host: value.trim(), origin };
            }
          }
        }
        return { isRemoteSsh: false, host: null, origin };
      } catch {
        return { isRemoteSsh: false, host: null, origin: null };
      }
    })()`,
  });

  const val = res.result?.value;
  const host = val?.isRemoteSsh && typeof val.host === 'string' ? val.host.trim() : '';
  return {
    isRemoteSsh: Boolean(host),
    host: host || null,
    origin: val?.origin ?? null,
  };
}

/**
 * Executes a same-origin read-only RPC call inside the remote window's Isolated World.
 */
export async function invokeRemoteWindowRpc<T = unknown>(
  client: CdpClientLike,
  contextId: number,
  endpointPath: string,
  body: Record<string, unknown> = {},
): Promise<T> {
  if (!endpointPath.startsWith('/')) {
    throw new Error(`Refusing non-relative SSH RPC path: ${endpointPath}`);
  }
  const res = await client.send<{
    result?: { value?: { ok: boolean; status: number; data?: T; error?: string } };
  }>('Runtime.evaluate', {
    contextId,
    awaitPromise: true,
    returnByValue: true,
    expression: `(async () => {
      try {
        const r = await fetch(${JSON.stringify(endpointPath)}, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: ${JSON.stringify(JSON.stringify(body))},
          credentials: 'same-origin',
        });
        const data = r.ok ? await r.json().catch(() => null) : null;
        return { ok: r.ok, status: r.status, data };
      } catch (err) {
        return { ok: false, status: 0, error: String(err) };
      }
    })()`,
  });

  const val = res.result?.value;
  if (!val?.ok) {
    throw new Error(`SSH RPC ${endpointPath} failed (HTTP ${val?.status ?? 0}): ${val?.error ?? 'unknown'}`);
  }
  return val.data as T;
}
