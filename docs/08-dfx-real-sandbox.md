# DFX-02 C-02a 真实 Windows Sandbox 冒烟记录

状态：已完成（2026-12-18，主 Agent 验收通过）。
日期：2026-12-17（实现与模板）；实测：2026-12-18

本页只记录 C-02a（单 controller 的受控真实 Windows Sandbox 冒烟）。设计依据是 [归档的 DFX-02 设计](archive/design/dfx-02-evidence.md)；当前结论、范围与候选见 [当前 DFX 状态摘要](07-dfx-audit.md)，逐项审计原文见 [归档完整审计](archive/07-dfx-audit-full.md)。C-01b、C-02b 与 C-03–C-08 仍未开始，不因本页进入开发而改变状态。

## 范围与入口

冒烟脚本是 [dfx-smoke.mjs](../spikes/bridge-smoke/dfx-smoke.mjs)，位于 `spikes/bridge-smoke`，使用该目录已有的 `@modelcontextprotocol/client` 和真实的 `SandboxController`。它不是插件产品入口，也不进入 `npm test`。

- 普通正向模式：`node spikes/bridge-smoke/dfx-smoke.mjs --idle-ms 60000`。`--idle-ms` 默认 60000；脚本执行 S-01–S-10。
- 验收用受控负向模式：`node spikes/bridge-smoke/dfx-smoke.mjs --fail-after file`。S-03 后抛出受控失败；只供主 Agent 验收清理路径。
- 无沙盒清理自检：`node spikes/bridge-smoke/dfx-smoke.mjs --self-test-cleanup`。使用内存替身，不创建 controller、不启动真实沙盒、不创建临时 stateDir。

正向和负向运行会启动真实的 Windows Sandbox 与 worker。实现 Agent 没有运行这两种模式；主 Agent 在代码检视通过后按本文命令执行。仅 `node --check` 与 `--self-test-cleanup` 可在无沙盒条件下重复执行。

## 可重复命令

从仓库根目录执行：

```powershell
node --check spikes\bridge-smoke\dfx-smoke.mjs
node spikes\bridge-smoke\dfx-smoke.mjs --self-test-cleanup

# 以下两条启动真实 Windows Sandbox，仅由主 Agent 在验收时依次执行
node spikes\bridge-smoke\dfx-smoke.mjs --idle-ms 60000
node spikes\bridge-smoke\dfx-smoke.mjs --fail-after file
```

运行前确认：

- 当前环境有可用的 Windows 11 24H2+、Windows Sandbox 功能和 `wsb` CLI；`projectRoot/runtime` 的 worker runtime 已存在且 `runtimeReady()` 为真。
- 不并行运行其他冒烟；脚本不操作当前 DSH 的默认状态目录，也不停止其他 Windows Sandbox。
- 脚本在创建临时目录后显式把 `stateDir` 传给 controller（子进程同样传入同一临时 `stateDir`）；路径守卫要求它是系统临时目录下以 `dsh-cua-dfx-` 开头的独立目录，且不等于默认 stateDir。脚本不读取、哈希或写入默认 stateDir。
- S-01 在调用 `begin('start')` 前断言 `controller.runtimeReady() === true`；为假时立即失败，不调用 `prepareRuntime()`，不下载 runtime，也不创建沙盒。脚本没有调用 `prepareRuntime()` 的代码路径。

## 输出与清理规则

成功输出只包含步骤编号 `S-01`–`S-10`、布尔值、耗时（`elapsedMs`/`waitedMs`/`idleMs`）和最终 `RESULT ok=true`。失败输出只包含失败步骤编号、通用错误码（`error=...`）和清理标记；不打印真实 sandbox ID、IP、port、token、URL、用户路径、会话 ID 或原始异常全文。S-04 的宿主光标与前台窗口只输出“是否未变化”的布尔值，不输出原值。

固定清理顺序为：关闭 MCP client → 若 S-09 曾持有手动锁则释放（S-09 的内层 `finally` 已先保证一次）→ 重新读取运行列表；只有仍看见自己的 sandbox ID 时才调用有界的 `begin('stop')` 并再次读取列表 → 确认自己的 ID 不在列表中后才调用 `begin('clean')`，确认 `current.json` 与 `runs` 删除且 `identity.json` 保留后删除临时 stateDir。

