# Changelog

本项目遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/) 规范，
版本号遵循 [Semantic Versioning](https://semver.org/lang/zh-CN/)。

## [1.1.3] - 2026-12-25

### Changed

- `auth` 日志降频：没有方块动作时每玩家每秒最多记一条（原来每 50 ms 一条，同步写盘，日志一天能涨几百 MB）。逻辑不变，只是不再把每次心跳都写进 `connections.log`。

## [1.1.2] - 2026-12-25

### Fixed

- 干净安装下上游连接被 BDS 断开（`Server closed connection: 25`）：`bedrock-protocol@3.59.0` 的 `Relay` 建上游 Client 时用的是 `this.options.version`（1.16.201），`config.json` 里的 `upstream_version`（1.26.60）没生效。`proxy.js` 启动时把 `src/relay.js` 这一行改成 `this.options.upstreamVersion || this.options.version`，和 `RelayPlayer` 导出一起在 require 前补好，不依赖手工改过的 `node_modules`。

## [1.1.1] - 2026-12-24

### Fixed

- 全新 `npm install` 下启动崩溃：`bedrock-protocol@3.59.0` 的 `src/relay.js` 定义了 `RelayPlayer` 但只导出 `Relay`，开发机上曾手工改过 `node_modules`，干净安装没有这个改动。`proxy.js` 现在启动时自己补导出，不依赖改过的依赖包。

## [1.1.0] - 2026-12-24

首个公开版本。

### Added

- `LICENSE`（MIT）、`.gitignore`、`CHANGELOG.md`、`README.md`、`.github/workflows/check.yml`。
- `start.sh` 支持 `GATEWAY_CONFIG` 环境变量指定配置文件。
- 网关核心：下游 `bedrock-protocol` Relay 终结 1.16.201（RakNet 10），上游 1.26 客户端连 BDS。
- 上游 Login 的 `protocol_version` 统一写成 422（`login_protocol`），让 BDS 内的 crossversion 插件按 422 翻译。
- `player_action` → `PlayerAuthInput` 合成：`start_break` / `stop_break` / `continue_break` 由每 50 ms 的 `_pumpAuth` 发出，`tick` 取自服务端 `start_game.current_tick` 后单调递增。
- `start_game` 到达后补发 1.26 的 `set_local_player_as_initialized`，否则 BDS 不进入可交互状态。
- 资源包协商自动应答（`resource_pack_client_response` = 3 / 4）。
- `connections.log` JSON lines：`connect` / `login` / `upstream_join` / `auth_start_game` / `auth` / `disconnect` 等事件。
- `pure-transport/`：只转发 RakNet 10 ↔ 11 的独立实验实现，默认关闭，仅用于握手验证。

### Changed

- `start.sh` 去掉硬编码的 `/home/user/xvtest/node_modules` 回退路径，缺依赖时直接提示 `npm install`；`auto_restart=false` 时不再循环重启。
- `stop.sh` 同时停止 `pure-transport` 进程。
- `config.json` 移除未被任何代码读取的 `max_raknet_version`。

## [1.0.0] - 2026-12-13

内部版本：网关链路首次跑通（未发布）。

- 1.16.201 经 19140 → 19132 进服，`start_game` / 出生 / 区块下发正常。
- 1.26.60 直连 19132 不受影响。