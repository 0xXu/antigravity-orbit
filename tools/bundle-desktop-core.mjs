import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const resourcesDir = path.join(rootDir, 'packages', 'desktop', 'src-tauri', 'resources');
const coreOutFile = path.join(resourcesDir, 'core', 'daemon.mjs');
const channelsSrcDir = path.join(rootDir, 'packages', 'runtime', 'dist', 'channels');
const channelsOutDir = path.join(resourcesDir, 'channels');

fs.rmSync(resourcesDir, { recursive: true, force: true });
fs.mkdirSync(path.dirname(coreOutFile), { recursive: true });
fs.mkdirSync(channelsOutDir, { recursive: true });

await esbuild.build({
  entryPoints: [path.join(rootDir, 'packages', 'core', 'dist', 'main.js')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node26',
  packages: 'bundle',
  outfile: coreOutFile,
  minify: false,
  legalComments: 'none',
});

if (!fs.existsSync(path.join(channelsSrcDir, 'manifest.json'))) {
  throw new Error(`Missing runtime channels manifest at ${channelsSrcDir}. Run npm run build first.`);
}

fs.cpSync(channelsSrcDir, channelsOutDir, { recursive: true });

// Native modules cannot be inlined by esbuild. Tauri includes resources/core/*.
if (process.platform === 'win32' && process.arch === 'x64') {
  const require = createRequire(path.join(rootDir, 'packages/core/package.json'));
  const addon = require.resolve('@napi-rs/keyring-win32-x64-msvc');
  fs.copyFileSync(addon, path.join(path.dirname(coreOutFile), path.basename(addon)));
  fs.copyFileSync(
    path.join(__dirname, 'licenses/keyring-node.MIT.txt'),
    path.join(path.dirname(coreOutFile), 'keyring-node.MIT.txt'),
  );
}

const bytes = fs.statSync(coreOutFile).size;
console.log(
  `Bundled desktop core daemon -> ${path.relative(rootDir, coreOutFile)} (${bytes} bytes) + runtime channels`,
);
