# DFX-02 设计：可重复故障注入与真实沙盒冒烟

状态：已完成（2026-12-18，主 Agent 验收通过）
日期：2026-12-17

## 问题

DFX-01 审计把 C-01（本地可重复的故障注入回归测试）和 C-02（受控真实 Windows Sandbox 冒烟与恢复演练）列为第一优先级。当前 24 项自动化测试覆盖了锁、恢复、workspace 和 MCP 代际的多个边界，但以下缺口仍只靠源码推断或单次记录：状态保存失败、失败状态保存失败、清理与保存同时失败、非 owner 的生命周期拒绝、其他沙盒不受影响、运行中的 clean 拒绝、不健康 ready 的替换、waitFor 超时、shutdown 取消在途 start、Host 缺 token。真实环境的窗口操作与宿主输入隔离也只有旧脚本阶段的记录。

本步按证据可落地的范围分片执行：**C-01a** 是下面的 G-01–G-12 本地故障注入测试，**C-02a** 是单 controller 的受控真实冒烟。C-01、C-02 尚未覆盖的更大范围分别保留为 C-01b、C-02b，不随本步整体关闭（见“剩余缺口与候选”）。

## 目标

1. 完成 **C-01a**：在 `tests/sandbox.test.js` 和 `tests/host-lifecycle.test.js` 增加本地可重复测试，覆盖下列未验证或部分验证分支，且不修改 `plugin/`、`host/`、`worker/` 的产品代码。
2. 完成 **C-02a**：新建 `spikes/bridge-smoke/dfx-smoke.mjs`，用真实 `SandboxController`、真实 Windows Sandbox、真实 worker 和真实 MCP SDK 执行受控冒烟；使用系统临时目录中的独立 stateDir，不操作当前 DSH 的 `stateDir`；只删除已经确认停止且清理成功的临时状态。
3. 在 `docs/08-dfx-real-sandbox.md` 固定可重复程序和实际脱敏记录（环境、步骤、实际结果、耗时、限制及负向清理结果）。没有实际执行的检查不能写成通过。
4. 更新 `docs/archive/07-dfx-audit-full.md` 中受影响的状态和证据，以及 README/架构文档的测试数量与入口：只把 C-01a、C-02a 标为完成；C-01b、C-02b 与 C-03–C-08 保持未开始，不新增工具、权限或配置。

## 非目标

- 不修改 `plugin/`、`host/`、`worker/` 的行为、字段、工具描述、action、配置或 UI；不新增测试接缝到产品代码。
- 不实现 CI、诊断包、日志轮转/保留、跨环境矩阵或模块拆分（C-03–C-08）。
- 不把本轮结果推广为超过 30 分钟空闲、真实 DSH Host 重启认领、PID 复用或全环境兼容性的已验证结论；这些仍由 C-01b/C-02b 跟踪。
- 不把 C-02a 写成两个真实 DSH UI Host 的实测；跨进程互斥由第二个独立 Node 进程的 controller 验证。`windows_sandbox` Host 工具/manager 路径继续引用已有的自动化测试和脱敏实测，不在冒烟脚本中重新实现。
- 不修改 Step 01/02 的历史设计与验收记录，不启动或停止用户其他正在运行的 Windows Sandbox。

## 数据、状态与所有权

本步不改变产品数据格式。新增测试和脚本只读写以下对象：

| 对象 | 所有者与位置 | 生命周期 | 失败语义 |
|---|---|---|---|
| 测试临时 stateDir | 每个测试的 `fixture()`，系统临时目录 | 测试结束 `rm` | 不影响真实 DSH_HOME |
| 冒烟 stateDir | `dfx-smoke.mjs` 用 `mkdtemp` 创建 | 停止确认后删除；无法确认时保留 | 失败时尝试有界清理；停止未确认或列表不可读时保留隔离状态供恢复，报告 `CLEANUP_UNCONFIRMED` |
| 产品测试状态 | 受测 controller 的 stateFile / runs | 同现有测试 | 断言错误码、状态、operation、锁和文件结果 |
| DFX-02 基础文件 | `docs/archive/design/dfx-02-baseline.sha256` 中的非允许文件 | 实施前冻结 | 哈希不符即验收失败 |
| 冒烟记录 | `docs/08-dfx-real-sandbox.md` | 主 Agent 实际运行后填写 | 未执行保留“待执行”，不能冒充通过 |

