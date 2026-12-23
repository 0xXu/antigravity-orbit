import fs from 'node:fs';
import path from 'node:path';
import {
  resolveActiveChannels,
  type ChannelId,
  type ChannelManifest,
  type ConsolePage,
  type DeepPartial,
  type HudMetricsSnapshot,
  type AntigravityOrbitConfig,
  type TargetSummary,
} from '@antigravity-orbit/shared';
import type { CdpClientLike } from './client.js';

export const ISOLATED_WORLD_NAME = 'ANTIGRAVITY_ORBIT_ISOLATED_V1';

// CDP runs new-document scripts before even document.documentElement exists.
// The kernel and channels need a body for their observers and mount points.
// Mount at 'interactive', when reconciliation can run, even if deferred scripts
// are still delaying DOMContentLoaded.
function onDocumentReady(source: string, origin: string): string {
  return `if (window === window.top && location.origin === ${JSON.stringify(origin)} && !location.pathname.startsWith('/devtools/')) {
    const mount = () => {\n${source}\n};
    if (document.readyState === 'loading') document.addEventListener('readystatechange', mount, { once: true });
    else mount();
  }`;
}

function matchesWorkbenchOrigin(url: string, origin: string): boolean {
  const page = URL.parse(url);
  return page?.origin === origin && !page.pathname.startsWith('/devtools/');
}

export interface ChannelBundleLoader {
  loadManifest(): ChannelManifest | null;
  readChannelCode(id: ChannelId): { code: string; codeHash: string; world?: 'isolated' | 'main' } | null;
  readAuxiliaryCode?(name: string): { code: string; codeHash: string } | null;
}

export class DiskChannelLoader implements ChannelBundleLoader {
  private readonly channelsDir: string;

  constructor(channelsDir: string) {
    this.channelsDir = channelsDir;
  }

  loadManifest(): ChannelManifest | null {
    const manifestPath = path.join(this.channelsDir, 'manifest.json');
    if (!fs.existsSync(manifestPath)) return null;
    return JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as ChannelManifest;
  }

  readChannelCode(id: ChannelId): { code: string; codeHash: string; world?: 'isolated' | 'main' } | null {
    const manifest = this.loadManifest();
    const entry = manifest?.channels[id];
    if (!entry) return null;
    const filePath = path.join(this.channelsDir, entry.file);
    if (!fs.existsSync(filePath)) return null;
    return {
      code: fs.readFileSync(filePath, 'utf8'),
      codeHash: entry.codeHash,
      world: entry.world,
    };
  }

  readAuxiliaryCode(name: string): { code: string; codeHash: string } | null {
    const manifest = this.loadManifest();
    const entry = manifest?.auxiliary?.[name];
    if (!entry) return null;
    const filePath = path.join(this.channelsDir, entry.file);
    if (!fs.existsSync(filePath)) return null;
    return {
      code: fs.readFileSync(filePath, 'utf8'),
      codeHash: entry.codeHash,
    };
  }
}

export interface AttachedTarget {
  readonly id: string;
  readonly title: string;
  readonly url: string;
  readonly isRemoteSsh: boolean;
  readonly sshHost?: string;
  readonly client: CdpClientLike;
  contextId: number | null;
  latestHud?: HudMetricsSnapshot;
  uiState: { settingsOpen: boolean; modelMenuOpen: boolean };
  loadedChannels: Map<ChannelId, string>; // ChannelId -> codeHash
  channelWorlds: Map<ChannelId, 'isolated' | 'main'>;
  documentScriptIds: Map<ChannelId, string>; // ChannelId -> Page.addScriptToEvaluateOnNewDocument identifier
  mainAuxLoaded: Map<string, { codeHash: string; scriptId?: string }>;
}

export interface OrchestratorCallbacks {
  onConfigPatchFromPage: (patch: DeepPartial<AntigravityOrbitConfig>) => void;
  onOpenConsoleFromPage: (page: ConsolePage) => void;
  onRuntimeRpcFromPage?: (
    method: string,
    params: Record<string, unknown>,
    target: AttachedTarget,
  ) => Promise<unknown> | unknown;
}

export class CdpOrchestrator {
  private readonly loader: ChannelBundleLoader;
  private readonly callbacks: OrchestratorCallbacks;
  private readonly targets = new Map<string, AttachedTarget>();
  private readonly pendingSync = new WeakMap<AttachedTarget, Promise<void>>();
  private latestConfig: AntigravityOrbitConfig | null = null;
  private latestWallpaper: { url: string; mime: string } | null = null;

