# DFX-01 当前实现审计

日期：2026-12-17（Asia/Shanghai）
基线：`docs/archive/design/dfx-01-baseline.sha256`，23 条路径；基线文件 SHA-256 为 `DFB11D8EB82452F724CEB42E2866D677D75E1CC7DE7B19B7E2065973894DBD02`。

本审计按批准的 [DFX-01 设计](design/dfx-gate.md) 和 [DFX 计划](plans/dfx-gate.md) 记录 `@local/dsh-cua-sandbox` 当前实现的 DFX 状态。它不是安全审计、性能基准或正式 DFMEA；只记录可核对的现有证据、缺口和尚未开始的候选。DFX-01 初版审计没有启动 Windows Sandbox 或联网；DFX-02 另按批准设计执行了一次受控单 controller 真实冒烟，脱敏结果见 [docs/08-dfx-real-sandbox.md](../08-dfx-real-sandbox.md)。

> DFX-02 验收后更新（2026-12-18，依据 [DFX-02 设计](design/dfx-02-evidence.md) 和 [实测记录](../08-dfx-real-sandbox.md)）：C-01a 的 G-01–G-12 自动化测试通过（36/36），代码检视 PASS 并经主 Agent 验收；C-02a 的受控真实冒烟（正向、受控负向、清理自检和独立复核）通过。C-01b、C-02b 与 C-03–C-08 保持未开始；C-01、C-02 整体未完成，候选表单独记录。DFX-01 时的原始 24 项记录保留在文末“本次本地复核记录”，当前计数与受影响条目按 DFX-02 证据更新。

## 证据范围与判断规则

- 证据范围是当前工作树中的 `plugin/`（含 `plugin/docs/DETAIL.md`、`locale/`、`cordis.patch.yml`、`icon.svg`）、`host/`、`worker/`、`tests/`、`README.md`、`docs/03-architecture.md`、`docs/archive/06-local-verification.md`、`docs/archive/plans/agent-windows-workspace.md`、`docs/archive/design/step-01-workspace.md`、`docs/archive/design/step-02-entry-discovery.md`，以及条目直接引用的其他项目文档。`references/`、`spikes/`、`runtime/` 不是本插件已实现能力的证据；历史验证记录里的脚本路线也不能当作当前能力。
- 路径相对项目根目录。行号与测试名称对应 2026-12-18 的当前文件；源码、测试或验证记录变化后必须重新对照。单次真实验收只对应记录中的环境和路径，不等于长期保证。
- 状态只写在每条具体判断上，不使用整个维度一个标签。可用词只有 `已验证`、`部分验证`、`未验证`、`不适用`：有直接证据的静态性质或运行时行为记 `已验证`；部分范围有直接测试或实测且未覆盖范围已写明记 `部分验证`；只有实现、设计推断、相邻路径测试或文档自述记 `未验证`；不适用于该能力时记 `不适用` 并写原因。

## 状态字段分层

四个层的字段并不相同，下面的区分是后续判断的前提：

| 层 | 当前字段与边界 | 证据位置 |
|---|---|---|
| 持久状态 `current.json` | 包含 `status`、`phase`、`error`；失败清理未确认时另写 `cleanupError` 并把清理错误拼进 `error`。按状态还会写入 `version`、`sandboxId`、`runId`、`runRoot`、`ownerPid`、`ownerInstanceId`、`ip`、`port`、`memoryMB`、`network`、`startedAt`、`readyAt`、`stoppedAt`、`updatedAt`、`lastRunId` 等。不保存 token，也不保存 `mcp`。 | `plugin/sandbox.js:1075-1094`、`1175-1183`、`1202-1218`、`1243-1261`、`871-881`；`README.md:74`；`docs/03-architecture.md:42-50` |
| `SandboxController.inspect()` 快照 | 返回 `status`、`stateStatus`、`lastError`、`stateError`、`wsbError`、`operation.action`、`operation.phase`、`operation.startedAt` 等，以及 `owner`、`listed`、`wsbAvailable`、`workspace`、`paths` 等。没有独立的顶层 `phase`、`error`、`cleanupError` 或 `mcp`。`status` 会因 listed、operation 等条件不同于 `stateStatus`；`lastError` 取 `stateError` 或持久 `error`；`wsbError` 是读取运行列表失败的文本。 | `plugin/sandbox.js:551-650`（字段 610-649，`lastError` 589，`stateStatus` 614，`stateError` 618，`operation` 619-623，`wsbError` 648） |
| Host `getStatus()` 返回值 | 在 `inspect()` 快照后另加 `serverName`、`controlTool`、`mcpTools`、`mcp`。`mcp` 可含 `state`、`toolCount`、`connectedAt`、`attempt`、`maxAttempts`、`lastError`、`reason`；它来自 `mcpStatus()` 对 `ctx.mcpManager.list()` 与注册状态的读取，不是持久状态，也不在 `inspect()` 里。 | `plugin/index.js:89-116`、`343-352` |
| UI 实际显示 | 显示操作 `operation.phase`、`lastError`（无 notice 时）、`wsbAvailable=false` 时的 `wsbError`、工具状态标签、`mcp.lastError` 和重连按钮。没有独立显示 `cleanupError` 或 `stateError`：`stateError` 经 `inspect.lastError` 间接显示，`cleanupError` 只有拼进持久 `error` 后才经 `lastError` 间接显示。主状态卡（管理操作 `<details>` 之前）还显示 `runtime.ready` 提示与 `otherSandboxes` 数量；`stateRoot` 只在管理操作区显示。 | `plugin/client.js:445-519`、`701-706`、`766-811`、`816`、`864` |

## 版本与环境证据

| 项 | 当前记录 | 证据位置 |
|---|---|---|
| 已记录的验证环境 | Windows 11 专业版 build 26300、DSH 0.3.0-rc.3、Node v26.15.0 | `docs/archive/06-local-verification.md:3` |
| 依赖声明 | DSH 0.3.0-rc.3、`@modelcontextprotocol/client` 2.2.0、supergateway 4.5.0；插件自身零运行时 npm 依赖 | `docs/03-architecture.md:105-110` |
| 运行时清单 | 准备脚本写 `schemaVersion`、`node`、`dsh`、`supergateway`、`helper`；控制器以同一组版本与 `schemaVersion` 判断就绪 | `host/prepare-worker.ps1:80-90`；`plugin/sandbox.js:20-31`、`349-365` |
| 插件包 | `@local/dsh-cua-sandbox` 0.5.0；`engines.dsh` 为 `>=0.3.0-rc.3` | `plugin/package.json:3`、`36-38` |
| 本次审计执行环境 | Node v26.15.0、npm 11.21.3（只影响末尾“本地复核记录”） | 本次审计实际运行 |

## 1. 可测试性

**结论**：自动化测试覆盖多种确定性边界，DFX-02 实现后复跑 36 项全部通过；其中新增的 12 项 G-01–G-12 覆盖错误文本脱敏、状态保存/清理失败、waitFor 超时与取消、非 owner、其他沙盒、运行中 clean、不健康 ready 替换、recover、shutdown 取消在途 start 与 Host 缺 token。真实环境验证仍主要依赖已记录的单次实测，没有 CI；C-02a 在 2026-12-18 的受控单 controller 冒烟中通过主路径、受控负向与清理自检，但不代表长期或双 Host 保证。多数失败路径测试通过替身接管 `wsb`、进程或 MCP manager，不能等同于真实 Windows Sandbox 的对应行为。

**现有控制**：`plugin/package.json:8` 使用 Node 内建 `node:test` 运行 `tests/sandbox.test.js`（29 项）和 `tests/host-lifecycle.test.js`（7 项）；测试使用临时目录、替身 controller 方法、fake Host 与 fake MCP manager，不启动 Windows Sandbox。`README.md:116-130` 给出逐文件 `node --check`、`npm test --prefix plugin`、无沙盒 `--self-test-cleanup` 与手动真机冒烟入口。

**证据位置**：下表的行号与文件；`docs/archive/06-local-verification.md` 的记录；本次实际运行。

**逐项判断**：