若停止抛错、列表读取失败或停止后仍看见自己的 ID，脚本保留临时 stateDir、不调用 `clean`、输出 `CLEANUP_UNCONFIRMED` 并以非零退出。clean、文件检查或临时目录删除未确认时也保留该目录并以非零退出。强杀、崩溃或断电不执行清理，不在自动清理保证范围内；需要按 `wsb list` 与系统临时目录人工恢复。

## 步骤与通过条件

| 编号 | 实际操作（脚本内） | 通过条件 |
|---|---|---|
| S-01 | 建 `mkdtemp` 临时 stateDir 与 controller；先断言 `runtimeReady()`，再 `begin('start')` | `runtimeReady=true` 且得到 ready；前置检查失败不创建沙盒、不调用 `prepareRuntime()`；不下载 runtime |
| S-02 | 用 state 的地址与 token 建立真实 MCP client，列工具 | 连接成功；工具恰为 `cua_get_api_reference`、`cua_run_code`、`cua_reset` |
| S-03 | `cua_run_code` 在 guest workspace 写固定标记文件、读回它，并用 Node `child_process` 运行只读的 Node 输出命令；host 读同一标记 | 工具输出含标记与命令输出；host 在 `runRoot/out/workspace` 读到相同标记 |
| S-04 | `controller.guestCommand(sandboxId, 'ExistingLogin', 'cmd /c start "" C:\Windows\System32\osk.exe', ...)`（`wsb exec -r ExistingLogin` 路线）启动屏幕键盘；再由 `cua_run_code` 取该窗口的 UIA 树与截图，调用 `win.click` 与 `win.mouseMove`（窗口消息路线）；操作前后读取宿主光标与前台窗口标识 | 窗口存在；树非空；截图存在且非空；click 返回 dispatched；mouseMove 返回 `hoverRoute === 'window-message'` 且 `systemPointerMoved === false`；宿主光标与前台窗口标识前后相同（只输出布尔值）；不使用 `app.activate()`、`useSystemInput: true` 或系统键盘 |
| S-05 | 关闭 MCP client，再建立新的合法 client 并调用 `cua_run_code` | 新客户端连接成功并返回结果；这是干净关闭后的重连，不等同于传输中断或 DSH manager 自动重连 |
| S-06 | 连续两次向 MCP endpoint 发送带无效 token 的请求，再建立合法 client 并调用 | 两次无效请求都返回 401；合法 client 仍能连接并调用 |
| S-07 | 保持当前合法 client 空闲至少配置的 `idle-ms`（默认 60000），再调用 `cua_run_code` | 实测等待时间不少于设定值；后续调用成功 |
| S-08 | 关闭 client，`begin('restart')`，用新 run 的地址/token 重连并调用 | ready；runId 改变；新 MCP 会话与 `cua_run_code` 成功 |
| S-09 | 主进程在 `try/finally` 持有命名管道锁；另起独立 Node 进程，用同一 stateDir 调用一次会失败的 `begin('stop')`；随后确认状态并释放锁 | 子进程得到 `BUSY_OTHER_HOST`；主进程状态仍 ready、沙盒仍在运行列表；内层 `finally` 先释放锁；子进程不执行父进程清理、不停止其他资源 |
| S-10 | 关闭最后一个 MCP client；按固定清理顺序停止、确认列表、clean 并检查文件，最后删除临时 stateDir | stop 后 ID 不在列表；clean 删除 `current.json` 与 `runs`；`identity.json` 保留；清理确认后才删除临时 stateDir |
| S-11 | 普通异常/拒绝（非强杀）的清理路径 | 有界清理后退出码非零；输出不含真实 ID/IP/token/URL/用户路径或原始异常 |
| S-12 | `--fail-after file` 在 S-03 后抛出受控失败 | 非零退出；自身沙盒已确认停止、临时 stateDir 已删除；输出不含成功结论；清理未确认时保留状态并报告 `CLEANUP_UNCONFIRMED` |
| S-13 | `--self-test-cleanup` 用内存替身驱动清理例程 | 已确认路径调用 clean 并删除临时目录；停止未确认、停止后仍在列表或列表读取抛错时不调用 clean、不删临时目录，报告 `CLEANUP_UNCONFIRMED`；clean 抛错时不再删除目录并报告 `CLEANUP_UNCONFIRMED`；不启动真实沙盒 |