  constructor(loader: ChannelBundleLoader, callbacks: OrchestratorCallbacks) {
    this.loader = loader;
    this.callbacks = callbacks;
  }

  async attachTarget(
    meta: { id: string; title: string; url: string; isRemoteSsh?: boolean; sshHost?: string },
    client: CdpClientLike,
    config: AntigravityOrbitConfig,
  ): Promise<AttachedTarget> {
    this.latestConfig = config;
    await client.send('Page.enable');
    await client.send('Runtime.enable');

    await client.send('Runtime.addBinding', {
      name: '__antigravityOrbitSetting',
      executionContextName: ISOLATED_WORLD_NAME,
    });
    await client.send('Runtime.addBinding', {
      name: '__antigravityOrbitOpenConsole',
      executionContextName: ISOLATED_WORLD_NAME,
    });
    await client.send('Runtime.addBinding', {
      name: '__antigravityOrbitUiState',
      executionContextName: ISOLATED_WORLD_NAME,
    });
    await client.send('Runtime.addBinding', {
      name: '__antigravityOrbitRpc',
      executionContextName: ISOLATED_WORLD_NAME,
    });

    const tree = await client.send<{ frameTree: { frame: { id: string; url?: string } } }>('Page.getFrameTree');
    const origin = new URL(meta.url).origin;
    const { frame } = tree.frameTree;
    if (frame.url !== undefined && !matchesWorkbenchOrigin(frame.url, origin)) {
      throw new Error('CDP page changed before attachment');
    }
    let mainFrameId = frame.id;
    const world = await client.send<{ executionContextId: number }>('Page.createIsolatedWorld', {
      frameId: mainFrameId,
      worldName: ISOLATED_WORLD_NAME,
      grantUniveralAccess: false,
    });

    const target: AttachedTarget = {
      id: meta.id,
      title: meta.title,
      url: meta.url,
      isRemoteSsh: Boolean(meta.isRemoteSsh),
      sshHost: meta.sshHost,
      client,
      contextId: world.executionContextId,
      uiState: { settingsOpen: false, modelMenuOpen: false },
      loadedChannels: new Map(),
      channelWorlds: new Map(),
      documentScriptIds: new Map(),
      mainAuxLoaded: new Map(),
    };

    client.on('event', (method, params) => {
      if (this.targets.get(meta.id) !== target) return;
      if (method === 'Page.frameNavigated') {
        const frame = params.frame as { id?: string; parentId?: string; url?: string } | undefined;
        if (frame?.id && !frame.parentId) {
          // Never restore a session or its HUD into a different site.
          if (frame.url !== undefined && !matchesWorkbenchOrigin(frame.url, origin)) {
            this.detach(target);
            return;
          }
          mainFrameId = frame.id;
          target.contextId = null;
        }
        return;
      }
      if (
        method === 'Runtime.executionContextsCleared' ||
        (method === 'Runtime.executionContextDestroyed' && params.executionContextId === target.contextId)
      ) {
        target.contextId = null;
        return;
      }
      if (method === 'Runtime.executionContextCreated') {
        const context = params.context as {
          id: number;
          name: string;
          auxData?: { frameId?: string; isDefault?: boolean };
        } | undefined;
        if (
          context?.name !== ISOLATED_WORLD_NAME ||
          context.auxData?.frameId !== mainFrameId ||
          context.auxData.isDefault ||
          !Number.isSafeInteger(context.id) ||
          context.id === target.contextId
        ) return;
        target.contextId = context.id;
        target.uiState = { settingsOpen: false, modelMenuOpen: false };
        void this.reconcileTarget(target, this.latestConfig ?? config, true);
        return;
      }
      if (method === 'Page.domContentEventFired' && target.contextId === null) {
        // No new-document script recreated the world. Let discovery attach afresh.
        this.detach(target);
        return;
      }
      if (method !== 'Runtime.bindingCalled') return;
      // Strict top-level isolated-world context guard (rejects child iframes)
      if (target.contextId === null || params.executionContextId !== target.contextId) return;
      this.handleBindingCall(target, String(params.name), String(params.payload ?? ''), this.latestConfig ?? config);
    });

    client.on('close', () => {
      target.contextId = null;
      if (this.targets.get(meta.id) === target) this.targets.delete(meta.id);
    });

    this.targets.set(meta.id, target);
    await this.reconcileTarget(target, config, true);
    if (this.targets.get(meta.id) !== target) throw new Error('CDP page closed during attachment');
    return target;
  }