| 编号 | 具体判断（含声明范围） | 状态 | 现有控制 | 证据位置 | 缺口 | 后续候选 |
|---|---|---|---|---|---|---|
| T-01 | DFX-02 实现后在本工作树实际执行 `npm test --prefix plugin`，36 项通过、0 失败、退出码 0；范围为 2026-12-17 该主机 Node v26.15.0 与 npm 11.21.3 的这一次执行。 | 已验证 | `plugin/package.json:8` 的 test 脚本用 `node --test` 运行两个测试文件；不启动 Windows Sandbox。 | 本次 DFX-02 运行输出（36 pass、0 fail、exit 0）；`tests/sandbox.test.js` 29 个 `test(`；`tests/host-lifecycle.test.js` 7 个；`README.md:116` | 没有 CI；只代表本机这一次执行，不保证其他环境或其他日期。DFX-01 时的 24 项原始记录保留在文末。 | C-08 |
| T-02 | 命名管道互斥、遗留坏锁 JSON 不影响锁、`recover` 在锁内重读且不覆盖新 ready，有自动化测试断言。 | 已验证 | 测试用临时 `stateDir` 和两个 controller 的真实命名管道监听，并暂停在锁获取点后写入新的 ready 状态。 | `tests/sandbox.test.js:95-113`、`115-173`；`plugin/sandbox.js:713-806`、`1434-1482` | 仅单机和 controller 对象；真实两个 DSH Host 同时操作的现场未验证（`docs/archive/06-local-verification.md:244`、`README.md:94`）。 | C-02b |
| T-03 | 启动失败后的 failed 持久状态、清理未确认时的 cleanupError、损坏状态与 clean、shutdown 等待已接纳 recover 与 clean 后不重建状态、超时子进程、孤儿孙进程占 stdout、runtime manifest 不符，以及状态保存失败（START_FAILED/START_STATE_FAILED/START_CLEANUP_FAILED）、waitFor 超时与已取消信号、shutdown 取消在途 start 等场景有测试断言。 | 已验证 | `node:test` 场景用 stub controller 方法或真实 `runProcess`；断言状态、错误码、进程存活、锁释放或耗时。 | `tests/sandbox.test.js:175-209`、`211-226`、`228-265`、`267-324`、`326-355`、`605-651`、`667`、`699`、`732`、`770`、`967` | 多个场景用 stub；无真实 `wsb` 故障注入；`closeConnectProcess` 超时终止与真实环境的对应故障仍无直接测试。 | C-01b、C-02b |
| T-04 | workspace 发布条件、runId 安全校验、stop/失败后的 run 路径变化、guest out root 共享参数，以及 Host 的 MCP 代际、重连、卸载交错、`modelSummary` 条件和缺 token 的 load-failed，有自动化测试。 | 已验证 | 临时 stateDir 的真实 controller 逻辑加替身 `wsb`；Host 用 fake ctx、fake `mcpManager` 与直接替换 controller 方法。 | `tests/sandbox.test.js:357-651`（重点 357、398、452、478、514、536、570、605）；`tests/host-lifecycle.test.js:92-400`（重点 92、143、198、242、293、369）、`402`（G-12） | Host 测试使用 fake manager；真实 manager 与真实 guest 的时序不被这些测试覆盖。 | C-01b、C-02b |
| T-05 | 2026-12-17 有已记录的真实 Windows Sandbox 验收：Agent 调用 `windows_sandbox start` 等到 MCP connected，下一步 `cua_run_code` 成功；stop 后 clean，状态目录只剩 `identity.json`；损坏的 `current.json` 会让页面显示错误并可清理。范围仅为该次环境与路径。 | 已验证 | 验证记录记录了步骤、观察结果和清理状态；不是自动化测试。 | `docs/archive/06-local-verification.md:212-244`（Agent 启动与连接 220、242；损坏状态 243）、`175-231`（§7）；`docs/archive/plans/agent-windows-workspace.md:40-41` | 真实故障注入、重复失败重连、长时间空转未进入自动测试；单次记录不是长期保证。 | C-02 |
| T-06 | 当前工作树没有 CI 配置，验证依赖本机人工运行 `node --check` 与 `npm test --prefix plugin`。 | 已验证 | 当前根目录没有 `.github/workflows` 或其他 CI 配置；`plugin/package.json` 只有 test 脚本；README 给出人工命令。 | `plugin/package.json:7-9`；`README.md:112-130`；本次工作树文件清单 | 提交或合并没有自动执行；这本身是当前缺口，不是已建立的自动化门禁。 | C-08 |
| T-07 | 真实 Windows Sandbox 上的故障注入、重复失败重连和长时间空转（超过 30 分钟）可以通过同一套自动化测试重复验证。 | 未验证 | 当前自动化测试均为临时目录或替身，不启动真实 Windows Sandbox；C-02a 是单 controller 的受控手动冒烟，已执行一次 60 秒空闲和普通异常清理，但不是故障注入自动化，也不覆盖 30 分钟空闲、重复失败重连或双 Host。 | `README.md:116-130`；`docs/archive/06-local-verification.md:235`、`244`；`README.md:94`；`spikes/bridge-smoke/dfx-smoke.mjs`；`docs/08-dfx-real-sandbox.md` | C-02a 已提供单 controller 的有限真机证据；超过 30 分钟空闲、真实双 Host 与重复失败重连等仍无直接证据。 | C-02b、C-06 |

**计数说明**：`docs/archive/06-local-verification.md:235` 的“14 个测试”是历史中间计数，DFX-01 审计时为 24 项（见文末原始复核记录）；DFX-02 实现后当前 36 项（`sandbox.test.js` 29、`host-lifecycle.test.js` 7），以本次实际运行和 `plugin/package.json:8` 为准，本审计不改写历史验证记录。

**缺口**：真实环境故障注入、双 Host 实测、重复重连、长时间空转与多数故障分支的可重复验证；没有 CI；测试替身与真实 `wsb`/manager 之间的差异未测。

**后续候选**：C-01、C-02、C-08。

## 2. 可靠性/可恢复性

**结论**：命名管道锁、单一 operation slot、幂等 start、锁内 recover、失败清理、超时终止与 runtime 版本校验已有实现和对应测试；其中部分只在单元测试的替身场景成立。真实双 Host 并发生命周期、长时间空闲、多次失败重连以及真实 Host 重启后的认领仍未验证。

**现有控制**：每个状态目录对应一个命名管道监听；`withLock()` 包住状态修改；`beginOperation()` 独占 operation slot；`shutdown()` 等待 tail；超时用 `taskkill /T /F` 与兜底结算；`recoverLocked()` 持锁重读。

**证据位置**：见下表。

**逐项判断**：

| 编号 | 具体判断（含声明范围） | 状态 | 现有控制 | 证据位置 | 缺口 | 后续候选 |
|---|---|---|---|---|---|---|
| R-01 | 同一 `stateDir` 下两个 controller 的互斥由 Windows 命名管道保证；第二个监听者得到 `BUSY_OTHER_HOST`，遗留坏 `operation.lock` JSON 不影响锁，锁在 finally 释放。 | 已验证 | `acquireLock` 监听由状态目录哈希派生的命名管道，`EADDRINUSE` 映射为错误；`operation.lock` 仅作诊断；`releaseLock` 核对 token 后删除记录；`withLock` 在 finally 释放。 | `plugin/sandbox.js:713-806`；`tests/sandbox.test.js:95-113` | 真实两个 DSH Host 进程未实测；锁竞争立即失败，没有排队或等待；测试只覆盖两个 controller。 | C-02 |
| R-02 | 同进程只有一个 operation slot（start、stop、restart、clean、recover 共用），并行调用得 `BUSY`；slot 覆盖失败清理；`shutdown()` 等待已接纳操作，并在关闭时对 start/restart/recover 调用 `abort()`；clean 后 shutdown 不重建状态；shutdown 等待已接纳的 recover。 | 部分验证 | `beginOperation()` 同步占用 `this.operation`，结束时才清空；`tail`；`closed` 与 `currentAbort`；`shutdown()` 等 `tail`。 | `plugin/sandbox.js:1325-1415`、`1374-1391`；`tests/sandbox.test.js:228-265`、`667`、`967`；`tests/host-lifecycle.test.js:143-196` | 测试覆盖 clean 后不重建状态、等待已接纳 recover、插件卸载等待在途 token 读取，以及 shutdown 取消在途 start（G-11：START_FAILED、最终 stopped、operation/currentAbort/锁清空）；并行 `BUSY` 拒绝与 restart/recover 的 abort 结果仍只有源码依据（C-01b）；真实 DSH 插件卸载或退出流程未实测。 | C-01b、C-02b |
| R-03 | `startLocked` 在 `state.status=ready`、`wsb list` 含稳定 ID、token 可读且 `/healthz` 通过时复用同一 run；否则生成新 run 并在需要时停止同 ID 的旧环境。健康状态下的复用与重启有单测和 2026-12-17 的实际记录；`healthy()` 返回 false 后的替换边界有 G-09 单测（替身 healthy 首次 false、之后 true）；真实异常健康检查未实测。 | 部分验证 | `startLocked` 在锁内检查 state、list、token 与 `healthy()`；`healthy()` 3.5 秒超时；`0x8037010F` 时以 40 次、每次 1.5 秒重试等待释放。 | `plugin/sandbox.js:930-947`、`533-544`、`1057-1108`；`tests/sandbox.test.js:570-603`、`884`；`docs/archive/06-local-verification.md:191-196`、`242` | 已有直接证据覆盖健康状态复用/重启与 G-09 不健康替换（替身 healthy）；真实异常健康检查与长时间空闲未测。 | C-02b、C-06 |
| R-04 | `recover()` 在取得跨进程锁后重读 state 与 `wsb list`，健康的 ready 状态可认领并更新 owner；残留 listed 旧环境会停止并写 stopped；其他存活 owner 的状态不修改、不调用 stop。这些本地 controller 行为有单元测试（替身 list/healthy/token）。 | 已验证 | `recoverLocked()` 使用 `withLock`；`adoptState()` 更新 owner；owner 检查；单元测试门控暂停在锁获取点后写入新 ready，G-10 覆盖残留停止与 foreign 跳过。 | `plugin/sandbox.js:1026-1050`、`1422-1482`；`tests/sandbox.test.js:115-173`、`512-532`、`921` | 单测使用替身 list/healthy/token；真实 Host 重启后的 recover 认领现场未验证（见 R-08、C-02b）。 | C-02b |
| R-05 | start 停掉旧环境后失败会持久化 failed 而不是旧 ready；失败清理未确认时保留 owner 并写 `cleanupError`，把清理错误拼入 `error`；下一次 start 使用新 run。 | 已验证 | `startLocked` 写入 starting 后用统一 try/catch 处理失败清理与状态保存；`cleanupConfirmed` 决定是否清 owner；每次 start 生成新 runId。 | `plugin/sandbox.js:1073-1108`、`1186-1227`；`tests/sandbox.test.js:175-209`、`605-651`、`667`、`699`、`732` | 单元场景用 stub；真实故障注入未做。首次保存失败（G-02）、失败状态保存失败（G-03）与清理及其后保存同时失败（G-04）已有直接断言；真实磁盘/清理故障仍由 C-02b 跟踪。 | C-02b |
| R-06 | `runProcess` 超时或取消时调用 `taskkill /T /F` 终止进程树，5 秒兜底销毁管道并结算；测试验证直接子进程超时后不存在，孤儿孙进程持有 stdout 时超时能在 1.5 秒内结算。 | 部分验证 | 超时/中止进入 `terminate()`；`terminateProcessTree()` 在 Windows 用 taskkill，其余平台 SIGKILL；退出后 1 秒排空宽限期；兜底销毁 stdout/stderr。 | `plugin/sandbox.js:169-286`；`tests/sandbox.test.js:267-283`、`285-324`、`770`、`967` | 孤儿孙进程测试只断言按时结算，测试的 after 钩子清理孙进程，不验证产品终止了孙进程；waitFor 超时/已取消（G-05）与 shutdown 取消在途 start（G-11）已有直接测试；真实 `wsb` 进程树与 `closeConnectProcess` 超时终止仍无直接测试。 | C-01b、C-02b |
| R-07 | `runtimeReady()` 校验 `worker-runtime.json` 的 `schemaVersion`、Node、DSH、supergateway 版本，读取时去除 PowerShell 5.1 写入的 BOM；单测与首次真实 start 的 BOM 修复记录相符。 | 已验证 | `runtimeReady()` 检查必需文件和版本；`prepareRuntime()` 重装并写日志；准备脚本写清单。 | `plugin/sandbox.js:20-31`、`349-365`；`host/prepare-worker.ps1:80-90`；`tests/sandbox.test.js:326-355`；`docs/archive/06-local-verification.md:239` | 版本组合只覆盖已记录的环境；跨版本矩阵未建立。 | C-06 |
| R-08 | 真实两个 DSH Host 进程并发生命周期、长时间空闲（超过 30 分钟）、多次失败重连、真实 Host 重启后的 recover 认领均未实测/未验证，当前没有直接证据。 | 未验证 | 没有直接证据；实现与单元测试存在，验证记录明确把这些列为未验证。C-02a 已实测单 controller 的 60 秒空闲和第二个独立 Node controller 的锁竞争，但不覆盖这些范围。 | `docs/archive/06-local-verification.md:207`、`223`、`244`；`README.md:94`；`docs/08-dfx-real-sandbox.md` | 只能靠后续真实环境演练；单元测试不能替代。 | C-02b |
| R-09 | owner 存活判定不会受 PID 复用影响，遗留的已退出 owner 一定会被正确识别。 | 未验证 | `pidAlive(ownerPid)` 加 `ownerInstanceId` 比较；真正互斥仍由命名管道承担。 | `plugin/sandbox.js:97-105`、`603-604`、`1044-1050`；`docs/archive/06-local-verification.md:244` | 验证记录指出极端 PID 复用可能把遗留 owner 误判为活的另一 Host；没有故障注入或真实场景。 | C-01 |

