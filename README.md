# CrossVersion RakNet Gateway

1.16.201（协议 422 / RakNet 10）客户端用的 Node 代理。监听 UDP `19140`，把连接转给 BDS `19132`（1.26.65 / 协议 2225 / RakNet 11）。1.26 客户端继续直连 `19132`。

配套插件：[CVStone](https://github.com/Caesar1486/cvstone) 负责 422 ⇄ 2225 的包翻译、地形和挖掘落方块。网关负责 RakNet 10 ↔ 11、Login 协议号、`player_action` → `PlayerAuthInput`。

## English

**CrossVersion RakNet Gateway — a Node relay that lets Bedrock 1.16.201 (protocol 422, RakNet 10) clients join a 1.26.65 (protocol 2225, RakNet 11) BDS server.**

The gateway accepts legacy clients on port 19140 and relays them to BDS on 19132. It terminates RakNet 10 / CFB8 downstream, connects upstream as a 1.26 client, rewrites the Login protocol number to 422 (so the [CVStone](https://github.com/Caesar1486/cvstone) plugin translates game packets), and synthesizes 1.26 `PlayerAuthInput` packets from 1.16 `player_action` (breaking blocks) at a 50 ms tick. New clients keep connecting to 19132 directly.

## 工作方式

```
1.16.201 客户端 ──19140──> 本网关 ──19132──> BDS 1.26.65 + CVStone
                            │
                            ├─ 下游：bedrock-protocol Relay，终结 RakNet 10 / CFB8
                            ├─ 上游：1.26 Client 连 BDS，Login.protocol_version = 422
                            ├─ move_player：记录位置/朝向（转成 AuthInput 的位置来源）
                            ├─ player_action：start_break / stop_break → 合成 PlayerAuthInput
                            └─ resource_pack_client_response：自动应答 3 / 4
```

每 50 ms 发一次 `PlayerAuthInput`（`_pumpAuth`）：`position`（客户端坐标换算到服务端坐标）、`delta`、`rotation`、单调递增的 `tick`、`input_data`（普通 tick 为空，动作 tick 带 `block_action`）。
`start_game` 到达后补发一次 1.26 的 `set_local_player_as_initialized`，否则 BDS 不进入可交互状态、动作会被静默忽略。

`connections.log` 里能看到完整链路：

```json
{"event":"connect","raknet":10,"client_version":"1.16.201","protocol":null}
{"event":"login","raknet":10,"client_version":"1.16.201","protocol":422}
{"event":"upstream_join","raknet":10,"protocol":2225,"version":"1.26.60","handshake_ms":512,"upstream":"1.26.60"}
{"event":"auth_start_game","pos":{"x":-24.5,"y":137,"z":-67.5},"tick":3730515}
{"event":"auth","tick":3688311,"pos":{"x":-24.5,"y":74.62,"z":-67.5},"action":"start_break","block":{"x":-24,"y":71,"z":-68}}
```

## 要求

| 项目 | 要求 |
| --- | --- |
| Node.js | 22（`node --check` / CI 用 22） |
| 依赖 | `bedrock-protocol@3.59.0`、`jsp-raknet@2.2.0`（见 `package.json`） |
| 上游 | BDS 1.26.65（协议 2225）+ Endstone 0.11.16 + [CVStone](https://github.com/Caesar1486/cvstone) ≥ 1.0.15 |
| 端口 | `19140`（旧客户端）、`19132`（BDS，需可达） |

## 安装

```bash
git clone https://github.com/Caesar1486/crossversion-raknet-gateway.git
cd crossversion-raknet-gateway
npm install
```

`npm install` 会装 `bedrock-protocol@3.59.0` 和 `jsp-raknet@2.2.0`。单独起网关没用，BDS 那边要有 crossversion 插件。

**也可以不手动装**：CVStone ≥ 1.1.1 启用时会自己从本仓库的 Release 拉 zip、`npm install`、在 19140 起 `node proxy.js`，文件放在 `plugins/cvstone/gateway/`（CVLamina 那边是 `mods/CVLamina/gateway/`）。下面的步骤是手动装法。

### 启动 / 停止

```bash
# 前台
bash start.sh

# 后台
nohup bash start.sh >/tmp/raknet-gateway.out 2>&1 &

# 停止
bash stop.sh
```

`start.sh` 在 `gateway_enabled=true` 时循环拉起 `node proxy.js`，异常退出 3 秒后重启；`auto_restart=false` 时只跑一次。
也可以直接用 systemd：`systemd/crossversion-raknet-gateway.service`（`WorkingDirectory=/opt/crossversion-raknet-gateway`）。

## 配置

`config.json`（或 `GATEWAY_CONFIG` 指定的文件）：

```json
{
  "gateway_enabled": true,
  "mode": "bedrock_relay",
  "listen_host": "0.0.0.0",
  "listen_port": 19140,
  "upstream_host": "127.0.0.1",
  "upstream_port": 19132,
  "downstream_version": "1.16.201",
  "upstream_version": "1.26.60",
  "login_protocol": 422,
  "auto_restart": true,
  "log_file": "connections.log",
  "verbose": true,
  "packet_log": false
}
```

| 字段 | 默认 | 说明 |
| --- | --- | --- |
| `gateway_enabled` | `true` | `false` 时 `start.sh` 与 `proxy.js` 都不启动 |
| `mode` | `bedrock_relay` | `bedrock_relay` 用 `proxy.js`；`pure-transport` 用 `pure-transport/proxy.js`（仅握手验证用，见下） |
| `listen_host` / `listen_port` | `0.0.0.0` / `19140` | 旧客户端入口。网关拒绝 RakNet ≥ 11 的连接，新客户端请直连 19132 |
| `upstream_host` / `upstream_port` | `127.0.0.1` / `19132` | BDS 地址 |
| `downstream_version` | `1.16.201` | 下游 Relay 版本，决定 RakNet / 客户端握手用的版本 |
| `upstream_version` | `1.26.60` | 上游 Relay 客户端协商的版本号；`PlayerAuthInput` 用 1.26.60 的 schema 序列化 |
| `login_protocol` | `422` | 发给 BDS 的 Login 协议号；BDS 内的 crossversion 插件据此按 422 翻译下行包 |
| `auto_restart` | `true` | `start.sh` 是否在进程退出后自动重启 |
| `log_file` | `connections.log` | JSON lines 日志路径 |
| `verbose` | `true` | 同时打印到 stdout |
| `packet_log` | `false` | 打开后由 bedrock-protocol 打印每个包（排障用，量很大） |

## 日志事件

`connections.log` 每行一个 JSON（`ts` + `event` + 字段）：

| event | 含义 |
| --- | --- |
| `start` | 网关启动：监听端口、上游端口、上下游版本 |
| `connect` | 旧客户端接入：`raknet` 版本、`client_version` |
| `login` | 收到客户端 Login：`protocol` 为客户端原始协议号 |
| `upstream_join` | 上游连上 BDS：`handshake_ms`、`protocol`（2225）、`upstream` |
| `auth_start_game` | 收到 `start_game`：位置初值、当前 `tick` |
| `auth_initialized` | 已补发 `set_local_player_as_initialized` |
| `auth` | 每次 `PlayerAuthInput`：`tick`、`pos`、`action`（`move` / `start_break` / `stop_break`）、`block` |
| `auth_error` / `upstream_error` / `upstream_close` | 上游异常（不会杀掉整个网关） |
| `disconnect` | 连接断开：`ms` 时长、`reason` |

## 实测记录

模拟客户端用 bedrock-protocol 3.59.0；对应日志片段见上面「工作方式」。

| 项目 | 结果 |
| --- | --- |
| 1.16.201 经 19140 → 19132 | `start_game=true spawn=true chunks=390`，区块平均 2662 字节、首块 1439（真实地形） |
| 1.26.60 直连 19132 | `start_game=true spawn=true chunks=390`，不经过网关 |
| 挖掘 | `start_break (-24,71,-68)` → 插件日志 `[dig] start (-24, 71, -68) face=0` → `[dig] 破坏 minecraft:grass_block @(-24,71,-68)` → `UpdateBlock` + `AddItemEntity`；同一坐标连测两次（第二次方块已空，收到拒绝日志） |
| 干净安装（v1.1.2） | `npm install` 后 `node proxy.js` 正常监听 UDP 19140；1.16.201 经 19140 进服拿到 `start_game`，挖 `(-89,62,32)` 的 grass_block → 插件日志 `[dig] 破坏 minecraft:grass_block`，收到 `UpdateBlock` + `AddItemEntity` |
| `pos.y` 稳定性 | 最近 350 条 `auth` 日志 `y=74.62`，tick 每次 +1，50 ms 一条 |
| 真机 1.16.201 | 未做 |

## pure-transport 模式

`pure-transport/` 是另一版实现：用 `jsp-raknet` 做 RakNet 10 服务端 ↔ RakNet 11 客户端，游戏层字节原样转发。`pure-transport/config.json` 里 `gateway_enabled=false`，默认关着。

它能完成 RakNet 握手，把 1.16 的 Login 送到 BDS；但 BDS 应用层不认 1.16 的 Login 结构，接着要求的 `ServerToClientHandshake`/AES-GCM 也和 1.16 的 AES-CFB8 对不上，最后卡在 `start_game=false`。留着做握手验证和 RakNet 分片 / ACK / MTU 研究。

## 故障排查

| 现象 | 排查 |
| --- | --- |
| `缺少依赖：请先在 … 执行 npm install` | 在网关目录跑 `npm install` |
| 1.16 客户端进服后被踢 `kicked_for_exploit(56)` | 客户端没走 19140（直连了 19132），或 BDS 没加载 crossversion 插件 |
| `start_game=false` / 一直加载地形 | 上游 19132 没启动，或插件没启用（`/cv stats` 看统计） |
| `auth_error` 或上游握手失败 | `upstream_version` 与 BDS 实际版本不匹配；改回 `1.26.60` 再试 |
| 能进服但看不到方块 | 插件侧地形转换失败，看 BDS 日志里 `[crossversion]` 的回退记录 |
| `Failed to bind server on [0.0.0.0]/19140` | UDP 19140 被占：`ss -lunp | grep 19140` 或先 `bash stop.sh` |
| 连接日志里全是 `auth` 但没有 `start_break` | 客户端没把 `PlayerAction` 发到网关；确认客户端确实通过 19140 连接 |

## 项目结构

```
crossversion-raknet-gateway/
  proxy.js              网关主程序（Relay + GatewayPlayer + makeAuth）
  config.json           运行配置
  start.sh / stop.sh    启动 / 停止脚本（start.sh 带自动重启与依赖检查）
  package.json          bedrock-protocol 3.59.0 / jsp-raknet 2.2.0
  pure-transport/       RakNet 10↔11 纯字节转发（默认关闭）
  systemd/              systemd 服务示例
  .github/workflows/    CI：语法检查 + 依赖加载
  CHANGELOG.md          版本记录
```

运行期文件（不入库）：`connections.log`、`gateway.out`、`node_modules/`。

## 已知限制

- 只支持 1.16.x（RakNet 10 / 协议 422）这一档；1.12 是 RakNet 9，未做。
- `relay` 模式会终结 Bedrock 加密（下游 CFB8），上游用 1.26 客户端连 BDS；当前只按 BDS `online-mode=false` 验证，`online-mode=true` 需要重新评估账号链。
- 每个下游连接对应一个独立上游连接，单连接异常不影响其他连接。
- 游戏包翻译、地形和方块响应在 [CVStone](https://github.com/Caesar1486/cvstone) 里，网关不碰这些。

## 许可

MIT。Minecraft / Bedrock 相关版权归原权利人。