冒烟使用 `projectRoot/runtime` 已准备好的 worker runtime，不联网下载运行时。调用 `begin('start')` 前必须先断言 `controller.runtimeReady() === true`（包括版本清单）；不成立就立即失败退出，不调用 `prepareRuntime()`。使用独立的临时 `stateDir` 和临时 Windows Sandbox ID，停止确认后验证该 ID 不在 `wsb list` 中。默认 stateDir 不做读取、写入或哈希；其他 Windows Sandbox、DSH 会话日志与 UI 不被操作。脚本通过显式传入 `stateDir` 和路径守卫保证这一点。

## 行为、时序与不变式

### C-01a：本地故障注入测试矩阵

测试沿用现有 `fixture()`、`writeReadyState()` 和 `stubGuestStart()`，只替换 controller 方法、文件写入或 fake Host；不启动 Windows Sandbox。

| 编号 | 行为或故障 | 注入与动作 | 必须断言 |
|---|---|---|---|
| G-01 | 错误文本脱敏 | 直接把带 `Bearer` 长值和超长字符串传给 `safeErrorText` | token 片段被替换；错误长度受限；普通文本保留 |
| G-02 | 首次保存起始状态失败 | `saveState` 第一次抛错后调用 `begin('start')` | 返回 `START_FAILED`；operation 与锁释放；下一次 clean 不被残留占住 |
| G-03 | 失败状态保存失败 | 第一次状态保存成功，启动在 `prepareRuntime` 失败，随后 `saveState` 抛错 | 返回 `START_STATE_FAILED`；持久状态仍是 starting；错误含原始原因和保存失败原因 |
| G-04 | 清理与失败状态保存同时失败 | 启动失败后清理抛错，失败状态保存再抛错 | 返回 `START_CLEANUP_FAILED`；消息同时说明清理和保存均未确认；不能显示成功状态 |
| G-05 | `waitFor` 超时与已取消信号 | predicate 抛错并持续 false；`timeoutMs` 很小；另用已 abort 的 signal 调用 | 超时返回 `TIMEOUT` 且保留最后一个 predicate 错误；已取消信号直接拒绝，不进入等待 |
| G-06 | 非 owner 生命周期拒绝 | 写入存活的其他进程 owner 状态，分别调用 `start`/`stop`/`clean` | 三项均报 `BUSY_OTHER_HOST`；状态与 owner 不改；不调用 stop |
| G-07 | 其他沙盒不被误停 | running 集合同时含本插件稳定 ID 外的 `other-sandbox`，完成一次 start | start 成功；没有向 `other-sandbox` 发出 stop；其他 ID 仍在运行集合 |
| G-08 | 运行中 clean 被拒绝 | ready 状态、本进程 owner、running 含本插件 ID 时调用 `clean` | 报 `SANDBOX_RUNNING`；state 与 runs 保留；operation 释放 |
| G-09 | 不健康 ready 被替换 | 已列出的 ready 状态，第一次 `healthy` 返回 false，第二次及以后 true | 开始新 run；停止旧环境；最终 ready；runId 与旧不同 |
| G-10 | recover 清理残留、跳过 foreign | 无 owner 的 ready+listed+不健康状态调用 `recover`；另设存活其他 owner 调用 `recover` | 前者停止并写 stopped；后者返回未认领/未停止且不调用 stop |
| G-11 | shutdown 取消在途 start | `prepareRuntime` 在 signal abort 后拒绝，进入后调用 `shutdown` | start 以错误结束；shutdown 等待后完成；operation 为空；最终状态 stopped；canonical cleanup 不遗留在途 |
| G-12 | Host 缺 worker token | Host fake、ready 状态、`readToken` 返回 undefined，执行 `reconnect` | 不注册 MCP；`mcp.state === 'load-failed'`，`mcp.lastError` 含缺 token 的信息；摘要含 `CUA tools: load-failed` 且不含 connected |

以上 G-01 至 G-12 每组至少一条测试；实现可把同一组的两个独立场景写成两条测试。不得用跳过、仅日志或空断言代替。新的测试数量以实际 `npm test` 输出为准，并同步文档计数。C-01b 中仍未覆盖的范围（如并行 `BUSY`、`closeConnectProcess` 超时、`mcpManager.list()` 抛错、PID 复用）不在本步修改范围内。