**缺口**：真实双 Host 并发生命周期、长时间空闲、重复失败重连、Host 重启后的认领、PID 复用；并行 BUSY、closeConnectProcess 超时、mcpManager.list() 抛错等未覆盖（C-01b）；状态保存/清理失败、waitFor 超时与取消、shutdown 取消在途 start 等已有本地注入测试；C-02a 已补单 controller 的 60 秒空闲与普通异常清理实测，但真实环境故障注入和其余场景仍未覆盖。

**后续候选**：C-01、C-02、C-06。

## 3. 可观测性/可诊断性

**结论**：已有持久 `status`、`phase`、`error`、失败清理时的 `cleanupError`；`inspect()` 提供 `stateStatus`、`lastError`、`stateError`、`wsbError` 与 `operation.phase`；Host `getStatus()` 另加 `mcp`，其中可有 `mcp.lastError`；UI 显示其中一部分且不独立显示 `cleanupError`、`stateError`。运行目录有日志、重连与清理入口；没有日志保留/轮转或整体 PII 清理策略，也没有诊断包。

**现有控制**：持久状态、`inspect()` 的派生字段、Host 的 `mcpStatus()`、UI 的 `describe()`、`phaseText()`、`mcpLabel()` 与错误文本渲染；日志写入运行目录；`safeErrorText()` 截断和 Bearer 字面量替换。

**证据位置**：见下表。

**逐项判断**：

| 编号 | 具体判断（含声明范围） | 状态 | 现有控制 | 证据位置 | 缺口 | 后续候选 |
|---|---|---|---|---|---|---|
| O-01 | 持久状态 `current.json` 包含 `status`、`phase`、`error`；失败清理未确认时还写 `cleanupError`，并把清理错误拼入 `error`；不含 token 或 `mcp`。 | 已验证 | `startLocked` 写 starting、ready 与 failure；failure 对象含 `cleanupError`；`saveState` 原子写 JSON；token 写在 run 目录的 `token.txt`。 | `plugin/sandbox.js:1075-1094`、`1175-1183`、`1202-1218`、`871-881`；`README.md:74`；`docs/03-architecture.md:42-50` | 架构文档的字段概览没有逐项列出 `cleanupError`；UI 没有独立字段。 | C-03 |
| O-02 | `SandboxController.inspect()` 返回 `status`、`stateStatus`、`lastError`、`stateError`、`wsbError`、`operation.action`、`operation.phase`、`operation.startedAt` 等；不含独立的顶层 `phase`、`error`、`cleanupError`、`mcp`。`status` 可因 listed 与 operation 调整，`stateStatus` 是 state.status 或 stopped。 | 已验证 | `inspect()` 最多观察 3 次；读取 state 与运行列表；按 listed、operation、owner 等调整 `status`；把 state 错误映射到 `lastError`；列表错误映射到 `wsbError`。 | `plugin/sandbox.js:551-650`（589、610-649） | 调用者若混用 `status`、`stateStatus`、`lastError` 会误判；文档只做过概述。 | C-03 |
| O-03 | Host `getStatus()` 在 `inspect()` 后添加 `serverName`、`controlTool`、`mcpTools`、`mcp`；`mcp` 可含 `state`、`toolCount`、`connectedAt`、`attempt`、`maxAttempts`、`lastError`、`reason`，不是持久状态。 | 已验证 | `getStatus()` 展开 `controller.inspect()` 后调用 `mcpStatus()`；`mcpStatus()` 读取 manager list 与 registration 状态；`connectedAt < mountedSince` 的 connected 被降为 starting。 | `plugin/index.js:89-116`、`343-352`；相关 gating 见 `plugin/index.js:107-114`、`319-329` | manager 代际逻辑只在 fake manager 测试中验证；真实 manager 的延迟状态未测。 | C-01、C-03 |
| O-04 | UI 显示 `operation.phase`、`lastError`（无 notice 时）、`wsbAvailable=false` 时的 `wsbError`、MCP 工具状态与 `mcp.lastError`，并在失败时显示重连按钮；没有独立显示 `cleanupError` 或 `stateError`。`stateError` 经 `lastError` 间接显示，`cleanupError` 只有拼入 `error` 后才经 `lastError` 间接显示。 | 已验证 | `describe()`、`phaseText()`、`mcpLabel()`；页面错误块读取 `snapshot.lastError`、`snapshot.wsbError` 与 `snapshot.mcp.lastError`；`mcpBad` 时显示重连按钮；`stateError` 会禁用 Start。 | `plugin/client.js:445-519`、`701-709`、`766-808` | 用户无法在 UI 区分 `stateError`、`cleanupError` 与普通错误来源；诊断需另外看 state 或日志。 | C-03 |
| O-05 | 运行目录保留 `worker.log`、`supergateway.out.log`、`supergateway.err.log`；状态目录有 `prepare-runtime.log`；重连入口和 `clean` 入口存在；日志位于 `runs/<runId>/out`，随 clean 删除。 | 已验证 | worker 脚本写日志并重定向 supergateway 输出；`prepareRuntime()` 写准备日志；`cleanLocked()` 删除 runs、current.json 与准备日志；UI 有重连按钮。 | `worker/start-cua-worker.ps1:29-40`、`60-61`、`74-80`；`plugin/sandbox.js:829-834`、`1287-1293`；`plugin/client.js:802-808`；`plugin/index.js:435-443` | 没有保留期限、轮转或容量控制；没有诊断包。 | C-03、C-04 |
| O-06 | `safeErrorText()` 把错误文本截断到 4000 字符，并把 `Bearer …` 字面量替换为 `Bearer [redacted]`；UI 用纯文本渲染错误。 | 已验证 | `safeErrorText()`；错误摘要由文本子节点渲染，当前源码未发现 `dangerouslySetInnerHTML`；G-01 直接验证 Bearer 替换、长度上界与普通文本保留。 | `plugin/sandbox.js:33`、`86-90`；`tests/sandbox.test.js:653`；`docs/03-architecture.md:101`；`plugin/client.js:786-808` | 不是完整脱敏；错误和日志仍可能包含路径、应用标题或其他环境信息；整体策略见 C-04。 | C-04 |
| O-07 | 当前没有诊断包或一键导出诊断信息；排障入口是状态路由、`windows_sandbox status`、页面与磁盘日志。 | 已验证 | Host 只注册 status 与 action 路由；客户端只轮询状态快照；没有诊断模块或导出入口。 | `plugin/index.js:466-516`；`plugin/client.js:929-960`；当前 `plugin/` 文件清单 | 排障需要人工读本地文件并自行脱敏；没有把版本、状态与最近错误聚合的产物。 | C-03 |
| O-08 | 当前不存在日志保留、轮转或整体 PII 清理策略（已验证缺口）；`clean` 只删除 runs、current.json 与准备日志，README 仅提示分享前人工检查。 | 已验证 | 当前未找到这类策略；现有控制只有 `clean` 删除 runs 与 README 人工提醒；没有保留、轮转或脱敏实现。 | `README.md:78`、`83`；`worker/start-cua-worker.ps1:40`、`60-61`；`plugin/sandbox.js:1287-1293` | 未满足项：没有保留期或轮转；日志可能包含 guest 路径、应用标题和账号名；不能宣称完整脱敏。 | C-04 |