  private detach(target: AttachedTarget): void {
    if (this.targets.get(target.id) !== target) return;
    this.targets.delete(target.id);
    target.contextId = null;
    target.client.close();
  }

  private async runInContext(target: AttachedTarget, work: (contextId: number) => Promise<void>): Promise<void> {
    const { contextId } = target;
    if (contextId === null || this.targets.get(target.id) !== target) return;
    try {
      await work(contextId);
    } catch {
      // A navigation may already have replaced the failed context. Otherwise the
      // next scan must reconnect this page, leaving all other windows running.
      if (target.contextId === contextId) this.detach(target);
    }
  }

  async reconcileAll(config: AntigravityOrbitConfig): Promise<void> {
    this.latestConfig = config;
    await Promise.all(
      Array.from(this.targets.values()).map((target) => this.reconcileTarget(target, config)),
    );
  }

  reconcileTarget(target: AttachedTarget, config: AntigravityOrbitConfig, newDocument = false): Promise<void> {
    this.latestConfig = config;
    // Serialize document, settings and config events so only one copy of each
    // channel script can be registered, including during back-to-back reloads.
    const { contextId } = target;
    const sync = (this.pendingSync.get(target) ?? Promise.resolve()).then(() =>
      this.runInContext(target, async (currentId) => {
        if (currentId !== contextId) return;
        if (newDocument) {
          await target.client.send('Runtime.evaluate', {
            contextId,
            expression: `document.readyState === 'loading'
              ? new Promise(resolve => document.addEventListener('readystatechange', () => resolve(), { once: true }))
              : undefined`,
            awaitPromise: true,
          });
          if (target.contextId !== contextId || this.targets.get(target.id) !== target) return;
          // Only successfully registered scripts survive a new document.
          for (const id of target.loadedChannels.keys()) {
            if (!target.documentScriptIds.has(id)) target.loadedChannels.delete(id);
          }
          for (const [name, aux] of target.mainAuxLoaded) {
            if (!aux.scriptId) target.mainAuxLoaded.delete(name);
          }
        }
        await this.syncChannels(target, config, contextId);
        if (target.contextId !== contextId || this.targets.get(target.id) !== target) return;
        if (target.latestHud) await this.pushHudSnapshot(target.latestHud, target);
        if (newDocument && this.latestWallpaper) await this.sendWallpaper(target, this.latestWallpaper);
      }),
    );
    this.pendingSync.set(target, sync);
    return sync;
  }