### C-02a：受控单 controller 真实冒烟步骤

`spikes/bridge-smoke/dfx-smoke.mjs` 的入口：从项目根执行 `node spikes/bridge-smoke/dfx-smoke.mjs [--idle-ms <N>]`；默认 `idle-ms=60000`。脚本以断言失败、非零退出；成功只输出脱敏的步骤结果。仅验收使用的内部参数：`--fail-after file`（受控负向运行）与 `--self-test-cleanup`（用内存替身检验清理分支，不启动真实沙盒）；这些不是新的产品接口。

| 编号 | 动作 | 通过条件 |
|---|---|---|
| S-01 | 建临时 stateDir 和 controller；先断言 `runtimeReady() === true`（含版本清单），否则直接失败；再 `begin('start')` | 前置检查失败时不创建沙盒、不调用 `prepareRuntime()`；成功后得到 ready；不下载 runtime |
| S-02 | 以 state 的地址和 token 建立真实 MCP client，列工具 | 连接成功；工具恰含 `cua_get_api_reference`、`cua_run_code`、`cua_reset` |
| S-03 | 用 `cua_run_code` 在 guest 写确定标记文件、读取它并用 Node `child_process` 运行一个只读命令 | 返回内容含标记和命令输出；host 在 `runRoot/out/workspace` 读到同一标记 |
| S-04 | 用 `controller.guestCommand(..., 'ExistingLogin', 'cmd /c start "" C:\\Windows\\System32\\osk.exe')` 在 guest 已有登录会话启动屏幕键盘，再用 `cua_run_code` 取该窗口的 UIA 树、截图并执行一次窗口内 `win.click` 与 `win.mouseMove`；在操作前后读取宿主光标位置与前台窗口标识 | 窗口存在；树非空；截图存在且非空；click 返回 dispatched；mouseMove 返回 `hoverRoute === 'window-message'` 且 `systemPointerMoved === false`；宿主光标与前台窗口标识前后相同（只记布尔值，不记原值）；不使用 `app.activate()`、`useSystemInput:true` 或系统键盘 |
| S-05 | 关闭 MCP client，建立新的合法 client 并调用 `cua_run_code` | 新客户端连接成功并返回结果；这是干净关闭后的重连，不等于传输中断恢复或 DSH manager 自动重连 |
| S-06 | 连续两次向 MCP endpoint 发带无效 token 的请求，再用合法 client 连接并调用 | 两次无效请求被拒绝（401）；合法 client 仍可连接和调用；这是错误凭据拒绝，不等于传输中断重连 |
| S-07 | 保持当前合法 client 空闲至少配置的 `idle-ms`（实测记录默认 60000），再调用 `cua_run_code` | 等待时间达到设定值；后续调用成功 |
| S-08 | 关闭 client，调用 `begin('restart')`，用新 run 的地址/token 重新连接并调用 | ready；runId 改变；新的 MCP 会话和 `cua_run_code` 成功 |
| S-09 | 主进程在 `try/finally` 中持命名管道锁，另起独立 Node 进程，用同一 stateDir 调用一次会失败的 controller `begin('stop')` | 子进程得到 `BUSY_OTHER_HOST`；主进程状态仍 ready、沙盒仍列在 running；无论子进程或后续步骤是否失败，内层 finally 先释放这把锁再进入整体清理；子进程分支不执行父进程的 finally、不清理 stateDir、不停止其他资源 |
| S-10 | 关闭最后一个 MCP client；`begin('stop')`；再 `begin('clean')`；最后检查列表和文件 | stop 后 ID 不在运行列表；clean 删除 current.json 与 runs；identity.json 保留；停止确认后才删除临时 stateDir |
| S-11 | 脚本内普通异常/拒绝（非强杀） | 有界清理后退出码非零，不打印真实 ID/IP/token/URL/用户路径。清理顺序见下 |
| S-12 | 负向运行：`--fail-after file` 在 S-03 后抛出受控失败 | 非零退出；清理确认自己的沙盒已停、临时 stateDir 被删除、输出不含成功结论；清理未确认时按 S-11 保留状态并报告 `CLEANUP_UNCONFIRMED` |
| S-13 | 本地清理自检：`--self-test-cleanup` 用内存替身驱动清理例程 | 停止确认→调用 clean 并删除临时目录；停止未确认或列表抛错→不调用 clean、不删临时目录、报告 `CLEANUP_UNCONFIRMED`；不启动真实沙盒 |