**缺口**：`cleanupError` 与 `stateError` 没有独立显示；错误来源难以区分；日志没有保留/轮转与整体 PII 清理策略；没有诊断包。

**后续候选**：C-03、C-04。

## 4. 兼容性

**结论**：README、插件详情与配置表列出 Windows 沙盒前提、默认值、限制和已知未验证项；版本有文档、验证记录、运行时清单与准备脚本的明确证据。`network: firewall`、部分前台输入与真实 390px/深色主题仍未验证；C-02a 已在 2026-12-18 实测当前插件的一次 `getAccessibilityTree`、截图、窗口消息 `click`/`mouseMove` 与宿主输入隔离（不含 UIA `invoke`），旧脚本阶段记录仅作背景；没有跨环境兼容矩阵或自动环境探测结论。

**现有控制**：文档化前提与限制；运行时清单版本检查；`wsbPath` 可配置与 CLI 错误提示；`network` 配置校验。

**证据位置**：见下表与“版本与环境证据”。

**逐项判断**：

| 编号 | 具体判断（含声明范围） | 状态 | 现有控制 | 证据位置 | 缺口 | 后续候选 |
|---|---|---|---|---|---|---|
| K-01 | README、插件详情与配置表列出 Windows 沙盒前提、配置默认值、限制与已知未验证项。 | 已验证 | README 具备前提/限制/配置表；`DETAIL.md` 列出使用与限制；`plugin/package.json` 声明 `engines.dsh`。 | `README.md:88-110`；`plugin/docs/DETAIL.md:22-27`；`plugin/package.json:36-38` | 文档存在不等于行为已测；具体未验证项见下。 | 无 |
| K-02 | 版本与环境有明确记录：验证记录记录 Windows 11 专业版 build 26300、DSH 0.3.0-rc.3、Node v26.15.0；架构文档记录 MCP client 2.2.0 与 supergateway 4.5.0；运行时清单记录 `schemaVersion`、Node、DSH、supergateway 并由代码核对；插件版本 0.5.0。 | 已验证 | 依赖版本写入准备脚本和运行时清单；`runtimeReady()` 核对；文档与验证记录记录环境。 | `docs/archive/06-local-verification.md:3`；`docs/03-architecture.md:105-110`；`host/prepare-worker.ps1:80-90`；`plugin/sandbox.js:20-31`、`349-365`；`plugin/package.json:3`、`36-38`；`tests/sandbox.test.js:326-355` | 这些是单一环境的记录；没有跨环境兼容矩阵或自动环境探测结论。 | C-06 |
| K-03 | `network: firewall` 配置路径在真实 Windows Sandbox 中可用。 | 未验证 | 配置校验接受 `firewall`；代码有 netsh、CiTool 等命令路径；只实测过默认 `on`。 | `plugin/sandbox.js:1153-1161`；`README.md:91`、`104`；`docs/archive/06-local-verification.md:207`、`244` | 未实测；保留原有未验证声明。 | C-06 |
| K-04 | 2026-12-18 受控单 controller 实测：当前插件在真实 guest 中取得屏幕键盘的 `getAccessibilityTree` 树和非空 `getScreenshot`，执行窗口内 `click` 与 `mouseMove`，且 mouseMove 返回 `window-message`、`systemPointerMoved=false`；宿主光标与前台窗口标识前后相同。范围仅该次环境与步骤。 | 已验证 | C-02a 的 S-04 实际执行并断言窗口、UIA 树、截图、click、mouseMove 路线和宿主探针。 | `docs/08-dfx-real-sandbox.md`；`spikes/bridge-smoke/dfx-smoke.mjs`；`docs/archive/06-local-verification.md:111-139` 是旧脚本背景 | 单次实测，不是长期保证；UIA `invoke` 未在本轮验证；`app.activate` 等仍见 K-05；跨环境未测。 | C-02b、C-06 |
| K-04b | 当前插件在真实 guest 中执行 UIA `invoke`。 | 未验证 | C-02a 只在屏幕上调用 `getAccessibilityTree`、`getScreenshot`、`click`、`mouseMove`，没有调用 `invoke`；旧脚本阶段记录不能外推。 | `docs/08-dfx-real-sandbox.md` 的 S-04 未含 invoke；`docs/archive/06-local-verification.md:111-139` 是旧脚本背景 | 没有当前插件的直接证据。 | C-02b、C-06 |
| K-05 | 真实 guest 中 `app.activate()`、`useSystemInput:true`、`typeText`、`paste`、`scroll` 可用。 | 未验证 | 当前 README 与验证记录把前台激活/系统输入保留为未验证；`worker/cua-mcp.patch.yml` 仅设置 `blockSystemInput: false`，不是运行证据；C-02a 明确不测试这些路线。 | `docs/archive/06-local-verification.md:207-208`、`244`；`README.md:92`；旧脚本阶段 `docs/archive/06-local-verification.md:141-145` 及 `docs/archive/04-open-questions.md:25` 仅为历史背景。 | 当前插件未实测/未验证；旧阶段 `FOREGROUND_DENIED` 记录不能当作当前插件的通过或失败证据。 | C-06 |
| K-06 | 真实深色主题与精确 390 CSS px 宽度已验证。 | 未验证 | 窄屏已用 Chrome 缩放检查 `<720px` 单列布局；颜色来自主题 token，但没有真实深色截图或 390px 记录。 | `docs/archive/06-local-verification.md:207`、`244`；`README.md:94` | 仅检查到窄屏断点，没有真实深色主题或精确 390px 验证。 | C-06 |
| K-07 | 存在跨环境/多版本兼容矩阵或自动环境探测，能对不匹配环境给出结论。 | 未验证 | 仅有 `runtimeReady()` 版本检查、`wsbPath` 配置与文档化前提；没有矩阵或自动探测结论。 | `plugin/sandbox.js:77-79`、`349-365`；`plugin/index.js:189-221`；`README.md:90` | 兼容性证据只来自记录的一次环境；不同 Windows 版本、Node/DSH/supergateway 组合与网络模式没有矩阵。 | C-06 |
| K-08 | 非 Windows 平台运行本插件。 | 不适用 | 插件依赖 Windows Sandbox；README 与 DETAIL 只声明 Windows 11 24H2+ 前提，没有跨平台支持声明。 | `README.md:90`；`plugin/docs/DETAIL.md:24` | 不适用：Windows Sandbox 是 Windows 功能，本审计不声明非 Windows 兼容性。 | 无 |

**缺口**：`network: firewall`、当前插件内窗口操作与宿主输入隔离、前台激活/系统输入、真实深色主题与 390px；没有跨环境兼容矩阵或自动环境探测结论。

**后续候选**：C-06。

## 5. 可维护性

**结论**：Host、`SandboxController` 与 Client 分文件，配置数值有范围校验，运行时清单带 `schemaVersion` 与版本匹配，文档说明当前状态与限制。项目没有类型检查、lint 或 CI 配置；`plugin/sandbox.js` 与 `plugin/client.js` 是较大的单文件模块，测试依赖替换内部方法。

**现有控制**：分文件职责、配置校验、运行时清单与文档；JSDoc 注释。

**证据位置**：见下表。

**逐项判断**：

| 编号 | 具体判断（含声明范围） | 状态 | 现有控制 | 证据位置 | 缺口 | 后续候选 |
|---|---|---|---|---|---|---|
| M-01 | Host 插件、`SandboxController` 和浏览器 Client 分文件，README 提供代码地图。 | 已验证 | `plugin/index.js`、`plugin/sandbox.js`、`plugin/client.js` 分工；README 代码地图。 | `README.md:50-67`；`plugin/package.json:10-15`；三个当前源文件 | 文件较大，见 M-06。 | C-07 |
| M-02 | 配置数值有上下界校验，`network` 只接受 `on` 或 `firewall`，字符串配置被要求非空。 | 已验证 | `integerConfig()` 与 `integerField()`；`apply()` 的 network 与字符串检查。 | `plugin/index.js:127-133`、`189-221`；`plugin/sandbox.js:63-68`、`314-325` | 没有配置校验的直接测试；没有类型检查。 | C-08 |
| M-03 | 运行时清单带 `schemaVersion`，按 Node、DSH、supergateway 版本匹配；准备脚本写清单，控制器读取时去除 BOM。 | 已验证 | `runtimeReady()`、`prepareRuntime()`、`prepare-worker.ps1`。 | `plugin/sandbox.js:20-31`、`349-365`；`host/prepare-worker.ps1:80-90`；`tests/sandbox.test.js:326-355`；`docs/archive/06-local-verification.md:239` | 只覆盖当前固定版本；跨版本验证属 C-06。 | C-06 |
| M-04 | 文档给出当前状态、验证记录和已知限制；README 与架构文档描述当前实现，验证记录标注第 1–6 节为历史脚本路线；C-02a 实测记录已在 docs/08-dfx-real-sandbox.md 填写。 | 已验证 | README、架构文档、验证记录与 docs/08-dfx-real-sandbox.md 的说明段和实测表。 | `README.md:88-110`；`docs/archive/06-local-verification.md:6-8`；`docs/03-architecture.md:3`；`docs/08-dfx-real-sandbox.md`；`docs/archive/plans/agent-windows-workspace.md:28-41` | 文档会随源码、测试变化而过期；需要按审计日期和证据位置复核。 | 无 |
| M-05 | 项目没有类型检查、lint 或 CI 配置；验证是逐文件 `node --check`、`node --test` 与手动冒烟脚本。 | 已验证 | `plugin/package.json` 只有 test 脚本；根目录没有 CI 配置；README 提供人工命令。 | `plugin/package.json:7-9`；`README.md:116-130`；本次工作树文件清单 | 静态类型检查、lint 与 CI 回归门禁缺失；C-02a 不进入自动化。 | C-07、C-08 |
| M-06 | `plugin/sandbox.js`（1485 行）与 `plugin/client.js`（962 行）是较大的单文件模块；测试通过替换 controller 方法或伪造 Host 驱动内部。 | 已验证 | 源码按文件组织但每个文件职责较多；测试 fixture 直接改写方法。 | `plugin/sandbox.js`、`plugin/client.js` 的当前行数；`tests/sandbox.test.js:22-93`；`tests/host-lifecycle.test.js:29-89`、`74-84` | 大文件与内部替换增加检视和维护成本；不是当前运行时故障。 | C-07 |