## 真实运行历史

### 2026-12-18：第一次真实正向运行，S-04 失败，清理确认成功

- 命令：`node spikes\bridge-smoke\dfx-smoke.mjs --idle-ms 60000`。
- 实际结果：退出码 1，运行未通过。S-01 ok=true（22827ms）；S-02 ok=true（35575ms）；S-03 ok=true（3232ms）；S-04 ok=false error=OSK_WINDOW_MISSING。
- 失败时的 S-04 实现由 `cua_run_code` 内直接 `spawn('C:/Windows/System32/osk.exe')` 启动屏幕键盘；等待窗口期间未见 `osk.exe` 窗口，返回 `windowFound=false`，随后未进入 UIA 树、截图、click、mouseMove 与宿主光标/前台断言。
- 同次清理：`CLEANUP confirmed=true`；`clientClosed`、`lockReleased`、`stopCalled`、`stopConfirmed`、`cleaned`、`identityRetained`、`currentRemoved`、`runsRemoved`、`stateDirRemoved` 均为 true。运行后 `wsb list --raw` 为空，且无 `dsh-cua-dfx-*` 临时目录残留。
- 后续修正：S-04 的屏幕键盘启动改为 `controller.guestCommand(sandboxId, 'ExistingLogin', 'cmd /c start "" C:\Windows\System32\osk.exe', ...)`，即与 `docs/archive/06-local-verification.md:119` 已记录的成功做法相同的 `wsb exec` 路线；`cua_run_code` 仍负责窗口发现、UIA 树、截图、click、mouseMove 与全部原有断言。未放宽任何通过条件，未使用 `app.activate()`、`useSystemInput: true` 或系统键盘。
- 该次运行未到达 S-05–S-12；修正后的正向复跑、受控负向运行与清理自检结果见下。

### 2026-12-18：修正后正向复跑通过

- 命令：`node spikes\bridge-smoke\dfx-smoke.mjs --idle-ms 60000`；退出码 0，总耗时 281766 ms。
- 步骤均 `ok=true`：S-01 22447 ms（`runtimeReady=true ready=true`）；S-02 35352 ms（`toolsExact=true`）；S-03 3318 ms（`markerMatch=true cliOutput=true hostMarkerMatch=true`）；S-04 7405 ms（`windowFound=true uiaTree=true screenshotNonEmpty=true clickDispatched=true hoverRouteWindowMessage=true systemPointerMoved=false hostCursorUnchanged=true hostForegroundUnchanged=true`）；S-05 39009 ms（`closed=true reconnected=true call=true`）；S-06 38600 ms（`invalidRejected=true invalidRejectedTwice=true validConnected=true validCall=true`）；S-07 60021 ms（`idleMs=60000 waitedMs=60002 idleMet=true`）；S-08 72009 ms（`runIdChanged=true reconnected=true call=true`）；S-09 378 ms（`busyOtherHost=true stateReady=true sandboxListed=true lockReleased=true`）；S-10 3077 ms（`stopConfirmed=true cleaned=true identityRetained=true stateDirRemoved=true`）。
- 输出最终为 `RESULT ok=true`；清理行 `CLEANUP confirmed=true`，`clientClosed`、`lockReleased`、`listedBeforeStop`、`stopCalled`、`stopConfirmed`、`cleaned`、`identityRetained`、`currentRemoved`、`runsRemoved`、`stateDirRemoved` 支持结果均为 true。
- 运行前后 `wsb list --raw` 均为空；运行后没有 `dsh-cua-dfx-*` 临时目录。

### 2026-12-18：受控负向运行和本地清理自检

- `node spikes\bridge-smoke\dfx-smoke.mjs --fail-after file`：退出码 1，总耗时 65180 ms。S-01 21822 ms、S-02 36939 ms、S-03 3202 ms 通过；S-12 为 `ok=false error=CONTROLLED_FAILURE`。随后 `CLEANUP confirmed=true`，停止、clean、文件检查与临时目录删除均为 true；运行后 `wsb list --raw` 为空且无临时目录，无 `RESULT ok=true`。
- `node spikes\bridge-smoke\dfx-smoke.mjs --self-test-cleanup`：退出码 0；S-13 的 7 个内存场景通过，其中 2 个确认清理、5 个按预期走到 `CLEANUP_UNCONFIRMED`；不创建 controller、stateDir 或真实沙盒。