清理顺序固定为：关闭 MCP client → 如果 S-09 曾持有手动锁则先释放（并在 S-09 的内层 finally 再保证一次）→ 若自己的沙盒仍在运行列表，调用有界 `begin('stop')` 并重新读取列表 → 确认自己的 ID 不存在后调用 `begin('clean')` 并删除临时 stateDir。若停止抛错、列表读取失败或仍看见自己的 ID，则**保留临时 stateDir**、不调用 clean、输出通用 `CLEANUP_UNCONFIRMED` 并以非零退出。强杀、崩溃或断电不保证执行清理；它们不在本步自动清理承诺内。

脚本的失败输出只允许包含步骤编号、错误码或通用错误名称；不得输出原始异常全文。真实沙盒记录的“环境”不得包含本机用户名、UUID、IP、token 或会话 ID。

### 状态与时序

控制器持久 `status` 只有 `stopped`、`starting`、`ready`、`failed`；`restarting` 只是 `operation.action`。一次 restart 的持久状态路径是 `ready → stopped → starting → ready`，clean 删除 `current.json`，没有持久 `cleaned` 状态。临时状态只在脚本进程中存在；当前 DSH controller 的主 state 不在读取或写入范围。

```mermaid
sequenceDiagram
    actor Runner as DFX smoke runner
    participant C as SandboxController
    participant W as Windows Sandbox + worker
    participant M as MCP client
    participant H as Host workspace
    participant P as 第二个 Node 进程

    Runner->>C: begin('start')（临时 stateDir）
    C->>W: wsb start / share / worker
    W-->>C: health OK
    C-->>Runner: ready
    Runner->>M: connect(token)
    M->>W: tools/list
    Runner->>M: cua_run_code（文件 + CLI + 窗口）
    M-->>H: 写入共享 workspace
    Runner->>H: 读回并比对
    Runner->>M: close → connect → call
    Runner->>M: 无效 token ×2 → valid connect
    Runner->>M: idle → call
    Runner->>C: begin('restart')
    Runner->>M: 新 run 重连并调用
    Runner->>C: acquireLock('smoke')（内层 try/finally 释放）
    Runner->>P: 同 stateDir，begin('stop')
    P-->>Runner: BUSY_OTHER_HOST
    Runner->>C: releaseLock
    Runner->>M: close
    Runner->>C: begin('stop') → 确认不在列表 → begin('clean')
    Runner->>Runner: finally：确认后清理临时目录
```

```mermaid
sequenceDiagram
    participant T as node:test
    participant C as SandboxController
    participant S as saveState
    T->>C: begin('start')
    C->>S: 保存 starting（成功）
    C->>C: prepareRuntime / cleanup 失败
    C->>S: 保存 failed（抛错）
    S-->>C: disk full
    C-->>T: START_STATE_FAILED
    T->>C: readState / operation / lock
    C-->>T: starting 仍在；operation=null；锁已释放
```

## DFX 设计

### 受影响维度与当前证据

| 维度 | 是否受影响 | 影响说明 | 当前证据，或不涉及原因 |
|---|---|---|---|
| 可测试性 | 是 | 增加失败注入测试与一个真实环境冒烟入口 | 当前 24 项测试全通过，但 DFX-01 审计列出保存失败、等待超时、非 owner、token 缺失等缺口 |
| 可靠性/可恢复性 | 是（证据，不是行为） | 直接验证失败清理、取消、恢复和互斥；不改恢复逻辑 | `tests/sandbox.test.js`、`tests/host-lifecycle.test.js` 与 DFX-01 审计的 R/F 项 |
| 可观测性/可诊断性 | 是（证据） | 冒烟只输出脱敏断言结果并记录真实验证 | DFX-01 审计 O 项与 `docs/08-dfx-real-sandbox.md` 的待填记录 |
| 兼容性 | 是（受控本次环境） | 复验当前 Windows Sandbox 环境的 worker 与窗口操作 | 当前环境有 Windows 11 26300、Node 26.15、runtime manifest；`network: firewall` 等不测试 |
| 可维护性 | 是 | 新测试复用既有 fixture；新增手动脚本和文档入口 | 现有 `tests` 两份与 `spikes/bridge-smoke` 的 MCP 客户端脚本；无 CI |
| 安全与可运维性 | 是 | 临时 stateDir、清理、输出脱敏和跨进程互斥 | `test` fixture 用系统临时目录；DFX-01 已披露 `out` 可写与日志风险 |