**缺口**：没有类型检查、lint 或 CI 配置；两个大单文件模块；测试依赖替换内部方法。

**后续候选**：C-06、C-07、C-08。

## 6. 安全与可运维性

**结论**：路径校验、受管目录映射、owner 限制、token 不进入 `current.json` 或模型摘要、错误文本截断与 Bearer 字面量替换都有源码控制或测试。整个 run 的 `out` 目录对 guest 可写，`workspace` 不是更小的权限范围；日志可能包含路径、应用标题与账号名，没有日志保留/轮转或整体 PII 策略；没有诊断包。默认配置和 `clean` 行为有文档。

**现有控制**：`workspacePathsFor()` 与 `isRunIdSegment()`；`wsb share` 的受管目录列表；owner 检查；随机 per-run token；`safeErrorText()`；路由 `auth: required` 与请求体限制；`cleanLocked()`；文档。

**证据位置**：见下表。

**逐项判断**：

| 编号 | 具体判断（含声明范围） | 状态 | 现有控制 | 证据位置 | 缺口 | 后续候选 |
|---|---|---|---|---|---|---|
| S-01 | `workspace` 只从当前 controller 已校验的持久状态派生；runId 拒绝分隔符、尾随点/空格、仅点/空格与保留设备名；runRoot 必须为绝对路径并规范等于 `runsRoot` 下对应目录；不 stat、不创建目录、不改写不满足条件的旧状态。 | 已验证 | `isRunIdSegment()`、`workspacePathsFor()` 与 `inspect()` 的发布条件；单元测试覆盖非法 runId 与不改写 state。 | `plugin/sandbox.js:124-160`、`607-609`；`tests/sandbox.test.js:357-512`；`docs/03-architecture.md:52-57` | 在已声明范围内有测试；不属于缺口。 | 无 |
| S-02 | `wsb share` 只映射受管目录：runtime、worker 与 run 只读，整个 `out` 可写给 guest 的 `C:\cua-worker-out`；不映射宿主用户目录；`workspace` 不是更小的权限边界。 | 已验证 | `startLocked` 的 shares 数组与 `GUEST_OUT_DIR`；share 参数测试；README 与 DETAIL 明示整目录权限。 | `plugin/sandbox.js:36-37`、`1131-1136`；`tests/sandbox.test.js:570-600`；`README.md:83`；`plugin/docs/DETAIL.md:20` | guest 可写 `dsh-home` 与日志；见 S-08。 | C-05 |
| S-03 | 每个 run 生成 256-bit 随机十六进制 token，只写入 `runs/<runId>/run/token.txt`；不写入 `current.json`，不出现在 UI 状态或模型摘要。 | 已验证 | `prepareRunFiles()` 生成 token 文件；`readToken()` 读取；`current.json` 的写入不含 token；`modelSummary()` 不输出 token。 | `plugin/sandbox.js:867-881`、`454-463`；`plugin/index.js:311-328`、`140-179`；`README.md:74`、`86` | 没有专门断言“state 不含 token”的测试；当前依据是源码；token 位于 guest 可读的共享 run 目录是用例所需。 | C-01b |
| S-04 | `inspect()` 的 `owner.foreign` 依据持久 `ownerPid` 存活且 `ownerInstanceId` 与当前实例不同判断；foreign 时 `workspace` 为 null；测试覆盖 foreign 分支。 | 已验证 | `ownerActive`、`ownedByThisProcess`、workspace 发布条件；单元测试设置其他 instance 与存活 PID。 | `plugin/sandbox.js:603-609`；`tests/sandbox.test.js:398-450`；`docs/03-architecture.md:55-57` | PID 复用风险见 R-09；没有真实非 owner Host 进程的现场。 | C-02、C-01 |
| S-05 | 生命周期操作在锁内通过 `assertMayManage()` 拒绝其他存活 owner；`wsb list` 中其他沙盒只作为 `otherSandboxes` 展示，不参与 stop 或 clean。G-06 覆盖 non-owner 的 start/stop/clean 拒绝且状态不变，G-07 覆盖其他沙盒不被停止。 | 已验证 | `assertMayManage()` 用于 start、stop、clean；`otherSandboxes` 只做过滤展示；`recoverLocked()` 跳过 foreign owner；G-06/G-07 断言错误码、状态、owner 与 stop 调用。 | `plugin/sandbox.js:1038-1050`、`1238-1242`、`1282-1285`、`1442-1446`；`README.md:26-28`；`docs/03-architecture.md:34-35`；`tests/sandbox.test.js:430-433`、`817`、`842` | 真实两个 DSH Host 的现场未验证（C-02b）；极端 PID 复用风险见 R-09；本地注入范围已覆盖。 | C-02b |
| S-06 | 错误文本经 `safeErrorText()` 截断到 4000 字符并替换 Bearer 字面量；UI 对错误以纯文本渲染，不使用 `dangerouslySetInnerHTML`。 | 已验证 | `safeErrorText()`；前端文本子节点；当前源码无 `dangerouslySetInnerHTML`；G-01 直接验证脱敏与长度上界。 | `plugin/sandbox.js:86-90`；`tests/sandbox.test.js:653`；`plugin/client.js:786-808`；`docs/03-architecture.md:101` | 没有整体 PII 脱敏；日志与错误仍可能含路径或应用标题；整体策略见 C-04。 | C-04 |
| S-07 | 两条浏览器路由使用 `auth: required`，并进行方法检查（GET/POST）和 16KB 请求体上限；响应 `no-store`，状态与工具摘要不包含 token。 | 已验证 | `webServer.register` 的 `auth: 'required'`；`readJsonBody()` 上限；`sendJson()` 的 `cache-control: no-store`；`modelSummary()` 不输出 token。 | `plugin/index.js:58-77`、`466-516`、`140-179`；`docs/03-architecture.md:83-86` | 没有直接测试真实 Web auth；依据是源码与 Host 测试。 | 无 |
| S-08 | 整个 run 的 `out` 目录对 guest 可写；日志可能包含 guest 内路径、应用标题与账号名。 | 已验证 | `out` 以 `--allow-write` 映射；worker 写日志到 `out`；README 提醒分享前人工检查；`clean` 删除 runs。 | `plugin/sandbox.js:1131-1136`、`1287-1293`；`worker/start-cua-worker.ps1:30-40`、`60-61`；`README.md:78`、`83`；`plugin/docs/DETAIL.md:20` | guest 可写 `dsh-home` 与日志；`workspace` 不是更小的权限边界；见 S-02 与 C-05。 | C-05 |
| S-09 | 默认配置和 `clean` 行为有文档：受管沙盒未运行时 clean 删除 `runs/`、`current.json` 与 `prepare-runtime.log`，保留 `identity.json`；运行中拒绝清理（G-08 覆盖错误码与保留状态）。 | 部分验证 | `cleanLocked()` 检查运行列表后删除指定路径、置内部 `cleaned`；README 配置表与状态清理说明；测试覆盖损坏状态 clean、clean 后 shutdown 与 G-08 运行中拒绝；C-02a 的 S-10 已在真实环境确认 current.json/runs 删除且 identity 保留。 | `plugin/sandbox.js:1271-1294`；`README.md:78-79`、`98-110`；`tests/sandbox.test.js:211-236`、`862`；`docs/08-dfx-real-sandbox.md` | 运行中拒绝清理已有直接测试；C-02a 真机确认了 current.json/runs/identity 的清理结果；`prepare-runtime.log` 与“不运行时不重建状态”未在这一次真机中单独断言。 | C-01b |
| S-10 | 当前没有诊断包，排障需人工读本地 state 与日志。 | 已验证 | Host 仅注册状态与动作路由；客户端只消费快照；没有诊断导出模块。 | `plugin/index.js:466-516`；`plugin/client.js:929-960`；当前 `plugin/` 文件清单 | 诊断信息不聚合、不脱敏；对应 O-07。 | C-03 |
| S-11 | 当前不存在日志保留、轮转或整体 PII 清理策略（已验证缺口）；`clean` 只删除 runs、current.json 与 prepare-runtime.log，README 仅提示分享前人工检查。 | 已验证 | 现有控制只有 `clean` 删除 runs 与 README 人工提醒；没有保留、轮转或脱敏实现。 | `README.md:78`、`83`；`worker/start-cua-worker.ps1:40`、`60-61`；`plugin/sandbox.js:1287-1293` | 未满足项：日志可能累积并含 guest 路径、应用标题和账号名；不能宣称完整脱敏；见 C-04。 | C-04 |

**缺口**：guest 可写整个 `out`；日志没有保留/轮转与整体 PII 策略；无诊断包；UIA `invoke` 仍没有当前插件直接证据；PID 复用风险仍在 R-09。

**后续候选**：C-01、C-02、C-03、C-04、C-05。

## 故障模式表

范围：当前实现已存在的主要故障路径。每行的用户/Agent 可见表现、检测、恢复/隔离与回滚、证据或未验证都必须填写。状态词含义同上；无直接证据时写“未验证”。