  private async syncChannels(target: AttachedTarget, config: AntigravityOrbitConfig, contextId: number): Promise<void> {
    const desired = new Set(resolveActiveChannels(config, target.uiState));
    const origin = new URL(target.url).origin;

    // 1. Symmetric teardown for channels that are no longer desired
    for (const loadedId of Array.from(target.loadedChannels.keys())) {
      if (!desired.has(loadedId)) {
        const loadedWorld = target.channelWorlds.get(loadedId) ?? 'isolated';
        const scriptId = target.documentScriptIds.get(loadedId);
        if (scriptId) {
          await target.client
            .send('Page.removeScriptToEvaluateOnNewDocument', { identifier: scriptId })
            .catch(() => {});
          target.documentScriptIds.delete(loadedId);
        }
        if (loadedWorld === 'main') {
          await target.client.send('Runtime.evaluate', {
            expression: `window.__antigravityOrbitMain?.dispose?.(${JSON.stringify(loadedId)});`,
            awaitPromise: false,
          });
        } else {
          await target.client.send('Runtime.evaluate', {
            contextId,
            expression: `window.__antigravityOrbit?.disposeChannel?.(${JSON.stringify(loadedId)});`,
            awaitPromise: false,
          });
        }
        target.loadedChannels.delete(loadedId);
        target.channelWorlds.delete(loadedId);
      }
    }

    // 2. Idempotent inject for missing or updated channels (skip if codeHash matches)
    for (const channelId of desired) {
      const bundle = this.loader.readChannelCode(channelId);
      if (!bundle) continue;
      if (target.loadedChannels.get(channelId) === bundle.codeHash) continue;

      const world = bundle.world ?? 'isolated';
      const oldScriptId = target.documentScriptIds.get(channelId);
      if (oldScriptId) {
        await target.client
          .send('Page.removeScriptToEvaluateOnNewDocument', { identifier: oldScriptId })
          .catch(() => {});
        target.documentScriptIds.delete(channelId);
      }

      const added = await target.client
        .send<{ identifier?: string }>('Page.addScriptToEvaluateOnNewDocument', {
          source: onDocumentReady(bundle.code, origin),
          ...(world === 'isolated' ? { worldName: ISOLATED_WORLD_NAME } : {}),
        })
        .catch(() => ({ identifier: undefined }));
      if (added?.identifier) {
        target.documentScriptIds.set(channelId, added.identifier);
      }

      await target.client.send('Runtime.evaluate', {
        ...(world === 'isolated' ? { contextId } : {}),
        expression: bundle.code,
        awaitPromise: false,
      });
      target.loadedChannels.set(channelId, bundle.codeHash);
      target.channelWorlds.set(channelId, world);
    }

    // 2b. Reconcile Main-World React-Fiber companion (Effort Slider + Effort Memory)
    const effortDesired = config.workbench.enabled && config.workbench.effortSlider;
    const effortAux = effortDesired ? this.loader.readAuxiliaryCode?.('effort-slider') ?? null : null;
    const loadedEffort = target.mainAuxLoaded.get('effort-slider');
    if (!effortDesired || !effortAux) {
      if (loadedEffort) {
        if (loadedEffort.scriptId) {
          await target.client
            .send('Page.removeScriptToEvaluateOnNewDocument', { identifier: loadedEffort.scriptId })
            .catch(() => {});
        }
        await target.client
          .send('Runtime.evaluate', {
            expression:
              'window.__agOrbitEffortSlider?.destroy?.();delete window.__agOrbitEffortSlider;delete window.AntigravityCodexEffortSlider;',
            awaitPromise: false,
          })
          .catch(() => {});
        target.mainAuxLoaded.delete('effort-slider');
      }
    } else if (!loadedEffort || loadedEffort.codeHash !== effortAux.codeHash) {
      if (loadedEffort?.scriptId) {
        await target.client
          .send('Page.removeScriptToEvaluateOnNewDocument', { identifier: loadedEffort.scriptId })
          .catch(() => {});
      }
      const syncExpr = `;window.__agOrbitEffortSlider?.sync?.(${JSON.stringify({
        effortSliderModule: 'auto',
        effortMemory: 'on',
      })});`;
      const source = `${effortAux.code}\n${syncExpr}`;
      const added = await target.client
        .send<{ identifier?: string }>('Page.addScriptToEvaluateOnNewDocument', {
          source: onDocumentReady(source, origin),
        })
        .catch(() => ({ identifier: undefined }));
      await target.client.send('Runtime.evaluate', {
        expression: source,
        awaitPromise: false,
      });
      target.mainAuxLoaded.set('effort-slider', {
        codeHash: effortAux.codeHash,
        scriptId: added?.identifier,
      });
    }

    // 3. Hot-sync latest configuration (<10ms)
    await target.client.send('Runtime.evaluate', {
      contextId,
      expression: `window.__antigravityOrbit?.applyConfig?.(${JSON.stringify(config)});`,
      awaitPromise: false,
    });
  }

  async pushHudSnapshot(snapshot: HudMetricsSnapshot, page?: AttachedTarget): Promise<void> {
    const targets = page ? [page] : Array.from(this.targets.values());
    await Promise.all(targets.map((target) => {
      target.latestHud = snapshot;
      if (!target.loadedChannels.has('ch02-hud')) return;
      return this.runInContext(target, async (contextId) => {
        await target.client.send('Runtime.evaluate', {
          contextId,
          expression: `window.__antigravityOrbit?.updateHud?.(${JSON.stringify(snapshot)});`,
          awaitPromise: false,
        });
      });
    }));
  }

  async pushWallpaperSource(url: string, mime: string): Promise<void> {
    const source = { url, mime };
    this.latestWallpaper = source;
    await Promise.all(Array.from(this.targets.values(), (target) => this.sendWallpaper(target, source)));
  }

  private async sendWallpaper(target: AttachedTarget, { url, mime }: { url: string; mime: string }): Promise<void> {
    if (!target.loadedChannels.has('ch11-optics-wallpaper')) return;
    await this.runInContext(target, async (contextId) => {
      await target.client.send('Runtime.evaluate', {
        contextId,
        expression: `window.__antigravityOrbit?.setWallpaperSource?.(${JSON.stringify(url)}, ${JSON.stringify(mime)});`,
        awaitPromise: false,
      });
    });
  }

