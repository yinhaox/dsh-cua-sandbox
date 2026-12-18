# DSH CUA × Windows Sandbox（插件）

[![npm](https://img.shields.io/npm/v/@yinhaox/dsh-cua-sandbox.svg)](https://www.npmjs.com/package/@yinhaox/dsh-cua-sandbox)
[![CI](https://github.com/yinhaox/dsh-cua-sandbox/actions/workflows/ci.yml/badge.svg)](https://github.com/yinhaox/dsh-cua-sandbox/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

宿主机 DSH 会话通过 **DSH 原生 CUA MCP** 操作 Windows Sandbox 内隔离的桌面。沙盒生命周期、MCP 工具接入、日志与清理全部由 DSH 插件 `@yinhaox/dsh-cua-sandbox` 管理：不需要手工生成 overlay、启动第二个 DSH，或记住命令行。

## 安装

从 npm 安装到 DSH profile：在 DSH Web UI 的 **Plugins → Add plugin** 中输入 `@yinhaox/dsh-cua-sandbox`，或运行：

```powershell
dsh plugin --profile web add @yinhaox/dsh-cua-sandbox
```

需要 DSH `>=0.3.0-rc.3`、Node `^24.22.3 || >=26.13.1`，以及下文的 Windows 11 24H2+ Windows Sandbox 环境。包内包含插件运行所需的代码文件、`cordis.patch.yml`、locale、插件详情和图标；本仓库保留完整文档与验证记录。

当前 C-02a 真机实测记录见 [docs/08-dfx-real-sandbox.md](docs/08-dfx-real-sandbox.md)；历史验证记录（含早期脚本阶段）归档在 [docs/archive/06-local-verification.md](docs/archive/06-local-verification.md)，只代表其记录日期与环境。文档入口见 [docs/README.md](docs/README.md)。

## 现在怎么用

**不需要先打开页面，也不需要自己启动或关闭沙盒。** 直接给 Agent 一个要在 Windows 沙盒里完成的任务，例如：

> 在 Windows 沙盒里打开屏幕键盘，确认它出现在隔离桌面，然后告诉我结果。

Agent 的工具流程：

1. Agent 可以看到始终注册的 `windows_sandbox` 工具。需要隔离桌面时，它自己调用 `windows_sandbox { action: "start" }`。这个调用会按需准备 worker 运行时、启动具名沙盒，并等 MCP 工具真正连接成功后才返回。`start` 是幂等的：已经健康运行时直接复用同一个 run 与 workspace。
2. 随后三个 MCP 工具变为可调用：`mcp__cua_sandbox__cua_get_api_reference`、`mcp__cua_sandbox__cua_run_code`、`mcp__cua_sandbox__cua_reset`。Agent 通过它们操作隔离桌面。
3. 沙盒最终 ready、已在 `wsb list` 中确认、由本进程拥有且没有进行中的生命周期操作时，`start` 与 `status` 的摘要会给出当前 run 的 `Workspace host: <hostPath>` 与 `Workspace guest: <guestPath>`。host 路径是 `<stateRoot>\runs\<runId>\out\workspace`，`<stateRoot>` 默认为 `%DSH_HOME%\cua-sandbox`，可用 `stateDir` 配置；guest 路径是 `C:\cua-worker-out\workspace`，也就是 `cua_run_code` 的 cwd。Agent 可以在 host 写入输入，用 `cua_run_code` 中的 Node `fs` / `child_process` 在 guest 的同一目录读取、运行只读命令并写回结果。MCP 已连接时摘要还会给出用 `cua_run_code` 使用 Node `fs` / `child_process` 的提示；连接中或失败时仍显示两条路径，但不声称工具可用。
4. 结束时 Agent 可以调用 `windows_sandbox` 的 `stop / restart / clean`；`status` 查看状态，`reconnect` 重连工具。插件卸载或 DSH 退出时也会停止自己拥有的沙盒。

左侧 **Windows 沙盒** 页面精简为一张状态卡：状态与阶段、稳定沙盒 ID、Agent 工具连接状态、一句用法提示。运行时、日志路径、限制和唯一性说明放在本 README 与插件详情里，不再占据日常界面。消息编辑器下方的状态条只显示状态和打开箭头。主界面没有“先点启动再让 Agent 用”的流程；所有手动按钮、本地状态路径和刷新都折叠在页面底部的“管理操作”里，供排障使用，并且与 Agent 工具调用同一套 Host 方法。首次启动/连接可能需要一两分钟（guest 内首次冷启动 CUA worker）；页面会显示当前阶段和错误。

## 唯一性：一个身份、一个管理者

- **稳定身份**：插件在 `%DSH_HOME%\cua-sandbox\identity.json` 保存一个 UUID，并把 `wsb start --id <uuid>` 作为环境 ID。这个身份跨 stop/start/DSH 重启保持。Windows Sandbox/Hyper-V 会拒绝同一个 ID 的第二个并发实例（`0x8037010F`）；重启时插件会等待旧环境完全释放后再复用该 ID，而不是换成随机沙盒。
- **幂等启动**：沙盒已经健康运行时，Agent 再次调用 `start` 会复用同一个 `runId` 和同一个 MCP 会话，不会新建 VM。
- **跨进程串行**：每个状态目录对应一个 Windows 命名管道，生命周期操作期间由发起进程持有；管道由操作系统管理，进程异常退出会自动释放。`operation.lock` 只记录持锁者的 PID、实例和动作，供错误信息诊断，不再作为“读文件后删锁”的互斥依据。管道已被占用时，本实例会报忙；另一个 Host 拥有运行中的沙盒时，页面显示“由另一个 DSH 进程占用”，不会偷偷停止或替换它。
- **只清理自己的**：`wsb list` 中其他 Windows Sandbox 会在页面里单独列出数量并标明“不由此插件管理”，插件不会接管或停止它们。
- **所有权归还**：插件卸载或 DSH 退出时会停止自己管理且仍在运行的沙盒；异常退出留下且仍健康的状态会在下次加载时被认领。`identity.json` 不随“清理本地数据”删除，因此 UUID 保持稳定。

## 工作方式

```
宿主 DSH（web profile）
  └─ 插件 @yinhaox/dsh-cua-sandbox
       ├─ Windows Sandbox 页面 / 状态条 / windows_sandbox 工具
       ├─ SandboxController：锁定、启动/停止、日志、运行时准备
       └─ ctx.mcpManager.register('cua_sandbox')  ← 仅运行中才注册
              └─ mcp-client（streamable-http, Bearer token）
                   http://<guest-ip>:8123/mcp
Windows Sandbox：稳定 UUID 命名的隔离环境
  └─ supergateway（stateful，sessionTimeout 7 天，/healthz）
       └─ dsh --profile cua-mcp --patch cua-mcp.patch.yml
            └─ dsh-cua-windows.exe → guest 桌面
```

宿主机上的 `mcp__cua_sandbox__*` 只是到隔离桌面的 MCP 调用，不会使用宿主 CUA，也不会移动宿主鼠标或抢走宿主前台窗口。

`<runRoot>\out` 以可写方式映射到 guest 的 `C:\cua-worker-out`；其中 `out\workspace` 对应 guest 的 `C:\cua-worker-out\workspace`，也是 `cua_run_code` 的 cwd。控制器用同一个 guest 输出根常量生成 share 映射，并在启动 worker 时显式传入 `-OutDir C:\cua-worker-out`。

## 代码地图

| 路径 | 作用 |
|---|---|
| [plugin/index.js](plugin/index.js) | DSH Host 插件：生命周期服务、两条需登录的 HTTP 路由、`windows_sandbox` 控制工具、`mcpManager` 挂载与卸载 |
| [plugin/sandbox.js](plugin/sandbox.js) | 无 DSH 依赖的 Windows Sandbox 控制器：稳定 UUID、文件锁、启动顺序、失败回收、运行时准备 |
| [plugin/client.js](plugin/client.js) | 浏览器端：侧栏入口、管理页面、编辑器下方状态条；只使用主题 `--dsw-alias-*` token，无宿主 Client 包运行时导入 |
| [plugin/cordis.patch.yml](plugin/cordis.patch.yml) | 插件 bundle 的唯一 Host 行；不包含任何静态 MCP 配置或秘密 |
| [host/prepare-worker.ps1](host/prepare-worker.ps1) | 首次启动时由控制器自动调用的 pinned worker 运行时准备脚本 |
| [worker/start-cua-worker.ps1](worker/start-cua-worker.ps1) | guest 内启动 stateful supergateway 与 `cua-mcp` profile |
| [worker/cua-mcp.patch.yml](worker/cua-mcp.patch.yml) | guest CUA provider 覆盖：`blockSystemInput: false`、截图限制、PTC preset |
| [spikes/bridge-smoke/verify-worker.mjs](spikes/bridge-smoke/verify-worker.mjs) | 独立的 MCP SDK 冒烟客户端，用于诊断 worker；不属于插件主路径 |
| [spikes/bridge-smoke/dfx-smoke.mjs](spikes/bridge-smoke/dfx-smoke.mjs) | DFX-02 C-02a 手动真实 Windows Sandbox 冒烟入口（S-01–S-13，默认 `--idle-ms 60000`）；不属于插件产品路径，实测结果见 [08-dfx-real-sandbox.md](docs/08-dfx-real-sandbox.md) |
| [docs/03-architecture.md](docs/03-architecture.md) | 当前插件架构、状态机与安全说明 |
| [tests/sandbox.test.js](tests/sandbox.test.js) | 控制器单元测试：锁、恢复竞争、失败状态、损坏状态清理、子进程超时、运行时清单、workspace 发布条件、guest 输出根绑定，以及 DFX-02 G-01–G-11 故障注入 |
| [tests/host-lifecycle.test.js](tests/host-lifecycle.test.js) | Fake Host 生命周期测试：重连与 stop 竞争、卸载等待在途 MCP、重复重连、workspace 摘要、MCP 状态与 G-12 缺 token 的 load-failed |
| [docs/archive/06-local-verification.md](docs/archive/06-local-verification.md) | 归档的本地验证记录（历史，只代表当时日期与环境）；第 7 节是早期插件化实测，第 8 节是当时生命周期优化验证 |
| [docs/08-dfx-real-sandbox.md](docs/08-dfx-real-sandbox.md) | DFX-02 C-02a 手动冒烟命令、清理规则、环境与主 Agent 真机实测结果 |

旧的 `cua-sandbox.ps1` / host start-stop 脚本已删除，避免第二个入口绕过插件随意启动随机 ID 的沙盒。

## 状态、日志与清理

- 默认状态目录：`%DSH_HOME%\cua-sandbox`（本机即 `C:\Users\<user>\.dsh\cua-sandbox`）。可用插件行配置 `stateDir` 覆盖。
- `current.json` 只保存运行身份、PID、runId、guest 临时地址和错误摘要，**不保存 token**；每次运行的 256-bit token 在 `runs\<runId>\run\token.txt`。
- `runtime\worker-runtime.json` 现在带 `schemaVersion`、Node 版本、DSH 和 supergateway 版本。运行时只有这些值匹配才被视为就绪；不匹配时下一次 start 自动重新安装并重写依赖清单。
- `runs\<runId>\out\` 保存 guest 的 worker/supergateway 日志、guest 内 DSH_HOME 与 `workspace`；`out\workspace` 对应 guest 的 `C:\cua-worker-out\workspace`，也是 `cua_run_code` 的 cwd。该路径随 run 变化：健康 ready 上再次 `start` 复用同一 run 与路径，`stop` 或失败后的下一次 `start` 使用新 run 路径，不保证跨 restart 保留。这些文件位于宿主本地状态目录，不会进入仓库。
- 页面“Agent 工具”行在每次 start/reconnect 后实时读取 `mcpManager.list()` 的连接状态；状态路由要求已认证的 DSH 页面，返回值不包含 token。
- “清理本地数据”只在沙盒未运行、未被其他 DSH 进程管理时可用，会删除 `runs\`、`current.json`、运行时准备日志，但保留 `identity.json`。日志可能包含 guest 内路径和应用标题，分享前请自行检查。
- `current.json` 损坏或格式升级后会作为 `stateError` 展示，不再让状态接口整体 500；只要本插件的沙盒没有运行，仍可通过“清理本地数据”删除损坏状态（身份文件保留）。

## 安全与信息脱敏

- `wsb share` 把整个 `runs\<runId>\out` 目录可写映射为 guest 的 `C:\cua-worker-out`，其中包含 `workspace`、`dsh-home`、worker/supergateway 日志等；共享范围没有缩小到 `workspace`。只把明确需要交给 guest 的文件放入共享目录，使用后清理或停止沙盒。
- `workspace` 只由控制器从当前 run 的受管状态派生：要求最终快照 ready、已确认 listed、`wsbAvailable=true`、`operation=null`、`owner.ownedByThisProcess=true`，且 state 的 `runId` 为非空且安全的 Windows 单段名称（拒绝尾随点/空格、仅点/空格、非法字符与 `CON`/`NUL`/`COM1` 等保留设备名）、`runRoot` 为绝对路径并规范化等于 `<runsRoot>\<runId>`（Windows 不区分大小写）。读取 state 与运行列表期间若发生 state 变更或 operation，`inspect()` 会重试；重试后仍不一致或 operation 非空时 `workspace` 为 null。不从工具参数或模型文本拼接 host 路径；不创建或探测目录；不满足条件或格式较旧的 state 只返回 `workspace: null`，不会改写或清除 state。
- `Workspace host:` / `Workspace guest:` 两行只在 `workspace` 非空时输出；`Node fs and child_process` 使用提示只在 `mcp.state === 'connected'` 且 `workspace` 非空时输出。stopped/failed、operation 进行中、非 owner 或未确认 listed 时不输出旧 workspace 路径。
- 工具摘要不包含 token。文档、示例和测试只使用占位符（如 `<runId>`、`<hostPath>`）与系统临时目录，不记录真实用户名、UUID、IP、token、会话 ID 或私有路径。

## 已知限制

- Windows 11 24H2+、启用 Windows Sandbox 功能和 CLI、硬件虚拟化。WindowsApps 不在运行 DSH 的 PATH 中时，可通过插件行配置 `wsbPath` 指向 `wsb.exe`。
- worker 运行时约 0.8 GB，首次启动可能下载较久；`-Network firewall` 配置仍**未验证**，默认 `network: on` 已实测。
- 当前插件的一次 C-02a 真机实测只覆盖 `getAccessibilityTree`、`getScreenshot`、窗口消息 `click`/`mouseMove`，并确认宿主光标与前台窗口不变；`invoke`、`setValue`、`app.activate()` 和系统输入（`useSystemInput:true`、`typeText`/`paste`/`scroll`）仍未在当前插件中验证。旧脚本阶段的 [验证记录](docs/archive/06-local-verification.md) §6.3 直接展示了 UIA `invoke`（`{dispatched:true}`），§6.5 的 `invoke/setValue` 只是建议用语，`setValue` 没有直接实测记录；这些旧记录只对应当时的脚本路线和环境，不能外推为当前插件能力。需要系统键鼠时，请先在 Sandbox 窗口内聚焦 guest 应用。
- 已实测 Agent 工具调用链路：`windows_sandbox start` 会等到 MCP 连接成功再返回，随后 `mcp__cua_sandbox__cua_run_code` 在下一模型步骤直接调用成功。
- 未验证：长时间空闲（>30 分钟）、失败重连多次、两个 DSH 进程同时执行生命周期操作的实测，以及真实深色主题；窄屏已用 Chrome 缩放确认 `<720px` 的单列布局，未逐个验证到 390px（CSS 只使用主题 token）。

## 关键配置

插件行默认配置（`plugin/cordis.patch.yml` 的 `config: {}`）即可工作；需要时可在 profile 的 patch 里覆盖：

| 字段 | 默认 | 说明 |
|---|---|---|
| `port` | `8123` | guest 内 worker 端口 |
| `memoryMB` | `8192` | Windows Sandbox 内存 |
| `network` | `on` | `on` 或 `firewall`（后者未验证） |
| `stateDir` | `%DSH_HOME%\cua-sandbox` | 身份、锁、日志与 token 根目录 |
| `runtimeDir` | `<project>\runtime` | pinned worker 运行时 |
| `sandboxTimeoutSec` / `workerTimeoutSec` / `prepareTimeoutSec` | `180` / `180` / `1200` | 各阶段预算 |
| `toolCallTimeoutMs` | `600000` | MCP `cua_run_code` 单次调用超时 |
| `mcpReadyTimeoutMs` | `240000` | Agent 调用 `windows_sandbox start` 时等待 MCP 工具连接完成的最长时间 |
| `wsbPath` | `wsb.exe` | Windows Sandbox CLI；可从 PATH 找到，也可写绝对路径 |

## 开发与验证

- 新增或修改插件文件后，在 DSH 内调用 `plugin_manager` 的 `set_plugin`，目标为 `include:cua-sandbox`，`enabled: true`；它会重新组合 profile，并让插件重新加载。Host 代码改动会触发一次卸载/加载，因此会停止当前插件管理的沙盒。
- 页面/状态条没有构建步骤，`client.js` 是直接加载的动态客户端模块。修改后用浏览器刷新查看。
- 快速检查（不启动 Windows Sandbox）：语法检查逐文件执行，然后运行测试套件（当前 36 个测试：`sandbox.test.js` 29 个、`host-lifecycle.test.js` 7 个）：

  ```powershell
  node --check plugin\index.js
  node --check plugin\sandbox.js
  node --check plugin\client.js
  node --check spikes\bridge-smoke\dfx-smoke.mjs
  npm test --prefix plugin
  node spikes\bridge-smoke\dfx-smoke.mjs --self-test-cleanup
  ```

  真实 Windows Sandbox 手动冒烟（不属于 `npm test`，需要已准备好的 worker runtime）：`node spikes\bridge-smoke\dfx-smoke.mjs --idle-ms 60000`；受控负向运行加 `--fail-after file`。脚本使用 `mkdtemp` 创建的独立 stateDir，不读取或改动默认 stateDir；命令、输出约束、清理顺序与 2026-12-18 主 Agent 实测结果见 [docs/08-dfx-real-sandbox.md](docs/08-dfx-real-sandbox.md)。当前自动化测试不启动真实 Windows Sandbox。
  运行验证还可用 `windows_sandbox status` 与 `verify-worker.mjs`（URL/token 从状态目录读取，不要把 token 写进命令记录或文档）。
- 早期脚本阶段和插件化初期的验证历史见 [docs/archive/06-local-verification.md](docs/archive/06-local-verification.md) 第 7–8 节；当前架构见 [docs/03-architecture.md](docs/03-architecture.md)，当前 DFX 状态见 [当前 DFX 状态摘要](docs/07-dfx-audit.md)。
- 软件 DFX 门禁与设计模板：[归档的 DFX 审查与门禁](docs/archive/plans/dfx-gate.md)、[设计模板](docs/design/template.md)；当前结论、范围与候选见 [当前 DFX 状态摘要](docs/07-dfx-audit.md)，逐项证据、故障模式与历史条目见 [归档完整审计](docs/archive/07-dfx-audit-full.md)，DFX-02/C-02a 真机记录见 [docs/08-dfx-real-sandbox.md](docs/08-dfx-real-sandbox.md)。