| 编号 | 故障模式 | 触发条件 | 用户/Agent 可见表现 | 检测方式 | 恢复/隔离与回滚 | 验证证据或缺口 |
|---|---|---|---|---|---|---|
| F-01 | 锁竞争与并发生命周期 | 两个 DSH Host 使用同一状态目录，一个已持有命名管道锁时另一个执行 start、stop、restart 或 clean。 | 后者动作报 `BUSY_OTHER_HOST`（HTTP 409 或工具错误）；页面可显示由另一个 DSH 进程占用、`owner.foreign=true`；`workspace` 为 null。 | 命名管道监听 `EADDRINUSE` 映射为 `BUSY_OTHER_HOST`；`operation.lock` 只作诊断；owner 的 PID/instanceId 判定。 | 第二个操作不进入状态修改；等待持锁操作完成后重试；持锁进程退出时 OS 释放管道；不存在可回滚的第二个操作。 | 部分验证：`tests/sandbox.test.js:95-113` 覆盖两个 controller 与坏锁 JSON；`plugin/sandbox.js:713-806` 锁与错误；C-02a 的 S-09 已由第二个独立 Node controller 实测 `BUSY_OTHER_HOST` 且状态/列表不变；真实两个 DSH Host 的现场未验证（`docs/archive/06-local-verification.md:244`、`README.md:94`；C-02b）。 |
| F-02 | 启动失败（停掉旧沙盒后或启动中途失败） | runtime 准备失败、`wsb start`/ip/share/connect/guest command 失败、worker health 超时、操作被取消。 | 工具或路由报错；后续 status 为 failed 且 `lastError` 给出错误；`state.error` 持久化；`workspace` 为 null；旧环境可能已被停止。 | start 在写 starting 后统一 try/catch；保存 failed 状态与日志；`inspect()` 依据 listed、operation 调整 status。 | 尝试 stop 仍列出的沙盒或关闭 connect 进程；清理确认后清 owner；下一次 start 生成新 run；已停止的旧 VM 不恢复（无回滚快照）。 | 部分验证：`tests/sandbox.test.js:175-192`、`605-651`、`699`、`732`、`884`、`967`；`plugin/sandbox.js:1186-1227`；真实环境未做系统故障注入；`docs/archive/06-local-verification.md:239` 只记录一次 BOM 准备故障并修正。 |
| F-03 | 失败清理未确认 | 启动失败后的 cleanup 中 `stopNamedSandbox()` 抛出或清理超时。 | 工具错误为 `START_CLEANUP_FAILED`，文本含“Cleanup could not be confirmed”；status 为 failed，`lastError` 含清理文本；UI 显示 lastError 警报，没有独立 cleanupError 字段；若失败状态保存也失败，文本追加保存失败说明且持久状态保留 starting。 | catch 捕获 cleanup 错误，写 `cleanupError` 到持久状态并拼入 `error`；保留 owner；记录 warn 日志；G-04 覆盖 cleanup 与 failed 状态保存同时失败。 | 保留 owner 阻止其他 Host 接管；之后由同一 owner 或重启后的 recover/下一次 start 重试清理；`clean` 在沙盒未运行时仍可清理本地状态；不声称清理成功。 | 部分验证：`tests/sandbox.test.js:194-209`、`732`；`plugin/sandbox.js:1201-1222`；清理未确认后的状态保存失败已有 G-04 断言；真实 `wsb stop` 故障未验证（C-02b）。 |
| F-04 | 超时、取消与孤立进程 | `wsb` 或 PowerShell 命令超过超时；worker 健康等待超时；shutdown 取消 start、restart 或 recover；子进程退出后孙进程仍持有 stdout。 | 超时报 `TIMEOUT`；`shutdown()` 的 `abort()` 不带原因，产生 `AbortError`；该取消在 `start` 中可能被失败处理包装为 `START_FAILED`，`restart`/`recover` 可抛 `AbortError`；当前调用链不产生 `ABORTED`。开始失败时状态 failed 并写 error；操作中 UI 可显示最后 phase 与 lastError；可能留下进程。 | `runProcess()` 的计时器与 abort 监听；`waitFor()` 的 deadline；`shutdown()` 对可取消操作 abort；`stopNamedSandbox()` 30 秒轮询；`startNamedSandbox()` 对 `0x8037010F` 最多 40 次重试。 | 超时调用 `taskkill /T /F`；5 秒后销毁管道并结算；正常退出后 1 秒排空；`closeConnectProcess` 3 秒后终止；start 失败走 F-02/F-03 清理；部分 VM 资源无回滚。 | 部分验证：`tests/sandbox.test.js:267-283` 直接子进程死亡、`285-324` 孤儿孙进程不阻塞但未验证被产品终止、`770` 覆盖 waitFor 超时/已取消并保留最后错误、`967` 覆盖 shutdown 取消在途 start 的 START_FAILED 与最终 stopped；`plugin/sandbox.js:169-286`、`953-1019`；真实 `wsb` 进程树、`closeConnectProcess` 超时终止以及 restart/recover 的取消结果仍未直接测试（C-01b、C-02b）。 |
| F-05 | MCP 连接失败、重连与旧代际 | token 缺失；manager 注册或连接失败；stop、restart、clean 在 reconcile 等待期间发生；并发 reconnect；旧 manager record 仍显示 connected。 | 页面 Agent 工具行显示连接中、失败或重连中并显示 `mcp.lastError`；失败时有重连按钮；模型摘要为 `CUA tools: failed (…)` 或 connecting；stop/failed/clean 后工具消失；start 可等满 `mcpReadyTimeoutMs` 后仍返回 connecting。 | `mcpStatus()` 读 manager list 与 registrationError；`stateGeneration` 在每个 await 后核对；`reconcileTail` 串行；`mountedSince` 与 `connectedAt` 比较；`reconnecting` 标志。 | 撤下旧注册后按新 key 注册；过期 reconcile 退出；并发 reconnect 报 `BUSY`；`start` 复用健康 run 时保留原注册；失败由 `reconnect` 或下一次动作重试，旧代际不发布为 ready。 | 部分验证：`tests/host-lifecycle.test.js:92-141`、`143-196`、`198-240`、`242-291`、`293-400`、`402`（G-12 缺 token：不注册，`mcp.state=load-failed`，`lastError` 与摘要为 load-failed）；`plugin/index.js:269-337`、`358-369`、`380-389`、`410-443`；真实多次失败重连未验证（C-02b）；manager `list()` 抛错分支未验证（C-01b）。 |
| F-06 | 状态损坏或格式不支持 | `current.json` 不是合法 JSON、`version` 不是 2，或读取状态失败。 | `inspect()` 返回 status failed 与 `stateError`；`lastError` 显示状态错误；UI 显示 failed 与错误文本；`stateError` 时禁用 Start；沙盒未运行时仍可清理。 | `readState()` 抛 `STATE_CORRUPT` 或 `STATE_INVALID`；`inspect()` 捕获并设置 `stateError`、`lastError`；`cleanLocked()` 读取失败时按无可解析状态继续。 | 不自动修复；`clean` 删除 `runs/`、`current.json` 与 `prepare-runtime.log`，保留 `identity.json`；`saveState()` 用临时文件加 rename 原子写。 | 部分验证：`tests/sandbox.test.js:211-226` 覆盖无效 JSON 与 clean；`docs/archive/06-local-verification.md:243` 记录一次页面损坏状态清理；`STATE_INVALID` 版本不匹配分支只有源码；磁盘写入/读取错误未验证。 |
| F-07 | guest 写入范围、日志累积与信息泄露 | guest 在共享 `out` 写入；日志包含路径、应用标题、guest 账号名；未运行 clean。 | guest 可修改整个 `C:\cua-worker-out`（包括 dsh-home 与日志）；宿主日志增长；分享日志可能带环境信息。 | 共享参数、worker 日志路径与源码检查；README/DETAIL 提示人工检查；没有自动检测器。 | 用每 run 的 out 与一次性 VM 隔离；stop 后 clean 删除 runs；没有文件级回滚、日志保留或轮转策略；敏感文件不应放入共享目录。 | 已验证（静态与单测，范围仅 guest 可写范围与日志位置/可能内容）：`plugin/sandbox.js:1131-1136`、`1287-1293`；`tests/sandbox.test.js:570-600`；`worker/start-cua-worker.ps1:30-40`、`60-61`；`README.md:78`、`83`。单独未满足项：日志保留、轮转与整体 PII 清理策略当前不存在（C-04、C-05）。 |
| F-08 | 插件卸载或宿主退出时的在途操作与遗留状态 | DSH 卸载插件时 start、restart、recover 或 reconcile 在途；宿主崩溃留下 state 与运行环境。 | 卸载等待在途操作；start/restart 可被中止；卸载后不再写状态或挂载 MCP；崩溃后下次加载 recover 可能认领 ready 或停止残留环境。 | `disposed`、`stateGeneration`、`closed`；`shutdown()` 等 `tail` 并在 finally 等待 backgroundTasks 与 reconcileTail；加载时 `recover()` 持锁重读。 | 等待已接纳操作；中止可取消等待；卸载时 stop 自己拥有的沙盒；clean 后不重建 state；崩溃遗留的 ready 状态由 recover 认领或停止；清理未确认时按 F-03 保留 owner。 | 部分验证：`tests/sandbox.test.js:228-265`、`967`；`tests/host-lifecycle.test.js:143-196`；`plugin/index.js:546-581`；`plugin/sandbox.js:1374-1391`、`1422-1482`；G-11 覆盖 shutdown 取消在途 start 并最终 stopped；真实 DSH 退出/崩溃与真实 Host 重启认领没有记录（C-02b）。 |
| F-09 | Windows Sandbox CLI 不可用或读取运行列表失败 | `wsb` 不在 PATH 且未配置 `wsbPath`；CLI 调用 `ENOENT`/`EACCES`；`wsb list` 超时或失败。 | `wsbAvailable=false` 并给出 `wsbError`；页面显示 CLI 提示；`workspace` 为 null；Start/Clean 在 UI 中被禁用；动作返回 `WSB_UNAVAILABLE` 或 `WSB_FAILED`。 | `wsb()` 捕获 `ENOENT`/`EACCES` 并抛 `WSB_UNAVAILABLE`；`inspect()` 捕获 `listRunning()` 失败设置 `wsbAvailable=false` 与 `wsbError`；UI 依据这些字段渲染。 | 不发布旧 workspace；修正 CLI 路径或安装后重试；不改写 state；已有持久状态仍可由 status 读取。 | 部分验证（静态与单测）：`plugin/sandbox.js:489-517`、`573-578`、`648`；`tests/sandbox.test.js:446-449`；`plugin/client.js:794-796`、`701-706`；真实缺少 CLI 的执行记录未验证。 |
| F-10 | 运行时版本不匹配或保存清单带 BOM | 已有 runtime 的 Node、DSH、supergateway 或 `schemaVersion` 不匹配；PowerShell 5.1 写出的 JSON 带 BOM。 | `runtimeReady()` 为 false；start 显示 `preparing-runtime` 并可能重新下载；准备失败则按 F-02 处理。 | `runtimeReady()` 检查版本字段并去掉 BOM；准备脚本写清单；测试覆盖 BOM 与版本不匹配。 | 需要时重新运行准备脚本写新清单；日志写入 `prepare-runtime.log`；start 继续或失败并清理。 | 已验证：`tests/sandbox.test.js:326-355`；`plugin/sandbox.js:349-365`；`host/prepare-worker.ps1:80-90`；`docs/archive/06-local-verification.md:239` 记录首次实际 BOM 问题及修正。 |
| F-11 | 状态保存失败（包括保存失败状态时） | 磁盘满、权限拒绝，或 `saveState()` 的 rename 失败。 | 开始时保存失败返回 `START_FAILED`（Could not record the start attempt）；失败处理中保存失败返回 `START_STATE_FAILED` 或在清理未确认时返回 `START_CLEANUP_FAILED` 并附无法保存文本；状态可能缺失或停留在旧内容。 | `startLocked()` 捕获保存异常并向错误文本追加保存错误；日志 error；`saveState()` 临时文件写入后 rename，异常时删除临时文件。 | 不报告成功；是否能清理取决于已经启动的沙盒与后续 recover/clean；无法回滚磁盘失败造成的历史状态。 | 部分验证：G-02 覆盖首次保存失败（START_FAILED、operation/锁释放、下一次 clean 不被占住）；G-03 覆盖失败状态保存失败（START_STATE_FAILED、持久状态仍 starting、消息含两个原因）；G-04 覆盖清理未确认且失败状态保存再失败（START_CLEANUP_FAILED、保留 starting）；`tests/sandbox.test.js:667`、`699`、`732`。这些测试通过替身抛错注入，真实磁盘满/权限/rename 故障未实测（C-02b）。 |