## 环境与结果记录

以下只写实际量值和布尔值，不写真实 sandbox ID、IP、token、URL、用户名、会话 ID、私有路径或原始异常全文。

### 环境

| 项 | 实际记录 |
|---|---|
| 执行日期与时区 | 2026-12-18（Asia/Shanghai） |
| Windows 版本与构建 | Windows 11 专业版，build 26300 |
| Node 版本 | v26.15.0 |
| npm 版本 | 11.21.3 |
| runtime manifest（schemaVersion / node / dsh / supergateway，均非敏感） | `1` / `v26.15.0` / `0.3.0-rc.3` / `4.5.0` |
| Windows Sandbox CLI 可用（布尔） | true（`wsb list --raw` 可执行） |
| runtimeReady() 在 start 前为 true（布尔） | true（S-01 输出 `runtimeReady=true`） |
| 是否另运行了其他沙盒或真实 DSH Host | 否；运行前后 `wsb list --raw` 均为空，没有启动额外 DSH Host。默认 DSH 状态目录保持 stopped（`current.json` 416 字节，修改时间仍为 2026-12-17 22:37:07），未被本次脚本使用 |

### 正向运行（`--idle-ms 60000`）

| 项 | 实际记录 |
|---|---|
| 命令与退出码 | `node spikes\bridge-smoke\dfx-smoke.mjs --idle-ms 60000`；退出码 0 |
| 总耗时 | 281766 ms |
| S-01 结果与耗时（含 `runtimeReady=true`） | ok=true，runtimeReady=true，ready=true；22447 ms |
| S-02 结果与耗时（工具恰为 3 个） | ok=true，toolsExact=true；35352 ms |
| S-03 结果与耗时（标记、命令输出、host 文件） | ok=true，markerMatch=true，cliOutput=true，hostMarkerMatch=true；3318 ms |
| S-04 结果与耗时（窗口、UIA 树、截图、click、mouseMove 路线、宿主光标/前台布尔） | ok=true，windowFound=true，uiaTree=true，screenshotNonEmpty=true，clickDispatched=true，hoverRouteWindowMessage=true，systemPointerMoved=false，hostCursorUnchanged=true，hostForegroundUnchanged=true；7405 ms |
| S-05 结果与耗时（关闭后重连） | ok=true，closed=true，reconnected=true，call=true；39009 ms |
| S-06 结果与耗时（无效 token 两次 401、合法重连） | ok=true，invalidRejected=true，invalidRejectedTwice=true，validConnected=true，validCall=true；38600 ms |
| S-07 配置 `idleMs`、实测 `waitedMs` 与结果 | idleMs=60000，waitedMs=60002，idleMet=true；60021 ms |
| S-08 结果与耗时（runId 改变、新会话调用） | ok=true，runIdChanged=true，reconnected=true，call=true；72009 ms |
| S-09 结果与耗时（`BUSY_OTHER_HOST`、状态/列表、锁释放） | ok=true，busyOtherHost=true，stateReady=true，sandboxListed=true，lockReleased=true；378 ms |
| S-10 结果与耗时（stop/列表/clean/文件/删除临时目录） | ok=true，stopConfirmed=true，cleaned=true，identityRetained=true，stateDirRemoved=true；3077 ms |
| `CLEANUP confirmed=true` 行（脱敏布尔） | confirmed=true；clientClosed=true，lockReleased=true，listedBeforeStop=true，stopCalled=true，stopConfirmed=true，cleaned=true，identityRetained=true，currentRemoved=true，runsRemoved=true，stateDirRemoved=true |
| `wsb list` 中该脚本的 sandbox 不在（布尔） | true（运行后 `wsb list --raw` 为空） |
| 临时 stateDir 已删除（布尔） | true（无 `dsh-cua-dfx-*` 临时目录） |

### 负向运行（`--fail-after file`）