### 判断、状态与验证证据

| 编号 | 具体判断（含声明范围） | 状态 | 证据位置或缺口 |
|---|---|---|---|
| D-01 | DFX-01 审计把 C-01、C-02 列为第一优先级；本设计只分片执行 C-01a、C-02a，C-01b/C-02b 未关闭 | 已验证 | `docs/archive/07-dfx-audit-full.md` 的 T/R/F/S 项目与候选段；本设计的候选表 |
| D-02 | 本步新增的 G-01–G-12 断言通过、全量测试计数为实际运行值 | 已验证 | `npm test --prefix plugin` 36/36；`docs/archive/07-dfx-audit-full.md` T-01 与 DFX-02 本地复核记录；`docs/08-dfx-real-sandbox.md` 验收表 |
| D-03 | 真实环境冒烟 S-01–S-10、S-12 与本地清理自检 S-13 在受控临时 stateDir 通过并完成清理 | 已验证 | `docs/08-dfx-real-sandbox.md` 的环境、正向、负向和自检实际记录 |
| D-04 | 不修改 `plugin/`、`host/`、`worker/` 或产品状态格式 | 已验证 | DFX-02 基线摘要与 32 条哈希在主 Agent 验收时复算一致；文件集合只含允许变更 |
| D-05 | 冒烟可重复使用，不依赖任何真实 UUID、IP、token 或私有路径写进文件 | 已验证 | 脚本路径/输出守卫、主 Agent 实际运行输出与文档敏感模式扫描 |
| D-06 | `network: firewall`、超过 30 分钟空闲、真实两 DSH Host UI 并发、PID 复用、跨环境矩阵仍不作为本步通过项，由 C-01b/C-02b/C-06 等保留 | 已验证 | 非目标；DFX-01 审计与 README 已保留 |

### 故障模式表

| 编号 | 故障模式 | 触发条件 | 用户/Agent 可见表现 | 检测方式 | 恢复/隔离与回滚 | 验证证据或缺口 |
|---|---|---|---|---|---|---|
| X-01 | 冒烟在启动中途出现普通异常，脚本退出后留下沙盒或临时状态 | 启动/断言/连接抛错或拒绝，未进入 S-10 | 脚本失败；可能留下 Windows Sandbox 与临时 stateDir | 顶层 try/finally 与退出码；`wsb list` 检查 | 关闭 client → 释放手动锁 → 停止并确认自己的 ID 不在列表 → clean 后删除临时目录；未确认时保留状态并报 `CLEANUP_UNCONFIRMED` | 未验证：S-11、S-12 和主 Agent 实际运行验收；强杀/崩溃不在保证范围 |
| X-02 | 冒烟误用默认 DSH stateDir | 脚本没传独立 stateDir 或传递错误 | 会影响正在使用的插件状态/沙盒 | 代码检查：stateDir 来自 `mkdtemp`，所有 controller 路径均在该目录；不读取默认 state | 显式传入临时 stateDir 和路径守卫；不读取、写入或哈希默认目录 | 未验证：脚本实现与主 Agent 检查 |
| X-03 | 输出或记录泄漏 UUID/IP/token/会话/路径 | 打印异常原文、原始 state 或 URL | 脱敏检查失败 | 脚本 output allowlist、未捕获输出扫描、对 `docs/08-dfx-real-sandbox.md` 敏感模式扫描 | 仅输出步骤编号/布尔/耗时；失败只输出错误名称或 code | 未验证：敏感扫描是验收项 |
| X-04 | 本地替身测试给出虚假保证 | stub 绕过了实际执行导致断言不覆盖目标 | 测试误报通过 | 逐条断言状态、错误码、调用记录与文件结果；不得只断言不报错 | 失败后回到设计；测试只证明替身注入路径，不冒充真实环境 | 已验证（设计约束）：G-01–G-12 明确断言 |
| X-05 | 真实冒烟失败被当成成功记录 | 断言失败/清理失败/跳过某步 | 记录谎称通过 | 退出码非零，记录必须写实际结果和失败步骤 | 不写通过；修复需重新检视与复跑，未验证项保留 | 未验证：主 Agent 实际运行并按原样记录 |
| X-06 | 清理未确认却删除临时 stateDir | 停止失败、列表读取失败或停止后 ID 仍在 | 沙盒可能仍在而身份记录被删 | S-13 清理自检与 S-12 负向运行；退出码和通用错误标记 | 不调用 clean、不删除目录、报告 `CLEANUP_UNCONFIRMED` 并保留状态供恢复 | 未验证：脚本实现与 S-13 执行 |
| X-07 | 进程强杀、崩溃或断电时不执行 finally | 脚本/Node 被外部终止 | 可能留下沙盒和临时状态 | 无法由该脚本自动检测 | 不声称自动保证；需要按 Windows Sandbox 列表和临时目录人工恢复 | 未验证：明确边界，不是本步通过项 |