  async ejectAll(): Promise<void> {
    const targets = this.getAttachedTargets();
    this.targets.clear();
    await Promise.all(
      targets.map(async (target) => {
        await this.pendingSync.get(target);
        for (const scriptId of target.documentScriptIds.values()) {
          await target.client
            .send('Page.removeScriptToEvaluateOnNewDocument', { identifier: scriptId })
            .catch(() => {});
        }
        for (const aux of target.mainAuxLoaded.values()) {
          if (aux.scriptId) {
            await target.client
              .send('Page.removeScriptToEvaluateOnNewDocument', { identifier: aux.scriptId })
              .catch(() => {});
          }
        }
        target.documentScriptIds.clear();
        target.mainAuxLoaded.clear();
        try {
          await target.client.send('Runtime.evaluate', {
            expression:
              'window.__antigravityOrbitMain?.disposeAll?.();window.__agOrbitEffortSlider?.destroy?.();delete window.__agOrbitEffortSlider;delete window.AntigravityCodexEffortSlider;',
            awaitPromise: false,
          });
        } catch {
          // Ignore already-closed main world
        }
        if (target.contextId !== null) {
          await target.client.send('Runtime.evaluate', {
            contextId: target.contextId,
            expression: 'window.__antigravityOrbit?.disposeAll?.();',
            awaitPromise: false,
          }).catch(() => {});
        }
        target.loadedChannels.clear();
        target.channelWorlds.clear();
        target.client.close();
      }),
    );
  }

  getAttachedTargets(): AttachedTarget[] {
    return Array.from(this.targets.values());
  }

  getTargetSummaries(): TargetSummary[] {
    return Array.from(this.targets.values()).map((t) => ({
      id: t.id,
      title: t.title,
      url: t.url,
      isRemoteSsh: t.isRemoteSsh,
      activeChannels: Array.from(t.loadedChannels.keys()),
    }));
  }

  private handleBindingCall(
    target: AttachedTarget,
    name: string,
    payload: string,
    latestConfig: AntigravityOrbitConfig,
  ): void {
    try {
      const parsed = JSON.parse(payload) as Record<string, unknown>;
      if (name === '__antigravityOrbitSetting') {
        this.callbacks.onConfigPatchFromPage(parsed as DeepPartial<AntigravityOrbitConfig>);
      } else if (name === '__antigravityOrbitOpenConsole') {
        const page = (parsed.page as ConsolePage) || 'overview';
        this.callbacks.onOpenConsoleFromPage(page);
      } else if (name === '__antigravityOrbitUiState') {
        if (typeof parsed.settingsOpen === 'boolean') {
          target.uiState.settingsOpen = parsed.settingsOpen;
        }
        if (typeof parsed.modelMenuOpen === 'boolean') {
          target.uiState.modelMenuOpen = parsed.modelMenuOpen;
        }
        void this.reconcileTarget(target, latestConfig);
      } else if (name === '__antigravityOrbitRpc') {
        const rpcId = typeof parsed.id === 'string' ? parsed.id : '';
        const method = typeof parsed.method === 'string' ? parsed.method : '';
        const params =
          parsed.params && typeof parsed.params === 'object'
            ? (parsed.params as Record<string, unknown>)
            : {};
        if (!rpcId || !method) return;
        void this.dispatchRuntimeRpc(target, rpcId, method, params);
      }
    } catch {
      // Ignore malformed payloads from page
    }
  }

  private async dispatchRuntimeRpc(
    target: AttachedTarget,
    rpcId: string,
    method: string,
    params: Record<string, unknown>,
  ): Promise<void> {
    await this.runInContext(target, async (contextId) => {
      let response: string;
      try {
        if (!this.callbacks.onRuntimeRpcFromPage) throw new Error('RPC handler not configured');
        const data = await this.callbacks.onRuntimeRpcFromPage(method, params, target);
        response = `true, ${JSON.stringify(data ?? null)}, null`;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        response = `false, null, ${JSON.stringify(msg)}`;
      }
      // A request from a previous document cannot be resolved by its successor.
      if (target.contextId !== contextId || this.targets.get(target.id) !== target) return;
      await target.client.send('Runtime.evaluate', {
        contextId,
        expression: `window.__antigravityOrbit?.resolveRpc?.(${JSON.stringify(rpcId)}, ${response});`,
        awaitPromise: false,
      });
    });
  }
}
