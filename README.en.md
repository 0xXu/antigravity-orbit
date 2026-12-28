<div align="center">

<img src="docs/assets/icon.png" width="108" height="108" alt="Antigravity Orbit Logo" />

# Antigravity Orbit

**Cross-platform Companion Console & 11-Channel On-Demand IDE Microkernel for Google Antigravity**

WebGL2 Optics Engine · 4 Light/Dark Palettes · Hybrid HUD & Dual-Period Quota Fusion · Unified SQLite Ledger · 4-Phase Atomic Account Switching · Dual-Mode Thought Translation · Omni Streaming Inspector · Safe Inline Git Diff · Reversible Cache Maintenance

[简体中文](./README.md) · **English**

[**Download Releases**](https://github.com/0xXu/antigravity-orbit/releases) · [**Architecture & Security**](./docs/architecture.md) · [**Issues**](https://github.com/0xXu/antigravity-orbit/issues) · [**License (GPL-3.0)**](./LICENSE)

<p>
  <a href="https://github.com/0xXu/antigravity-orbit/releases"><img src="https://img.shields.io/github/v/release/0xXu/antigravity-orbit?style=flat-square&color=3186ff&label=Release" alt="Latest Release" /></a>
  <img src="https://img.shields.io/badge/Platform-macOS%20%7C%20Windows-1e293b?style=flat-square" alt="Platform" />
  <img src="https://img.shields.io/badge/Node-%3E%3D26.0.0-339933?style=flat-square" alt="Node >= 26" />
  <a href="https://github.com/0xXu/antigravity-orbit/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/0xXu/antigravity-orbit/ci.yml?branch=main&style=flat-square&label=CI" alt="CI Status" /></a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-GPL--3.0-2563eb?style=flat-square" alt="License: GPL-3.0" /></a>
</p>

<img src="docs/assets/screenshots/hero.webp" width="100%" alt="Antigravity Orbit WebGL2 Optics Engine (Light/Dark Seamless Transition), Hybrid HUD, and Desktop Console Demo" />

<sub>Recorded frame-by-frame at 20fps from an offline director stage running this repository's real WebGL2 Optics Engine, sidebar luminous indicators, Hybrid HUD, and Tauri 2 Desktop Console. All sample workspaces, accounts, and usage figures are fictional.</sub>

</div>

> **Non-Affiliation Disclaimer**
>
> **Antigravity Orbit is an independent open-source project and is not affiliated with or endorsed by Google LLC.**
> References to "Antigravity" and "Google" are solely for compatibility descriptions.

---

## Highlights

- **Tauri 2 Native Desktop Console + Node.js Core Architecture**: Injects lightweight on-demand channels into the IDE while providing a standalone cross-platform desktop console for overview, multi-account management, usage analytics, maintenance, and visual tuning.
- **WebGL2 Optics Engine & 4 Light/Dark Palettes**: Features pointer-reactive horizon character ripple matrices, click shockwaves, optical glass rim highlights, streaming ink fade, and automatic **0fps blur sleep**. Ships with 4 curated light/dark palettes and 3 visual budget presets (`full-optics` / `focus` / `silent-eco`) where disabled channels load **strictly 0 bytes**.
- **Unified SQLite Usage Ledger & Dual-Period Quota Fusion**: Built on Node.js native `node:sqlite` (WAL mode) with unified Local + Remote SSH tracking, automatic BTW fork-prefix deduplication, `>200K` tiered context pricing, 5h / weekly quota fusion, and standby account recommendation scoring.
- **11-Channel On-Demand Microkernel**: Hybrid HUD, non-invasive UI localization (with automatic host yield), workbench enhancements (long code folding / outline rail / right-click `/btw` / streaming ink fade / effort slider), dual-mode thought translation, Omni HTTP 206 streaming inspector, safe inline Git Diff, Chat focus mode, local static/animated wallpaper renderer, and quick IDE settings.
- **Account switching and reversible maintenance**. Orbit checks that Antigravity has stopped. Standalone desktop sessions use Windows x64 Credential Manager or macOS Keychain with read-back verification. When a legacy database exists, Orbit also updates it in a SQLite transaction. Cache restores preserve newly generated files.
- **Lightweight & Cleanly Reversible**: Every channel runs inside an Isolated World with millisecond hot-sync configuration and one-click `cdp.ejectAll` full teardown.

---

## Visual Preview

### 1. WebGL2 Optics Engine: Horizon Ripple Matrix · Optical Glass Rim · Streaming Ink

Powered by a pure WebGL2 real-time optics renderer with automatic 0fps window-blur sleep. The New Session canvas renders pointer-reactive horizon character ripples, click shockwaves, and aurora refraction; the composer casts a live specular optical rim glow, and conversations render animated thinking shimmers alongside smooth streaming ink fade.

<p align="center">
  <img src="docs/assets/screenshots/optics-engine.webp" width="100%" alt="WebGL2 Optics Engine: Horizon Character Ripple Matrix, Optical Glass Rim, and Streaming Ink Fade" />
</p>

### 2. Four Curated Light & Dark Palettes

<p align="center">
  <img src="docs/assets/screenshots/palettes.webp" width="100%" alt="Four Light and Dark Palettes Preview" />
</p>

| Theme Name | Config Key (`theme`) | Description |
| :--- | :--- | :--- |
| **Obsidian** | `obsidian` | Default high-contrast dark theme for crisp code readability |
| **Warm** | `warm` | Low-blue-light warm charcoal palette for late-night sessions |
| **Crystal** | `crystal` | Cool, luminous daylight workspace theme |
| **Alabaster** | `alabaster` | Soft, low-fatigue warm paper light theme |

### 3. Inline Hybrid HUD · Workbench Enhancements · Multi-Account Switching

The composer toolbar shows throughput, cache hit rate, and context usage. Switch between Hybrid, Capsules, and Vial in the Appearance & Visual Lab. The liquid level tracks the fraction of context used and updates without animation in Silent Eco or when reduced motion is enabled. Click the HUD to see 5-hour and weekly quotas or open the console. On Windows, this restores the existing window from the tray.

At viewport widths of 720 pixels or less, the HUD collapses to a context ring. Widening the window restores your selected style. Click the ring to open the quota panel, scroll within it if space is tight, and press Esc to close it.

In long conversations the prompt outline follows the turns available in the host's navigation rail. Select a numbered placeholder to jump to that turn and load its title. Titles are cached in memory per conversation. When the host provides no navigation dots, the outline still lists loaded prompts.

<p align="center">
  <img src="docs/assets/screenshots/hud-and-workbench.webp" width="100%" alt="Inline Hybrid HUD, Safe Inline Diff, and Multi-Account WAL Center Preview" />
</p>

### 4. Tauri 2 Standalone Desktop Console

Usage & Billing combines local and SSH records and shows a 26-week activity heatmap. Model families are ranked by total tokens by default. Choose estimated cost, cache savings, or request count to change the descending order. The highest value in the filtered results sets the full bar length.

The ledger groups display names and reasoning levels using the model catalog. Context estimates without tokens or timing data do not count as requests. If actual usage arrives later for the same turn, Orbit fills in the empty record left by older versions.

API cost estimates for Gemini 4 Carbon and Helium use [Google Cloud global on-demand rates](https://cloud.google.com/model-garden/pricing). Cache writes use the input price when there is no separate write rate. Summaries recalculate previously unpriced records and Carbon estimates matching the old rates without modifying the original ledger.

<p align="center">
  <img src="docs/assets/screenshots/console.webp" width="100%" alt="Antigravity Orbit Standalone Desktop Console Preview" />
</p>

### Visual Budget Presets

| Preset (`visualBudget`) | HUD Style | Ink Fade / Effort Slider | Horizon Ripple / Wallpaper / Optics | Best For |
| :--- | :--- | :---: | :---: | :--- |
| **Full Optics** (`full-optics`) | `hybrid` | On | On-demand per config & interaction | High-refresh desktop experience |
| **Focus** (`focus`) | `capsules` | On | Off (0 bytes loaded) | Distraction-free coding |
| **Silent Eco** (`silent-eco`) | `capsules` | Off | Off (0 bytes loaded) | Maximum battery life & minimal footprint |

---

<details>
<summary><strong>Technical Details: 11-Channel Size Budgets & Defense-in-Depth Security (Click to expand)</strong></summary>

### 11-Channel Budgets & Load Conditions

| Channel ID | Responsibility | Load Condition | Budget Cap |
| :--- | :--- | :--- | :---: |
| `ch01-core` | Microkernel base, theme system, WebGL2 optics, streaming ink fade | Always on | 850 KB |
| `ch02-hud` | Telemetry HUD with a context ring or liquid gauge | `hud.enabled` | 80 KB |
| `ch03-i18n` | Non-invasive UI localization (with host auto-yield) | `i18n.enabled && language !== 'en'` | 550 KB |
| `ch04-workbench` | Code folding, outline rail, `/btw` context menu, effort slider | `workbench.enabled` | 80 KB |
| `ch05-translator` | Dual-mode thought process translation overlay | `translator.mode !== 'off'` | 60 KB |
| `ch06-omni` | Multi-format HTTP 206 streaming inspector | `omni.enabled` | 60 KB |
| `ch07-inline-diff` | Safe inline Git Diff preview | `omni.enabled && omni.inlineDiff` | 60 KB |
| `ch08-chat-mode` | Focused Chat conversation layout | `chatMode.enabled` | 60 KB |
| `ch09-optics-picker` | Optional local optical picker extension | Non-`silent-eco` + on-demand | On-demand |
| `ch11-optics-wallpaper` | Local static / animated wallpaper renderer | Non-`silent-eco` + wallpaper path set | 60 KB |
| `ch12-settings` | In-IDE quick settings panel | Settings panel opened | 80 KB |

### Defense-in-Depth Security Boundaries

- **Isolated World & Top-Frame Guard**: All runtime channels execute inside `ANTIGRAVITY_ORBIT_ISOLATED_V1` (`grantUniveralAccess: false`). `Runtime.bindingCalled` strictly validates `executionContextId`, rejecting calls from any child `<iframe>`.
- **Full-Stack Loopback Isolation**: CDP discovery enforces loopback `ws://` URLs and rejects embedded credentials; local IPC uses `0600` private sockets with `crypto.timingSafeEqual` token verification; Wallpaper and Omni streaming gateways bind strictly to `127.0.0.1` with `Host` header & path allowlist checks, plus per-directory `HMAC-SHA256` TTL tokens and `connect-src 'none'` sandbox CSP for Omni.
- **Fail-Closed SSRF & Git Hook Protection**: Thought translation blocks cloud metadata hosts, high-risk internal ports, and redirects (max concurrency `3`); inline Diff blocks path traversal, `.env*`, outside symlinks, non-directory `.git`, and `.git/config` files containing `[filter]` or `fsmonitor`.
- **Credential Scrubbing & Safe Maintenance**: Log redaction automatically strips `sk-*`, `ya29.*`, `Bearer`, and `authToken`; account deletion scrubs emails and credentials from WAL logs; cache maintenance rejects credential directories and symlinks.

For full architectural details, see [docs/architecture.md](./docs/architecture.md).

</details>

---

## Quick Start

### Option 1: Download Installer (Recommended)

Download the prebuilt package for your platform from [**GitHub Releases**](https://github.com/0xXu/antigravity-orbit/releases):

- **macOS**: Apple Silicon (`aarch64`) / Intel (`x86_64`) `.dmg` installer
- **Windows (`x64`)**: `.msi` or `-setup.exe` installer
- **Standalone Core + Runtime Archive**: `antigravity-orbit-core-<tag>.tar.gz` (with `core-SHA256SUMS.txt`)

> **First-Launch OS Notice (Unsigned Open-Source Builds)**
> - **macOS Gatekeeper**: If macOS reports an unverified developer, go to **System Settings → Privacy & Security** and click **Open Anyway**, or run `xattr -cr "/Applications/Antigravity Orbit.app"` in Terminal.
> - **Windows SmartScreen**: If prompted by Windows Defender SmartScreen, click **More info → Run anyway**.

### Option 2: Build from Source (Developers)

Requirements: **Node.js >= 26.0.0** (uses built-in `node:sqlite` and `node:test`), **npm >= 11**, and **Rust / Cargo** if building the native Tauri 2 desktop shell.

```bash
git clone https://github.com/0xXu/antigravity-orbit.git
cd antigravity-orbit

npm install
npm run verify      # Full typecheck + automated tests + desktop web build
npm run start:core  # Launch the Node.js Core daemon
```

### Troubleshooting: `Antigravity v2.33.0+` Local CDP Connection

Starting with `Antigravity v2.33.0+`, the host enables its local debug port (`127.0.0.1` only) on demand. If the console shows "Antigravity CDP not detected", click the launch button in the console or start Antigravity once with:

```bash
# macOS
open -a "/Applications/Antigravity.app" --args --remote-debugging-port=0
```

---

<details>
<summary><strong>Development Commands & Release Workflow (Click to expand)</strong></summary>

### Common Commands

| Command | Description |
| :--- | :--- |
| `npm run build` | Build `shared`, bundle all 11 `runtime` channels, and compile `core` |
| `npm run build:all` | Run `build` plus the `desktop` web frontend bundle |
| `npm run typecheck` | Full TypeScript check across `shared` / `core` / `runtime` / `desktop` |
| `npm test` | Build resources and execute the full `node:test` suite |
| `npm run test:only` | Run tests directly without rebuilding (fast iteration) |
| `npm run verify` | CI verification gate (`typecheck` + `test` + `build:desktop:web`) |
| `npm run clean` | Remove all `dist/`, `*.tsbuildinfo`, and `coverage/` outputs |

### Release Workflow (GitHub Releases)

Pushing a semver tag such as `v0.1.0` automatically triggers [`.github/workflows/release.yml`](./.github/workflows/release.yml):

```bash
git tag v0.1.0
git push origin v0.1.0
```

The workflow runs `npm run verify`, builds the Node.js Core archive plus native macOS (Apple Silicon & Intel) and Windows Tauri installers, and publishes them automatically to **GitHub Releases**.

</details>

---

## Acknowledgments & License

### Acknowledgments & Upstream Attribution

- Parts of the frontend optics rendering engine (`packages/runtime/src/optics-engine/`), as well as the README visual layout and animated WebP showcase presentation, were adapted from and inspired by [RMvdesi/obsidian-prism](https://github.com/RMvdesi/obsidian-prism) (licensed under GNU General Public License v3.0). Many thanks to the original author.

### License

In full compliance with upstream licensing, this project is licensed under the [**GNU General Public License v3.0 (GPL-3.0-only)**](./LICENSE). See [LICENSE](./LICENSE) and [NOTICE](./NOTICE) for full details.