### 剩余缺口与候选

以下状态已按 DFX-02 主 Agent 验收更新。C-01a、C-02a 完成；C-01b、C-02b 是原 C-01/C-02 仍未覆盖的范围，保留为未开始候选。C-03–C-08 沿用 DFX-01 审计，不进入本步。

| 编号 | 维度 | 证据或风险 | 建议范围 | 进入条件 | 完成证据 | 优先级档位及理由 | 状态 |
|---|---|---|---|---|---|---|---|
| C-01a | 可测试性、可靠性/可恢复性 | DFX-01 的 T-03、R-02、R-04、R-05、R-06、S-05、S-09 等仍有本地可重复缺口 | 本设计的 G-01–G-12：保存/清理失败、超时、取消、非 owner、不健康替换、recover、缺 token | 本设计获批并建立 DFX-02 基线 | `npm test` 实际输出与经复核的断言；审计相应行更新 | 第一档：把未验证分支变为可重复信号 | 已完成（DFX-02，主 Agent 验收通过） |
| C-01b | 可测试性、可靠性/可恢复性 | C-01 尚有并行 `BUSY`、`closeConnectProcess` 超时终止、`mcpManager.list()` 抛错、PID 复用等未覆盖范围 | 为剩余分支规定可控注入，不改变产品行为；先选择高风险项 | C-01a 完成，并对每项写预期状态/错误/清理语义 | 对应测试名、实际运行与未覆盖说明 | 第一档：仍属于可重复验证缺口 | 未开始 |
| C-02a | 可测试性、可靠性/可恢复性、兼容性 | 当前插件窗口操作、宿主输入隔离和可重复真实冒烟缺少新证据 | 本设计的 S-01–S-13：单 controller 的真实 start/MCP/文件/CLI/UI/重连/1 分钟空闲/重启/锁竞争/清理及负向清理 | 设计获批、实现通过代码检视、环境可用 | `docs/08-dfx-real-sandbox.md` 的脱敏实际记录与清理结果 | 第一档：先取得真实环境信号并固定步骤 | 已完成（DFX-02，主 Agent 验收通过） |
| C-02b | 可测试性、可靠性/可恢复性、兼容性 | 超过 30 分钟空闲、真实两个 DSH UI Host 并发、传输中断后的 manager 重连/重复失败、Host 崩溃重启认领仍未验证 | 按真实部署需要设计长时、双 Host 和中断恢复演练 | 有明确需要、独立环境和批准的安全/数据方案 | 带日期和环境的脱敏记录、每项实际结果 | 第一档：补齐 C-02 的剩余高风险范围 | 未开始 |
| C-03 | 可观测性/可诊断性 | 字段来源难区分、无诊断包 | 见 DFX-01 审计 C-03 | 同审计 | 同审计 | 第二档：降低排障成本 | 未开始 |
| C-04 | 可观测性/可诊断性、安全与可运维性 | 无日志保留/轮转与整体 PII 策略 | 见 DFX-01 审计 C-04 | 同审计 | 同审计 | 第二档：处理持续累积风险 | 未开始 |
| C-05 | 安全与可运维性 | guest 可写整个 `out` | 见 DFX-01 审计 C-05 | 同审计 | 同审计 | 第二档：需更强隔离需求 | 未开始 |
| C-06 | 兼容性 | 无跨环境/版本矩阵 | 见 DFX-01 审计 C-06 | 同审计 | 同审计 | 第三档：扩大覆盖 | 未开始 |
| C-07 | 可维护性 | 大单文件与内部替换成本 | 见 DFX-01 审计 C-07 | 同审计 | 同审计 | 第三档：长期维护 | 未开始 |
| C-08 | 可维护性、可测试性 | 类型检查、lint、CI 缺失 | 见 DFX-01 审计 C-08 | 同审计 | 同审计 | 第三档：防回归 | 未开始 |

