<div align="center">

<img src="docs/assets/icon.png" width="108" height="108" alt="Antigravity Orbit Logo" />

# Antigravity Orbit

**为 Google Antigravity 打造的跨平台伴侣控制台与 11 通道 IDE 微内核**

WebGL2 光学渲染引擎 · 四套深浅配色 · 混合 HUD 与双周期配额融合 · SQLite 用量账本 · 4 阶段原子账号切换 · 思考双模转译 · Omni 流式检视台 · 安全行内 Diff · 可逆缓存维护

**简体中文** · [English](./README.en.md)

[**下载安装包 (Releases)**](https://github.com/0xXu/antigravity-orbit/releases) · [**架构与安全文档**](./docs/architecture.md) · [**问题反馈 (Issues)**](https://github.com/0xXu/antigravity-orbit/issues) · [**开源协议 (GPL-3.0)**](./LICENSE)

<p>
  <a href="https://github.com/0xXu/antigravity-orbit/releases"><img src="https://img.shields.io/github/v/release/0xXu/antigravity-orbit?style=flat-square&color=3186ff&label=Release" alt="Latest Release" /></a>
  <img src="https://img.shields.io/badge/Platform-macOS%20%7C%20Windows-1e293b?style=flat-square" alt="Platform" />
  <img src="https://img.shields.io/badge/Node-%3E%3D26.0.0-339933?style=flat-square" alt="Node >= 26" />
  <a href="https://github.com/0xXu/antigravity-orbit/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/0xXu/antigravity-orbit/ci.yml?branch=main&style=flat-square&label=CI" alt="CI Status" /></a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-GPL--3.0-2563eb?style=flat-square" alt="License: GPL-3.0" /></a>
</p>

<img src="docs/assets/screenshots/hero.webp" width="100%" alt="Antigravity Orbit 光学引擎（浅/深色丝滑转场）、混合 HUD 与桌面控制台演示" />

<sub>以上 20fps 舒缓节奏动态预览由离线导演舞台直接驱动本仓库 WebGL2 光学引擎、侧边栏光效、混合 HUD 与 Tauri 2 桌面控制台逐帧录制，示例工作区、账号与用量数据均为虚构。</sub>

</div>

> **非官方社区项目与商标免责声明 (Non-Affiliation Disclaimer)**
>
> **Antigravity Orbit is an independent open-source project and is not affiliated with or endorsed by Google LLC.**
> 本项目为独立开源社区工程，与 Google LLC 无任何隶属、赞助或官方背书关系；文中提及的 “Antigravity” 与 “Google” 仅用于兼容性说明。

---

## 核心亮点

- **Tauri 2 独立桌面控制台 + Node.js Core 双架构**：不仅在 IDE 内注入轻量增强模块，还提供独立的跨平台桌面管理台，集中管理概览、账号、用量、维护与外观。
- **WebGL2 光学引擎与四套深浅配色**：内置指针响应地平线字符波纹矩阵、点击激波、光学玻璃流光边框与流式吐字墨迹渐显，窗口失焦自动 **0fps 休眠**；提供四套深浅主题与「完整光效 / 专注编码 / 静默省电」三档预算，关闭的通道严格 **0 字节不加载**。
- **统一 SQLite 用量账本与双周期配额融合**：基于 Node.js 内置 `node:sqlite`（WAL 模式），支持本地 + SSH 远程双环境统计、BTW 分叉前缀自动去重、`>200K` 阶梯计价、5h / 周度双周期配额融合与备用账号推荐排序。
- **11 通道按需微内核**：Hybrid HUD、界面本地化（支持自动礼让）、工作台增强（长代码块折叠 / 大纲导轨 / 右键 `/btw` / 水墨流式淡入 / 推理等级滑块）、双模思考转译、Omni HTTP 206 流式检视台、安全行内 Git Diff、Chat 对话模式、动静态本地壁纸与 IDE 内快捷设置。
- **账号切换与可逆维护**。切换前会确认 Antigravity 已退出。独立桌面端支持 Windows x64 凭据管理器和 macOS 钥匙串，写入后会校验会话。旧版状态库存在时，仍通过 SQLite 事务更新。缓存清理支持撤销，恢复时会保留新生成的文件。
- **轻快与无痕还原**：所有通道运行在独立 Isolated World，配置热同步毫秒级生效，支持一键 `cdp.ejectAll` 完整卸载还原宿主界面。

---

## 界面预览

### 1. WebGL2 光学渲染引擎：地平线字符波纹 · 光学玻璃流光边框 · 流式墨迹

内置纯 WebGL2 实时光学引擎，窗口失焦自动 0fps 休眠；首页渲染随指针响应的地平线字符波纹矩阵、点击激波与极光折射，输入框边缘自带实时流光边框高光，对话流支持思考微光流与流式吐字墨迹渐显。

<p align="center">
  <img src="docs/assets/screenshots/optics-engine.webp" width="100%" alt="WebGL2 光学渲染引擎：地平线字符波纹、光学玻璃边框高光与流式墨迹渐显" />
</p>

### 2. 四套深浅配色

<p align="center">
  <img src="docs/assets/screenshots/palettes.webp" width="100%" alt="四套深浅配色方案预览" />
</p>

| 主题名称 | 配置键值 (`theme`) | 定位说明 |
| :--- | :--- | :--- |
| **深空黑曜** | `obsidian` | 默认深色高对比度代码阅读主题 |
| **暖炭玄岩** | `warm` | 暖色调低蓝光夜间深色主题 |
| **白昼冷晶** | `crystal` | 冷调高明度浅色工作区主题 |
| **暖白画册** | `alabaster` | 柔和纸感低疲劳浅色主题 |

### 3. 极速左侧内嵌 HUD · 工作台增强 · 多账号切号

输入框底栏显示实时速率、缓存命中率与上下文占用。可在「外观与视觉实验室 → HUD 形态」实时切换融合条、胶囊或液柱。液面高度表示已用上下文比例，静默省电或系统开启减少动态效果时仍会静态更新。点击 HUD 可查看 5 小时和周度配额，或打开控制台。Windows 版会唤起已隐藏到托盘的窗口。

窗口宽度不超过 720 像素时，HUD 自动收为一个上下文圆环，拉宽后恢复原来的样式。点击圆环即可打开配额面板，空间不足时可在面板内滚动，按 Esc 关闭。

长对话的提问导航会按宿主提供的轮次列出历史提问。尚未加载的提问先显示轮次，点击后由宿主定位，消息加载后补上标题。已读到的标题仅在内存中按会话缓存。宿主没有提供导航圆点时，仍可跳到已加载的提问。

<p align="center">
  <img src="docs/assets/screenshots/hud-and-workbench.webp" width="100%" alt="极速左侧内嵌 HUD、行内 Diff 与多账号管理预览" />
</p>

### 4. Tauri 2 独立桌面控制台

「用量与账单」汇总本机和 SSH 记录，展示 26 周活跃热力图。模型族默认按 Token 总量降序排列，也可按等效费用、缓存节省或调用次数排序。进度条以当前筛选范围内该指标的最高值为 100%。

用量账本按模型目录归并显示名和不同思考档位。仅有上下文估算、没有 Token 消耗和计时数据的记录不计入调用次数。后续收到同一轮的实际用量时，会自动补齐旧版留下的空记录。

等效费用为 API 估算值。Gemini 4 Carbon 和 Helium 采用 [Google Cloud 全球按需价格](https://cloud.google.com/model-garden/pricing)，未单列缓存写入价时按输入价估算。汇总时自动补算旧版的零金额记录和符合旧费率的 Carbon 记录，无需清空账本。

<p align="center">
  <img src="docs/assets/screenshots/console.webp" width="100%" alt="Antigravity Orbit 独立桌面控制台预览" />
</p>

### 三档视觉预算预设

| 预设档位 (`visualBudget`) | HUD 风格 | 水墨淡入 / 滑块 | 地平线波纹 / 壁纸 / 光效 | 适用场景 |
| :--- | :--- | :---: | :---: | :--- |
| **完整光效** (`full-optics`) | `hybrid` | 开启 | 按配置与交互按需加载 | 日常桌面高刷体验 |
| **专注编码** (`focus`) | `capsules` | 开启 | 关闭（0 字节不加载） | 降低视觉干扰，专注编码 |
| **静默省电** (`silent-eco`) | `capsules` | 关闭 | 关闭（0 字节不加载） | 笔记本续航与极限轻量模式 |

---

<details>
<summary><strong>技术细节：11 通道体积预算与纵深安全边界（点击展开）</strong></summary>

### 11 通道体积预算与加载条件

| 通道 ID | 职责 | 触发条件 | 体积上限 |
| :--- | :--- | :--- | :---: |
| `ch01-core` | 微内核底座、主题系统、WebGL2 光学、水墨流式淡入 | 常驻 | 850 KB |
| `ch02-hud` | 遥测 HUD 与上下文环形或液柱指示器 | `hud.enabled` | 80 KB |
| `ch03-i18n` | 界面本地化（支持自动礼让） | `i18n.enabled && language !== 'en'` | 550 KB |
| `ch04-workbench` | 代码折叠、大纲导轨、`/btw` 菜单、滑块 | `workbench.enabled` | 80 KB |
| `ch05-translator` | 思考过程双模转译浮层 | `translator.mode !== 'off'` | 60 KB |
| `ch06-omni` | 多格式流式检视台 | `omni.enabled` | 60 KB |
| `ch07-inline-diff` | 行内 Git Diff 预览 | `omni.enabled && omni.inlineDiff` | 60 KB |
| `ch08-chat-mode` | Chat 专注对话布局 | `chatMode.enabled` | 60 KB |
| `ch09-optics-picker` | 本地可选光学选择器扩展 | 非 `silent-eco` + 按需加载 | 按需 |
| `ch11-optics-wallpaper` | 本地静/动态壁纸渲染 | 非 `silent-eco` + 已配置壁纸路径 | 60 KB |
| `ch12-settings` | IDE 内快捷设置面板 | 设置面板打开按需加载 | 80 KB |

### 纵深安全边界

- **Isolated World 与顶层 Frame 守卫**：所有前端通道运行于 `ANTIGRAVITY_ORBIT_ISOLATED_V1`（`grantUniveralAccess: false`），`Runtime.bindingCalled` 严格校验 `executionContextId`，拒绝任何子 `<iframe>` 越权调用。
- **全链路回环隔离**：CDP 发现强制校验 `ws://` 回环地址并拒绝含凭据 URL；本地 IPC 使用 `0600` 权限套接字与 `crypto.timingSafeEqual` Token 校验；壁纸与 Omni 流式网关仅监听 `127.0.0.1`，校验 `Host` 头与路径白名单，Omni 额外施加单目录 `HMAC-SHA256` TTL 令牌与 `connect-src 'none'` 沙箱 CSP。
- **SSRF 与 Git Hook Fail-Closed**：思考转译服务阻断云元数据主机、高危内网端口与重定向，并限制最大并发为 `3`；行内 Diff 阻断路径穿越、`.env*`、仓外软链、非目录 `.git` 与包含 `[filter]` / `fsmonitor` 的 `.git/config`。
- **凭据脱敏与安全维护**：日志脱敏自动擦除 `sk-*`、`ya29.*`、`Bearer` 与 `authToken`；账号删除同步擦除 WAL 日志中的邮箱与凭据；缓存维护拒绝用户凭据目录及符号链接。

更多架构细节请参见 [docs/architecture.md](./docs/architecture.md)。

</details>

---

## 快速开始 (Quick Start)

### 方式一：下载安装包（推荐普通用户）

前往 [**GitHub Releases**](https://github.com/0xXu/antigravity-orbit/releases) 下载对应平台产物：

- **macOS**：Apple Silicon (`aarch64`) / Intel (`x86_64`) `.dmg` 安装包
- **Windows (`x64`)**：`.msi` 或 `-setup.exe` 安装程序
- **Core + Runtime 独立归档**：`antigravity-orbit-core-<tag>.tar.gz`（附 `core-SHA256SUMS.txt`）

> **首次打开系统安全提示（未签名开源构建说明）**
> - **macOS Gatekeeper**：首次打开若提示「无法验证开发者」，请前往 **「系统设置 → 隐私与安全性」** 点击 **「仍要打开」**，或在终端执行 `xattr -cr "/Applications/Antigravity Orbit.app"` 后重新打开。
> - **Windows SmartScreen**：首次运行若弹出「Windows 已保护你的电脑」，请点击 **「更多信息」→「仍要运行」**。

### 方式二：源码构建与本地运行（开发者）

前置要求：**Node.js >= 26.0.0**（使用内置 `node:sqlite` 与 `node:test`）、**npm >= 11**；如需构建原生 Tauri 桌面壳，需安装 **Rust / Cargo**。

```bash
git clone https://github.com/0xXu/antigravity-orbit.git
cd antigravity-orbit

npm install
npm run verify      # 全量类型检查 + 自动化测试 + 前端构建
npm run start:core  # 启动 Node.js Core 守护服务
```

### 常见问题：`Antigravity v2.33.0+` 本地 CDP 连接说明

自 `Antigravity v2.33.0+` 起，客户端默认按需开启本地调试端口（仅绑定 `127.0.0.1`）。若控制台提示「未检测到 Antigravity CDP」，可在控制台点击启动，或手动带参启动一次 Antigravity：

```bash
# macOS
open -a "/Applications/Antigravity.app" --args --remote-debugging-port=0
```

---

<details>
<summary><strong>开发命令与发布流程（点击展开）</strong></summary>

### 常用命令

| 命令 | 说明 |
| :--- | :--- |
| `npm run build` | 编译 `shared`、打包 11 个 `runtime` 通道并编译 `core` |
| `npm run build:all` | 执行 `build` 并构建 `desktop` 前端资源 |
| `npm run typecheck` | 全量类型检查（`shared` / `core` / `runtime` / `desktop`） |
| `npm test` | 构建并执行全部 `node:test` 测试用例 |
| `npm run test:only` | 跳过构建直接运行测试（快速迭代） |
| `npm run verify` | CI 全量校验门禁（`typecheck` + `test` + `build:desktop:web`） |
| `npm run clean` | 清理所有 `dist/`、`*.tsbuildinfo` 与 `coverage/` |

### 发布流程 (GitHub Releases)

推送形如 `v0.1.0` 的版本标签即可自动触发 [`.github/workflows/release.yml`](./.github/workflows/release.yml)：

```bash
git tag v0.1.0
git push origin v0.1.0
```

工作流会自动执行 `npm run verify`，构建 Node.js Core 归档以及 macOS（Apple Silicon + Intel）/ Windows 原生 Tauri 安装包，全部上传完成后自动发布至 **GitHub Releases**。

</details>

---

## 致谢与开源协议

### 致谢与上游说明

- 本项目前端光学渲染引擎（`packages/runtime/src/optics-engine/`）的部分代码实现，以及 README 的视觉展示排版与动态 WebP 预览思路，借鉴并改编自开源项目 [RMvdesi/obsidian-prism](https://github.com/RMvdesi/obsidian-prism)（原项目采用 GNU General Public License v3.0 协议），特此向原作者致谢。

### 开源协议

遵循上游协议与开源精神，本项目基于 [**GNU General Public License v3.0 (GPL-3.0-only)**](./LICENSE) 开源发布，详见 [LICENSE](./LICENSE) 与 [NOTICE](./NOTICE)。