| 项 | 实际记录 |
|---|---|
| 命令与退出码 | `node spikes\bridge-smoke\dfx-smoke.mjs --fail-after file`；退出码 1（预期非零） |
| 失败步骤与通用错误码 | S-12，`CONTROLLED_FAILURE`；S-01–S-03 已通过 |
| 清理是否确认（`CLEANUP confirmed=true` / `CLEANUP_UNCONFIRMED`） | confirmed=true（所有清理布尔均为 true） |
| 自身沙盒已停止且不在 `wsb list`（布尔） | true（运行后 `wsb list --raw` 为空） |
| 临时 stateDir 已删除（布尔） | true（无 `dsh-cua-dfx-*` 临时目录） |
| 输出是否不含成功结论 | 是（末尾 `RESULT ok=false error=CONTROLLED_FAILURE`，无 `RESULT ok=true`） |

### 本地清理自检（`--self-test-cleanup`）

| 项 | 实际记录 |
|---|---|
| 命令与退出码 | `node spikes\bridge-smoke\dfx-smoke.mjs --self-test-cleanup`；退出码 0 |
| 已确认分支结果（清洁、删除临时目录） | 2 个场景通过，S-13 `ok=true`，报告 `CLEANUP confirmed=true` |
| 未确认分支结果（不 clean、不删除、报告 `CLEANUP_UNCONFIRMED`） | 5 个场景通过，S-13 `ok=true`，报告 `CLEANUP_UNCONFIRMED`（其中 clean 抛错场景未删除目录） |
| 是否未启动真实沙盒 | 是；只使用内存替身，不创建 controller、stateDir 或沙盒 |

### 未执行或未验证项

- 所有计划的 S-01–S-13 已执行：修正后的正向复跑、受控负向运行和本地清理自检均通过；第一次失败与修正保留在运行历史中。
- 超过 30 分钟空闲、真实两个 DSH UI Host 并发、传输中断后的 manager 重连、真实 Host 重启后的 recover 认领、PID 复用、跨环境矩阵：本脚本不覆盖，仍由 C-01b、C-02b、C-06 跟踪。
- `network: firewall`、`app.activate()`、`useSystemInput: true`、系统键盘、`typeText`/`paste`/`scroll`：不在 C-02a 范围。
- 强杀、崩溃或断电时的自动清理：不在本脚本保证范围。

## 实现阶段已执行的无沙盒检查（非真机结果）

以下由实现 Agent 在真机验收前本地执行，只用于证明测试、语法和内存清理自检可重复；不是 S-01–S-12 的真实沙盒验收。

| 检查 | 实际结果 |
|---|---|
| `npm test --prefix plugin` | 36 tests，36 pass，0 fail，退出码 0（Node v26.15.0、npm 11.21.3；不启动 Windows Sandbox） |
| `node --check plugin\index.js`、`node --check plugin\sandbox.js`、`node --check plugin\client.js` | 三个命令均退出码 0 |
| `node --check spikes\bridge-smoke\dfx-smoke.mjs` | 退出码 0 |
| `node spikes\bridge-smoke\dfx-smoke.mjs --self-test-cleanup` | 退出码 0；S-13 自检 7 个内存场景通过，其中已确认 2 个、预期 `CLEANUP_UNCONFIRMED` 5 个；未创建 controller 或真实沙盒 |

## 主 Agent 验收检查（2026-12-18）

| 检查 | 实际结果 |
|---|---|
| `npm test --prefix plugin` | 36 tests，36 pass，0 fail，退出码 0 |
| `node --check plugin\index.js`、`node --check plugin\sandbox.js`、`node --check plugin\client.js`、`node --check spikes\bridge-smoke\dfx-smoke.mjs` | 均退出码 0 |
| DFX-02 基线 | 文件 SHA-256 为 `676BF9CB28C50D7C666275FEBE64C4EAE4BA60C981EDE3A9DB2CFBC6BD7F6A17`；32 条哈希一致 |
| 清理与残留 | 正向和负向运行后 `wsb list --raw` 均为空，无 `dsh-cua-dfx-*` 临时目录；默认 DSH current.json 保持 stopped、修改时间未变 |
| 结论 | C-02a 通过主 Agent 验收；C-01b、C-02b、C-03–C-08 仍未开始 |