本表只确定本轮做 C-01a、C-02a；C-01b、C-02b 不以“已检查”或其他措辞暗含完成。若主 Agent 真机运行发现新缺口，保留在记录和审计中，不擅自扩大本轮修复范围。

## 实现边界

- DFX-02 自设计冻结起的文档/测试变更范围：`tests/sandbox.test.js`、`tests/host-lifecycle.test.js`、`spikes/bridge-smoke/dfx-smoke.mjs`、`docs/08-dfx-real-sandbox.md`、`docs/archive/07-dfx-audit-full.md`、`docs/archive/plans/dfx-gate.md`、`README.md`、`docs/03-architecture.md`、`docs/archive/design/dfx-02-evidence.md`。
- 主 Agent 负责 `docs/archive/design/dfx-02-evidence.md`、计划状态、基线摘要和最终验收记录；开发 Agent 负责测试、冒烟脚本与其余文档。
- `docs/archive/design/dfx-02-baseline.sha256` 已由主 Agent 在实现前创建并冻结，不属于任何后续允许修改路径；其摘要单独记录并在验收时复算。
- 保护目录与基线：除上述允许路径外，DFX-02 实施前冻结的 `docs/archive/design/dfx-02-baseline.sha256` 必须保持一致；不得修改 `plugin/`、`host/`、`worker/`、DFX-01 的设计/基线或历史验证记录。基线文件本身不属于开发可改路径。
- 检查与限制：开发/检视不启动真实 Sandbox；本地仅运行 `node --check` 与 `npm test --prefix plugin`。真实 Windows Sandbox 运行由主 Agent 在代码检视通过后执行，只用临时 stateDir。
- 发现设计或源码事实错误时报告给主 Agent，不扩大范围或改写历史记录。

`docs/archive/design/dfx-02-baseline.sha256` 现有 32 条记录，冻结摘要为 `676BF9CB28C50D7C666275FEBE64C4EAE4BA60C981EDE3A9DB2CFBC6BD7F6A17`。它覆盖所有允许路径之外的受保护自有文件（`.gitignore`、`docs/` 其余文档、`plugin/`、`host/`、`worker/`、`tests/` 的未改文件，以及 `spikes/bridge-smoke` 的既有脚本和包清单）。验收复算摘要与每条哈希，并检查自有文件集合只比基线多出新允许文件。

## 可执行的验收标准

