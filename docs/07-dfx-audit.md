# DFX 当前状态摘要

日期：2026-12-18（Asia/Shanghai）
范围：`@yinhaox/dsh-cua-sandbox` 当前实现。本文是活跃入口；2026-12-17 的 DFX-01 原审计与 DFX-02 更新全文保留在 [归档完整审计](archive/07-dfx-audit-full.md)。状态词只作用于每条判断；单次实测只代表所记录的环境、步骤与日期。

当前证据：[tests/sandbox.test.js](../tests/sandbox.test.js) 与 [tests/host-lifecycle.test.js](../tests/host-lifecycle.test.js)（36 项自动化测试：29 + 7，含 G-01–G-12 本地故障注入）；[08-dfx-real-sandbox.md](08-dfx-real-sandbox.md)（DFX-02 C-02a 受控单 controller 真机冒烟、受控负向运行与清理自检）；[归档完整审计](archive/07-dfx-audit-full.md)（逐项证据、故障模式与历史复核记录）。[Windows CI](../.github/workflows/ci.yml) 已在 GitHub Actions 实际运行成功（main 和发布标签，详见 [REL-01 计划](plans/release-01.md)），覆盖现有 36 项测试、语法检查、包身份检查和 npm pack 检查；它不覆盖真实 Windows Sandbox。真机结果不构成长期或双 Host 保证。

## 六个维度

| 维度 | 当前结论与适用范围 | 主要证据 |
|---|---|---|
| 可测试性 | 本地 `npm test --prefix plugin` 36/36 通过，覆盖锁互斥、恢复竞争、失败清理、超时/取消、状态保存失败、非 owner、不健康 ready 替换、MCP 代际与缺 token（G-01–G-12）；C-02a 的单 controller 真机正向、受控负向与清理自检通过（S-01–S-13）。尚无可重复的真实环境故障注入、重复失败重连、>30 分钟空闲。[Windows CI](../.github/workflows/ci.yml) 已实际成功运行现有 36 项测试、语法检查、包身份检查和 npm pack 检查，但不覆盖真实 Windows Sandbox。 | [tests/](../tests/)（[sandbox](../tests/sandbox.test.js)、[host-lifecycle](../tests/host-lifecycle.test.js)）、[08](08-dfx-real-sandbox.md)、完整审计 T-01–T-07 |
| 可靠性/可恢复性 | 命名管道锁、单一 operation slot、幂等 start、锁内 recover、失败清理、超时终止、runtime 版本校验有实现和本地测试；C-02a 覆盖单 controller 的 start/MCP/restart/锁竞争/clean、一次 60 秒空闲与清理自检。真实双 DSH Host、真实 Host 重启认领、PID 复用、真实 wsb 进程树/清理故障和 >30 分钟空闲未验证；部分路径见下表。 | tests/、08、完整审计 R 项 |
| 可观测性/可诊断性 | 持久 `status`/`phase`/`error`/`cleanupError`、`inspect()` 派生字段与 Host `mcp` 状态有源码或测试证据；UI 不单独显示 `cleanupError` 或 `stateError`。没有诊断包、日志保留/轮转或整体 PII 清理策略（C-03、C-04 未开始）。 | 完整审计 O-01–O-08、C-03/C-04 |
| 兼容性 | 文档列出 Windows 11 24H2+ 前提与固定版本环境。C-02a 在 Windows 11 Pro build 26300、Node v26.15.0、DSH 0.3.0-rc.3、supergateway 4.5.0 下单次验证了 `getAccessibilityTree`、`getScreenshot`、窗口消息 `click`/`mouseMove` 与宿主光标/前台不变；`network: firewall`、`invoke`、`setValue`、`app.activate()`、系统输入、深色主题/390px 与跨环境矩阵仍未验证（K-03、K-04b、K-05–K-07）。非 Windows 不适用（K-08）。 | 08、README、完整审计 K 项 |
| 可维护性 | Host、`SandboxController`、Client 分文件；配置有范围校验；运行时清单有 `schemaVersion` 与版本匹配；文档给出当前状态和限制。[Windows CI](../.github/workflows/ci.yml) 已实际成功运行现有 36 项测试、语法检查、包身份检查和 npm pack 检查；不覆盖真实 Windows Sandbox，仍没有 typecheck/lint。两个较大单文件模块，测试依赖替换内部方法（C-07、C-08 未开始）。 | [Windows CI](../.github/workflows/ci.yml)、完整审计 M-01–M-06 |
| 安全与可运维性 | 路径/workspace 校验、受管目录 share、owner 限制、per-run token 不进 `current.json` 或模型摘要、`safeErrorText()` 截断与 Bearer 替换、路由 `auth: required` 有源码或测试；整个 run `out` 对 guest 可写，`workspace` 不是更小权限边界；日志可能含路径、应用标题与账号名，无保留/轮转或整体 PII 策略（C-04、C-05 未开始）；clean 的一个断言缺口见 S-09。 | 完整审计 S 项、C-04/C-05 |