## 后续候选

排序遵循批准设计：先处理能让当前可靠性/可测试性缺口可重复验证或暴露的候选（第一档）；再处理阻碍排障或可能累积风险的候选（第二档）；最后处理跨环境或多版本验证、模块可维护性和静态门禁的候选（第三档）。DFX-01 时这些候选均为**未开始**。DFX-02 将 C-01、C-02 拆分为 C-01a/C-01b、C-02a/C-02b，并完成 C-01a（36/36 测试，代码检视 PASS，主 Agent 验收通过）与 C-02a（真实正向、受控负向、清理自检通过，记录见 docs/08-dfx-real-sandbox.md）。C-01b、C-02b 与 C-03–C-08 保持未开始，C-01、C-02 整体未完成；它们不改变 Step 03–05 的未触发状态。

| 编号 | 受影响维度 | 优先级档位及理由 | 状态 |
|---|---|---|---|
| C-01a | 可测试性、可靠性/可恢复性 | 第一档：DFX-02 的 G-01–G-12 本地故障注入测试。 | 已完成（DFX-02，主 Agent 验收通过） |
| C-01b | 可测试性、可靠性/可恢复性 | 第一档：并行 BUSY、closeConnectProcess 超时、mcpManager.list() 抛错、PID 复用等剩余分支。 | 未开始 |
| C-02a | 可测试性、可靠性/可恢复性、兼容性 | 第一档：DFX-02 的单 controller 真实冒烟 S-01–S-13。 | 已完成（DFX-02，主 Agent 验收通过） |
| C-02b | 可测试性、可靠性/可恢复性、兼容性 | 第一档：>30 分钟空闲、真实两个 DSH UI Host 并发、传输中断/manager 重连、Host 重启认领等剩余范围。 | 未开始 |
| C-03 | 可观测性/可诊断性 | 第二档：减少排障时对 state 与日志的人工阅读，明确错误来源与诊断信息。 | 未开始 |
| C-04 | 可观测性/可诊断性、安全与可运维性 | 第二档：日志可能持续累积并含环境信息，需先定义保留、轮转与脱敏语义。 | 未开始 |
| C-05 | 安全与可运维性 | 第二档：guest 可写整个 `out`，日志与 dsh-home 也在此范围，需在出现更强隔离需求时收敛。 | 未开始 |
| C-06 | 兼容性 | 第三档：跨环境与版本矩阵可扩大覆盖，但当前有明确的单一目标环境与未验证声明。 | 未开始 |
| C-07 | 可维护性 | 第三档：拆分大模块降低长期维护成本，但不解决当前运行时故障或用户可见风险。 | 未开始 |
| C-08 | 可维护性、可测试性 | 第三档：类型检查、lint 与 CI 防止回归，需先稳定接口和确认 CI 归属。 | 未开始 |

### C-01 本地可重复的故障注入回归测试

- 受影响维度：可测试性、可靠性/可恢复性。
- 证据或风险：`docs/archive/06-local-verification.md:235`、`244` 表明现有自动化不启动真实沙盒；`tests/sandbox.test.js` 用 stub 驱动失败场景，F-02、F-03、F-04、F-05、F-11 和 R-09 的部分分支只有实现或单次记录。没有可重复注入就无法判断这些分支在改动后仍保持行为。
- 建议范围：只在测试范围内为 `wsb`、子进程、文件写入和 MCP manager 增加可控故障点或替身，覆盖超时/孤立进程、清理未确认、保存失败、token 缺失、旧代际、非 owner 拒绝等；若需要产品代码增加可测试接缝，另立设计并评审，不以测试名义改行为。
- 进入条件：DFX-01 审计被接受；针对要注入的路径写明预期状态、错误码与清理语义；主 Agent 批准新的 DFX 步骤设计；不要求启动 Windows Sandbox 或提权。
- 完成证据：新增测试能在故障注入时复现失败或断言恢复行为，`npm test --prefix plugin` 的实际输出、测试名称与路径；明确哪些是用替身模拟、哪些是真实调用，未证明的真实环境行为仍标未验证。
- 优先级档位及理由：第一档。它先把未验证的可靠性声明转为可重复的信号，后续改动才有可比较证据。
- DFX-02 分片：C-01a 的 G-01–G-12 已加入 `tests/sandbox.test.js` 与 `tests/host-lifecycle.test.js`，`npm test --prefix plugin` 36/36 通过（G-01–G-11 在 sandbox 测试，G-12 在 host 测试）；C-01b 的并行 `BUSY`、`closeConnectProcess` 超时、`mcpManager.list()` 抛错与 PID 复用仍未开始。
- 状态：C-01a 已完成（DFX-02，代码检视 PASS，主 Agent 验收通过）；C-01b 未开始；C-01 整体未完成。

### C-02 受控真实 Windows Sandbox 冒烟与恢复演练

- 受影响维度：可测试性、可靠性/可恢复性、兼容性。
- 证据或风险：`docs/archive/06-local-verification.md:207`、`223`、`244` 与 `README.md:94` 列出真实双 Host 并发生命周期、长时间空闲（超过 30 分钟）、多次失败重连和 host 重启后的认领未验证；T-07、R-08 也把它们记为未验证。单次记录不能作为长期保证。
- 建议范围：固定一份受控的真实环境清点、步骤与脱敏记录模板，覆盖 start → MCP connected → `cua_run_code` 与一次当前插件的窗口操作（UIA、窗口消息、截图）及宿主输入隔离确认 → stop → clean、restart、断线后重连、重复失败重连、两个 Host 争用同一状态目录的边界，以及一个明确时长的空闲观察；记录操作系统构建、版本、前置条件、每步结果和失败。测试不得记录真实 UUID、IP、token、会话或私有路径。
- 进入条件：可用且允许使用的 Windows 11 24H2+ 环境与 Windows Sandbox CLI；有明确需要在真实环境验证的范围；主 Agent 批准执行步骤和数据处理方式；接受可能出现真实沙盒状态变化。
- 完成证据：按步骤实际执行并保存的脱敏记录，包含日期、环境、成功或失败结果与失败后的恢复；不能把“手册写好”当作完成，也不能用 unit 测试替代；失败项进入后续候选而不是写成通过。
- 优先级档位及理由：第一档。它直接暴露当前测试无法覆盖的真实环境缺口，先于扩大功能或长期改进。
- DFX-02 分片：C-02a 的 `spikes/bridge-smoke/dfx-smoke.mjs` 与 [真实冒烟记录](../08-dfx-real-sandbox.md) 已完成；主 Agent 执行正向（`--idle-ms 60000`，退出 0）、受控负向（`--fail-after file`，退出 1 且清理确认）与 S-13 清理自检（退出 0），首次 S-04 `OSK_WINDOW_MISSING` 失败与修正见记录；C-02b 未开始。
- 状态：C-02a 已完成（DFX-02，代码检视 PASS，主 Agent 验收通过）；C-02b 未开始；C-02 整体未完成。

### C-03 诊断字段与错误展示的可区分性