| 编号 | 验收声明 | 可执行检查（命令或动作） | 预期结果与证据 |
|---|---|---|---|
| A-01 | C-01a 新测试覆盖 G-01–G-12 各项并通过，旧 24 项不回退 | `npm test --prefix plugin`；逐项查看新测试名与断言 | 实际 pass/fail 输出；新测试数量、名称、失败路径断言可见 |
| A-02 | 产品代码及非允许文件未改 | 复算 DFX-02 基线 32 条哈希，核对自有文件集合与允许路径 | 所有基线一致；无清单外新增；`plugin/`、`host/`、`worker/` 哈希不变 |
| A-03 | C-02a 真实冒烟在受控临时 stateDir 执行 S-01–S-10；`runtimeReady()` 在 start 前为 true，未调用 prepare | 主 Agent 运行 `node spikes/bridge-smoke/dfx-smoke.mjs --idle-ms 60000` | 退出码 0；脚本输出不含敏感值；停止已确认、该脚本的沙盒不在 `wsb list`；脚本显式使用临时 stateDir 且路径守卫通过 |
| A-04 | 负向与清理自检：S-12 普通异常清理、S-13 未确认分支 | 主 Agent 运行 `node ... --fail-after file` 与 `node ... --self-test-cleanup`；并核对 `wsb list` | 负向运行非零退出、自身沙盒已确认停止且临时目录删除；自检中未确认分支不删目录、不 clean、报 `CLEANUP_UNCONFIRMED`；不把成功路径当负向证据 |
| A-05 | 冒烟记录有环境、步骤、实际结果与限制，不冒充未执行项 | 阅读 `docs/08-dfx-real-sandbox.md`；对比命令输出、耗时和清理检查 | 结果已由主 Agent 填写；未执行项保持未验证；无敏感值 |
| A-06 | 审计、README、架构文档计数和状态同步；C-01b/C-02b、C-03–C-08 仍未开始 | 交叉检查 `docs/archive/07-dfx-audit-full.md`、`README.md`、`docs/03-architecture.md`、计划 | 计数=实际测试数；C-01a/C-02a 仅在有证据后更新；C-01/C-02 整体不标为完成；未验证声明保留 |
| A-07 | 文档入口、链接和脱敏约束满足 | 相对链接检查、敏感模式扫描、审阅 diff | 断链 0；无用户名/UUID/IP/token/会话/私有路径；文档当前状态准确 |
| A-08 | 代码检视通过后有主 Agent 验收；设计评审阻断项关闭有记录 | 阅读设计评审/代码检视/计划中的记录 | 有结论、阻断项与关闭证据，且未执行项明确保留 |

## 风险与取舍

- **真实环境依赖**：Windows Sandbox 启动和 UIA/屏幕键盘受当前机器状态影响。失败必须在记录中如实写明；不能用本地替身代替真实通过证据。
- **时间成本**：默认 60 秒空闲等待加真实启动可能耗时数分钟；完整正向冒烟只在主 Agent 验收运行一次，另有负向运行和一次无沙盒清理自检，不进入 `npm test`。
- **脚本位于 `spikes/`**：它是受控手动验证工具，不属于插件运行时/包内容，也没有 CI 接入；应在 README 和记录中明确入口，避免被误认为产品能力。
- **UI 探测范围**：只验证 UIA、截图和窗口消息路线；不测试 `app.activate()`、`useSystemInput:true` 或 `typeText`/`paste`/`scroll`，也不改变既有未验证状态。
- **安全**：不把真实标识写进文档或终端；脚本输出脱敏，记录只写结论与量值。冒烟使用临时 stateDir，不覆盖当前 DSH state。
- **范围控制**：审计 C-03–C-08 与其它已知未验证项不因本步通过而消失。

## 评审记录

- 设计评审 Agent：`dfx02-design-reviewer`；结论：APPROVE，无剩余阻断项。
- 已关闭的阻断项：C-01a/C-02a 分片与候选表、`runtimeReady()` 前置检查、有界清理与未确认保留、负向运行与清理自检、移除默认 stateDir 哈希、G-12 的 `load-failed`、S-04 的 `mouseMove` 窗口消息断言、持久状态路径；同时采纳重连措辞降级与锁/子进程清理限制。
- 实现 Agent：`dfx02-developer`；新增 G-01–G-12 测试、`dfx-smoke.mjs` 与 `docs/08-dfx-real-sandbox.md`，更新审计、README 和架构入口；只改允许路径。
- 代码检视 Agent：`dfx02-code-reviewer`；多轮检视后 PASS，无剩余阻断。关掉的问题包括 G-04 等测试的 8123 端口耦合、G-05 最后错误断言、client 关闭失败时的清理重试，以及首次真机 S-04 的屏幕键盘启动方式。
- 主 Agent 验收（2026-12-18）：`npm test --prefix plugin` 36/36；四个 JS `node --check` 通过；DFX-02 基线 32/32 一致；`--self-test-cleanup` 7 个场景通过；真实正向退出 0（S-01–S-10 全过，总耗时 281766 ms）、受控负向退出 1 且清理确认成功、`wsb list` 回归为空且无临时目录。第一次真机 S-04 `OSK_WINDOW_MISSING` 失败、修正与复跑保留在 docs/08-dfx-real-sandbox.md。默认 state 未被脚本使用。未运行超过 30 分钟空闲、双真实 UI Host 等范围。