## 保留的状态与限制

下表逐项保留完整审计中所有“部分验证/未验证/不适用”的判断。未列出的 T/R/O/K/M/S 条目与 F-07、F-10 在其原日期、原范围内仍为“已验证”；逐项范围与证据只在[完整审计](archive/07-dfx-audit-full.md)中展开，状态不向范围外推。

| 编号 | 状态 | 声明范围与限制 |
|---|---|---|
| T-07 | 未验证 | 真实 Windows Sandbox 上的故障注入、重复失败重连与 >30 分钟空闲可由同一套自动化测试重复验证：当前自动化只用临时目录/替身，C-02a 只是一次受控手动冒烟，不含这些覆盖。 |
| R-02 | 部分验证 | 单一 operation slot、失败清理覆盖、shutdown 等待/取消、clean 后不重建状态、等待已接纳 recover 有测试；并行 `BUSY` 拒绝与 restart/recover 的 abort 结果只有源码（C-01b）；真实 DSH 插件卸载/退出未实测。 |
| R-03 | 部分验证 | ready/list/token/healthz 时复用同 run 有单测和 2026-12-17 实机记录；G-09 覆盖替身 `healthy()` 变 false 后的替换；真实异常健康检查与长时间空闲未测。 |
| R-06 | 部分验证 | 直接子进程超时、waitFor 超时/取消、shutdown 取消在途 start 有测试；孤儿孙进程只验证不阻塞结算，测试由 after 钩子清理它，未证明产品终止了它；真实 `wsb` 进程树与 `closeConnectProcess` 超时终止未测（C-01b、C-02b）。 |
| R-08 | 未验证 | 真实两个 DSH Host 并发生命周期、>30 分钟空闲、多次失败重连、真实 Host 重启后的 recover 认领都没有直接证据；C-02a 单 controller 60 秒空闲与第二个独立 Node controller 锁竞争不等于这些场景（C-02b）。 |
| R-09 | 未验证 | owner 存活判定不受 PID 复用影响、遗留已退出 owner 一定被识别，没有直接证据；现有实现用 `pidAlive` + `ownerInstanceId`，记录指出极端 PID 复用可能把遗留 owner 误判为活着的另一 Host（C-01）。 |
| S-09 | 部分验证 | 未运行时 clean 删除 `runs/`、`current.json`、`prepare-runtime.log` 并保留 `identity.json`、运行中拒绝 clean（G-08）有测试；C-02a S-10 真机确认 current.json/runs 删除且 identity 保留，但 `prepare-runtime.log` 与“不运行时不重建状态”未在该次真机单独断言（C-01b）。 |
| K-03 | 未验证 | `network: firewall` 在真实 Windows Sandbox 中可用：配置校验与命令路径存在，只实测默认 `on`（C-06）。 |
| K-04b | 未验证 | 当前插件在真实 guest 中执行 UIA `invoke`：C-02a 只做 `getAccessibilityTree`、`getScreenshot`、`click`、`mouseMove`，未调用 `invoke`；旧脚本阶段记录不能外推（C-02b、C-06）。 |
| K-05 | 未验证 | 当前插件真实 guest 中 `app.activate()`、`useSystemInput:true`、`typeText`、`paste`、`scroll` 可用：C-02a 明确不含这些路径；`blockSystemInput:false` 只是配置，旧阶段 `FOREGROUND_DENIED` 也只是历史背景（C-06）。 |
| K-06 | 未验证 | 真实深色主题与精确 390 CSS px 宽度：只检查过 Chrome 缩放下的 `<720px` 单列布局，没有深色截图或 390px 记录（C-06）。 |
| K-07 | 未验证 | 跨环境/多版本兼容矩阵或自动环境探测结论：只有 `runtimeReady()` 版本检查、`wsbPath` 配置与文档化前提，没有矩阵或探测结论（C-06）。 |
| K-08 | 不适用 | 非 Windows 平台运行本插件：插件依赖 Windows Sandbox，前提是 Windows 11 24H2+，不声明非 Windows 兼容性。 |