- 受影响维度：可观测性/可诊断性。
- 证据或风险：O-01 至 O-04、O-07 显示持久状态有 `cleanupError` 而 `inspect()` 不提供该独立字段、UI 没有独立显示 `cleanupError` 或 `stateError`；F-03 与 F-06 中用户只能从拼接后的 `lastError` 读错误来源；没有诊断导出一键聚合版本、状态与最近错误。
- 建议范围：先设计只读诊断信息，明确 `stateStatus`、`status`、`lastError`、`stateError`、`wsbError`、`cleanupError` 与 `mcp.lastError` 的来源和在 UI 的展示方式；可以包含诊断导出，但必须定义脱敏、保留边界与不泄露 token。只做文档说明不改变能力，若要新增字段或 UI，另立行为设计。
- 进入条件：有具体排障场景或支持案例证明当前字段不可区分；列出要显示的字段与敏感信息评估；主 Agent 批准设计并通过设计评审。
- 完成证据：字段来源表与 UI/快照行为测试或页面实测；诊断导出若有，需要展示脱敏样例并证明不传 token；文档说明各层字段差异。
- 优先级档位及理由：第二档。它降低排障成本并减少误读错误来源，但不先于可重复验证和真实环境缺口。
- 状态：未开始。

### C-04 日志保留、轮转与敏感信息处理策略

- 受影响维度：可观测性/可诊断性、安全与可运维性。
- 证据或风险：O-05、O-06、O-08 与 S-08、S-11 显示运行日志无保留期/轮转；日志可能含 guest 路径、应用标题和账号名；`safeErrorText()` 只截断并替换 `Bearer` 字面量，不是完整 PII 清理；README 只能提示分享前人工检查。
- 建议范围：定义日志分类、保留天数或容量、轮转与删除触发、分享/导出前脱敏要求与人工检查责任；如果实现自动脱敏或轮转，必须指定哪些日志、哪些字段、哪些失败可见，并用测试覆盖保留与清理路径。`clean` 现有删除行为要保留。
- 进入条件：测得或明确磁盘累积或隐私风险；确定适用的隐私与数据保留要求；主 Agent 批准设计并评审安全影响。
- 完成证据：策略文本、测试或实际验证记录（如轮转/保留触发与删除结果）、脱敏前后样例与不泄露检查；只用文档提醒时不得声称已自动脱敏。
- 优先级档位及理由：第二档。它处理会随时间累积的风险；在没有保留/脱敏机制前，长期运行日志和分享行为不可靠。
- 状态：未开始。

### C-05 guest 可写范围收敛

- 受影响维度：安全与可运维性。
- 证据或风险：S-02、S-08 与 `README.md:83`、`plugin/docs/DETAIL.md:20` 显示 guest 可写整个 `runs/<runId>/out`，其中含 `dsh-home`、worker 与 supergateway 日志；workspace 只是交接目录，不是更小权限边界。当前单一用途下已由文档披露，但 guest 可改写日志。
- 建议范围：评估将 guest 只写限制到 workspace 或单独目录、把 dsh-home 和日志迁出可写共享的方案；更新 share 参数、worker 脚本、文档和测试，并保留 guest 必需的写入能力。属于行为/安全变更，不是 DFX-01 的实现。
- 进入条件：出现不可信 guest 内容、日志完整性或更小授权范围需求；安全设计评审；主 Agent 批准新的 DFX 步骤。
- 完成证据：share 参数测试、真实 sandbox 中 guest 写入边界验证（允许的写入成功、禁止的写入失败）、worker 仍能启动与收集日志、文档更新。
- 优先级档位及理由：第二档。已有风险被披露且对当前受信使用影响有限，但会累积，故放在可重复验证之后、跨环境矩阵之前。
- 状态：未开始。

### C-06 跨环境与版本验证矩阵

- 受影响维度：兼容性。
- 证据或风险：K-02、K-03、K-04、K-05、K-06、K-07 与 `docs/archive/06-local-verification.md:244` 显示 `network: firewall`、当前插件窗口操作与宿主输入隔离、前台/系统输入、真实深色主题与 390px 未验证；没有跨 Windows 版本、Node、DSH、supergateway 或网络模式的矩阵或自动环境探测结论。
- 建议范围：定义需要支持的 Windows 构建、Node/DSH/supergateway 版本、网络模式与 UI 组合，逐项记录已验证/未验证；为版本不匹配增加可读结论，必要时增加环境探测。没有明确支持需求的组合不写成承诺。
- 进入条件：有跨环境部署需求、目标环境清单或实际兼容性故障；能使用所需环境；主 Agent 批准验证范围与矩阵。
- 完成证据：带日期、环境和版本的矩阵，每个条目有实际执行证据或明确“未验证”；如果新增探测，需有拒绝不匹配环境的测试；未验证项保留不改写。
- 优先级档位及理由：第三档。它扩大覆盖但不会先修复当前单环境下的可靠性缺口；应在受控真实演练和日志/诊断问题之后处理。
- 状态：未开始。

### C-07 拆分较大的单文件模块

- 受影响维度：可维护性。
- 证据或风险：M-06 显示 `plugin/sandbox.js` 1485 行、`plugin/client.js` 962 行；测试依赖替换 controller 内部方法与伪造 Host。改动集中时检视成本高、耦合边界不清，但不是当前故障。
- 建议范围：按稳定职责拆分子模块（例如生命周期动作、锁与进程、状态/workspace 校验、客户端组件与状态 store），保持导出、行为与状态格式兼容；先确定拆分边界和命名，再迁移实现并保留现有测试。
- 进入条件：该区域仍有频繁改动或出现检视/合并困难的具体证据；主 Agent 批准纯重构设计；确认不改变协议、状态或用户可见行为。
- 完成证据：行为保持的重构、现有测试与新增结构测试通过、导出兼容核对、代码检视与大小/职责说明。
- 优先级档位及理由：第三档。长期维护收益明确，但不直接提升当前可测试性或修复已发现缺口。
- 状态：未开始。

### C-08 类型检查、lint 与 CI 静态门禁

- 受影响维度：可维护性、可测试性。
- 证据或风险：M-05、T-06 与 `plugin/package.json:7-9` 显示只有 `node --check` 与 `node --test`，没有类型检查、lint 或 CI；当前 36 项测试依赖手工运行，改动可能在没有自动回归的情况下进入。
- 建议范围：在保持现有 JS 行为不变的前提下评估 JSDoc 或类型检查、lint 配置和 CI 工作流（至少运行语法检查与 `npm test --prefix plugin`）；明确失败即阻断及本地命令；不把新增测试或平台矩阵伪装成已有覆盖。
- 进入条件：确定仓库和 CI 的归属与运行环境；主 Agent 批准工具与变更范围；类型检查先解决现有问题，不能大范围改动产品行为。
- 完成证据：配置与 CI 实际运行记录（通过和拒绝无效改动的样例）、本地等价命令；若有新增失败门禁，写明覆盖与限制。
- 优先级档位及理由：第三档。它防止回归但不直接修复当前缺陷；待在可重复测试和接口稳定之后投入，避免固化不稳定接口。
- 状态：未开始。

## 本次本地复核记录

以下为 2026-12-17 实现 DFX-01 文档时实际执行的检查；它们不是主 Agent 验收结论，也不替代独立代码检视和评审记录。

- `npm test --prefix plugin`：24 tests，24 pass，0 fail，退出码 0。环境 Node v26.15.0、npm 11.21.3。
- `node --check plugin\index.js`：退出码 0。
- `node --check plugin\sandbox.js`：退出码 0。
- `node --check plugin\client.js`：退出码 0。
- `docs/archive/design/dfx-01-baseline.sha256`：文件 SHA-256 为 `DFB11D8EB82452F724CEB42E2866D677D75E1CC7DE7B19B7E2065973894DBD02`；清单 23 条逐项复算 23 条一致，0 条不匹配。

## DFX-02 实现阶段本地复核记录

以下为 2026-12-17 实现 DFX-02 时实际执行的无沙盒检查；它们不是 C-02a 真机结果或主 Agent 验收结论。

- `npm test --prefix plugin`：36 tests，36 pass，0 fail，退出码 0。环境 Node v26.15.0、npm 11.21.3；`tests/sandbox.test.js` 29 项、`tests/host-lifecycle.test.js` 7 项。
- `node --check plugin\index.js`、`node --check plugin\sandbox.js`、`node --check plugin\client.js`：均退出码 0。
- `node --check spikes\bridge-smoke\dfx-smoke.mjs`：退出码 0。
- `node spikes\bridge-smoke\dfx-smoke.mjs --self-test-cleanup`：退出码 0；S-13 的 7 个内存场景通过（2 个已确认、5 个预期 `CLEANUP_UNCONFIRMED`），未创建 controller 或真实沙盒。
- C-02a 真机模式 `--idle-ms 60000` 与 `--fail-after file`：由主 Agent 在代码检视后执行；正向退出 0、受控负向退出 1 且清理确认，记录见 [08-dfx-real-sandbox.md](../08-dfx-real-sandbox.md)。
- `docs/archive/design/dfx-02-baseline.sha256`：文件 SHA-256 为 `676BF9CB28C50D7C666275FEBE64C4EAE4BA60C981EDE3A9DB2CFBC6BD7F6A17`；清单 32 条逐项复算 32 条一致，0 条不匹配。

## 限制与未决事项

- 本审计只覆盖上述日期和文件的现状，不运行 Windows Sandbox、不联网、不进行安全审计、性能基准或正式 DFMEA。
- 审计不改变 Step 03–05 的未触发状态（`docs/archive/plans/agent-windows-workspace.md:32-34`）；C-01a 与 C-02a 的 DFX-02 分片已完成并通过主 Agent 验收，C-01b、C-02b 与 C-03–C-08 仍未开始，进入开发前需新的设计、评审和主 Agent 确认。
- 未验证项和缺口不因本审计通过而消失；源码、测试或验证记录变化后，受影响条目要按模板重新判断。