### 故障模式（部分验证）

| 编号 | 状态 | 声明范围与限制 |
|---|---|---|
| F-01 | 部分验证 | 锁竞争/并发：两 controller 互斥与坏锁 JSON 单测、C-02a S-09 第二独立 Node controller 实测 `BUSY_OTHER_HOST` 且状态/列表不变；真实两个 DSH Host 现场未验证（C-02b）。 |
| F-02 | 部分验证 | 启动失败：G-02/G-03 与启动失败路径有单测；真实环境未做系统故障注入，只记录一次 BOM 准备故障并修正。 |
| F-03 | 部分验证 | 清理未确认：G-04 覆盖清理与失败状态保存同时失败后的 `START_CLEANUP_FAILED` 与保留 starting；真实 `wsb stop` 故障未验证（C-02b）。 |
| F-04 | 部分验证 | 超时/取消/孤立进程：直接子进程死亡、waitFor 超时/取消、shutdown 取消在途 start 有测试；孤儿孙进程只验证不阻塞、未证明产品终止它；真实 wsb 进程树、`closeConnectProcess` 超时终止、restart/recover 取消结果未直接测试（C-01b、C-02b）。 |
| F-05 | 部分验证 | MCP 连接/重连/旧代际：Host 交错/重连/旧代际测试与 G-12 缺 token 的 load-failed 通过；真实多次失败重连未验证（C-02b），`mcpManager.list()` 抛错分支未验证（C-01b）。 |
| F-06 | 部分验证 | 状态损坏：无效 JSON 与 clean 单测、历史一次页面损坏状态清理记录；`STATE_INVALID` 版本不匹配分支只有源码；磁盘写读错误未验证。 |
| F-08 | 部分验证 | 卸载/退出在途：shutdown、recover、卸载等待与 G-11 shutdown 取消在途 start 并最终 stopped 有测试；真实 DSH 退出/崩溃与真实 Host 重启认领无记录（C-02b）。 |
| F-09 | 部分验证 | wsb CLI 不可用/list 失败：错误码与 UI 字段有源码/单测覆盖；真实缺少 CLI 的执行记录未验证。 |
| F-11 | 部分验证 | 状态保存失败：G-02/G-03/G-04 通过替身抛错验证 `START_FAILED`/`START_STATE_FAILED`/`START_CLEANUP_FAILED`；真实磁盘满/权限/rename 故障未实测（C-02b）。 |

## 候选状态

C-01 与 C-02 整体均未完成：C-01a、C-02a 已完成（DFX-02），C-01b、C-02b 与 C-03–C-08 未开始。

| 编号 | 状态 | 范围 |
|---|---|---|
| C-01a | 已完成（DFX-02） | 可测试性、可靠性/可恢复性：G-01–G-12 本地故障注入，36/36 通过 |
| C-01b | 未开始 | 可测试性、可靠性/可恢复性：并行 `BUSY`、`closeConnectProcess` 超时、`mcpManager.list()` 抛错、PID 复用等剩余分支 |
| C-02a | 已完成（DFX-02） | 可测试性、可靠性/可恢复性、兼容性：单 controller 真实冒烟 S-01–S-13 |
| C-02b | 未开始 | 可测试性、可靠性/可恢复性、兼容性：>30 分钟空闲、真实两个 DSH UI Host 并发、manager 重连、Host 重启认领 |
| C-03 | 未开始 | 可观测性/可诊断性：诊断字段与错误展示的可区分性 |
| C-04 | 未开始 | 可观测性/可诊断性、安全与可运维性：日志保留、轮转与整体 PII 处理策略 |
| C-05 | 未开始 | 安全与可运维性：guest 可写整个 `out`，收敛到更小范围 |
| C-06 | 未开始 | 兼容性：跨 Windows/Node/DSH/supergateway 的环境与版本矩阵 |
| C-07 | 未开始 | 可维护性：拆分较大的单文件模块 |
| C-08 | 未开始 | 可维护性、可测试性：类型检查、lint 与完整静态门禁；REL-01 只建立基础 Windows CI（现有 36 项测试、语法检查、包身份检查和 npm pack 检查），其余范围仍未开始 |

完整逐项审计（含全部 T/R/O/K/M/S 条目、F-01–F-11 的范围、候选定义与历史复核记录）见 [归档完整审计](archive/07-dfx-audit-full.md)。
