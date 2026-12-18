# 插件架构

状态（2026-12-18）：当前实现是 DSH 插件 `@yinhaox/dsh-cua-sandbox`；本机 `web` profile 的本地 link 已迁移到该包名。旧的 `cua-sandbox.ps1`、`host\start-cua-sandbox.ps1`、`host\stop-cua-sandbox.ps1` 和手工 overlay 流程已删除；此前脚本阶段的历史验证保留在 [归档验证记录](archive/06-local-verification.md) 第 1–6 节。

## 拓扑

```
宿主 DSH Web Host
  ├─ plugin/index.js：路由、windows_sandbox 工具、mcpManager 注册
  │    └─ plugin/sandbox.js（SandboxController）
  │         ├─ <DSH_HOME>\cua-sandbox\identity.json → 稳定 UUID
  │         ├─ current.json / operation.lock / runs\<runId>\
  │         └─ wsb.exe：start --id <uuid> / ip / share / connect / exec / stop
  │
  └─ ctx.mcpManager.register('cua_sandbox', …)   （仅 ready 时注册）
       └─ @deepseek-ai/dsh-mcp-client（streamable-http）
            Authorization: Bearer <per-run token>
            http://<guest-ip>:8123/mcp
                      │ Windows Sandbox 私有 NAT
                      ▼
Windows Sandbox（稳定 UUID 的具名环境）
  └─ supergateway（stateful，sessionTimeout 7 天，/healthz）
       └─ stdio: launch-cua-mcp.cmd
            └─ node …\dsh\lib\bin.js --profile cua-mcp --patch cua-mcp.patch.yml
                 └─ cua-mcp-provider-windows → dsh-cua-windows.exe → guest 桌面
```

宿主 CUA 工具（`cua_run_code` 等）和沙盒 MCP 工具（`mcp__cua_sandbox__*`）是两套独立连接。模型调用后者时只操作 Windows Sandbox 的桌面，不使用宿主 CUA。

## 同一次安装的唯一身份

- `SandboxController.getSandboxId()` 在状态目录创建一次 `identity.json`，内容为随机 UUID；之后所有启动都把这个 UUID 作为 `wsb start --id <uuid>`。
- Windows Sandbox/Hyper-V 把该 UUID 当作环境 ID；同一个 ID 已有容器/VM 时返回 `0x8037010F`。控制器在 stop 后复用这个 ID 时，会专对这个错误等待最多 60 秒，让 Hyper-V 完成回收，不会每次重启换一个新沙盒。对已经 `ready` 且 `/healthz` 健康的沙盒，`start` 直接返回，保留同一 run 和 MCP 会话。
- 生命周期锁由每个状态目录对应的 Windows 命名管道提供：`net.createServer().listen(pipeName)` 被系统保证只有一个监听者，进程关闭时管道自动释放，因此不需要根据 JSON 内容和 PID 猜测“死锁”。`operation.lock` 仅写持锁者的 PID/instanceId/token/action，作为 `BUSY_OTHER_HOST` 的诊断信息，不参与原子创建或删除。`current.json` 的 `ownerPid`/`ownerInstanceId` 决定谁拥有运行中的沙盒；非 owner 的 UI 只能查看，不能 stop/restart。插件卸载时 owner 会停掉自己管理的沙盒，干净退出后新 Host 可直接复用遗留的 healthy 状态。
- `wsb list` 中除本插件 UUID 以外的 ID 只作为 `otherSandboxes` 展示，不参与 start/stop/clean。旧脚本和手工沙盒不在这套锁和 UUID 之下，因此不会被误接管。

## 状态与持久化

状态目录默认 `%DSH_HOME%\cua-sandbox`（配置 `stateDir` 可覆盖）：

| 文件 | 内容 |
|---|---|
| `identity.json` | `{"version":1,"sandboxId":"<uuid>"}`，永久保留，clean 不删除 |
| `current.json` | `version`、`sandboxId`、`status`、`phase`、`runId`、`runRoot`、`ownerPid`、`ownerInstanceId`、`ip`、`port`、`startedAt`、`readyAt`、`stoppedAt`、`error`；**无 token** |
| `operation.lock` | 生命周期互斥锁；仅操作期间存在 |
| `runs\<runId>\run\` | 该次运行的 `token.txt`、`launch-cua-mcp.cmd`、`cua-mcp.patch.yml` |
| `runs\<runId>\out\` | guest 的 worker 日志、supergateway 日志、guest DSH_HOME 与 workspace |
| `prepare-runtime.log` | 首次自动准备运行时最近的输出，clean 会删除 |

`status` 的取值：`stopped`、`starting`、`ready`、`failed`。当进程正在执行操作时，状态路由还返回 `operation: {action, phase, startedAt}`；状态文件损坏或格式不支持时返回 `stateError`（`status` 为 `failed`），而不是让整条状态路由抛 500。页面与状态条现在通过客户端一个共享状态 store 订阅同一份 `/status` 结果：只有一个定时器和一个在途请求，页面不可见时暂停，空闲且连接正常时为 5 秒，操作或 MCP 过渡期加快到 1.2 秒。`wsb list` 仍有 900 ms 主机侧缓存；共享客户端轮询后不再依赖它合并两个组件的重复请求。

## Workspace 数据流

- `plugin/sandbox.js` 集中定义 guest 输出根 `C:\cua-worker-out`，并由此派生 guest workspace `C:\cua-worker-out\workspace`。`start` 的 `wsb share` 用该常量把 `<runRoot>\out` 可写映射为 guest 输出根；启动 worker 的命令显式传入 `-OutDir C:\cua-worker-out`，`start-cua-worker.ps1` 在 `OutDir` 下创建 `workspace` 并把它设为 `DSH_CUA_WORKSPACE`，因此 `cua_run_code` 的 cwd 与摘要中的 guest workspace 一致。
- `inspect()` 在快照中提供 `workspace: { hostPath, guestPath }` 或 `null`。只有最终 `status === 'ready'`、`listed === true`、`wsbAvailable === true`、`operation === null` 且 `owner.ownedByThisProcess === true` 时，才进一步要求 state 存在、`runId` 为非空且安全的 Windows 单段名称（拒绝尾随点/空格、仅点/空格、非法字符与 `CON`/`NUL`/`COM1` 等保留设备名）、`runRoot` 为绝对路径且规范化后等于 `path.join(runsRoot, runId)`（Windows 下不区分大小写），然后返回 `hostPath = join(runRoot, 'out', 'workspace')` 与常量 `guestPath = C:\cua-worker-out\workspace`；否则 `workspace` 为 `null`。该校验不读取、创建或探测目录，也不改写不满足条件的旧 state。
- `inspect()` 只从一致观察发布 `workspace`：每次读取 state 与 running list 后核对 `stateRevision`（state 写入、operation 开始/结束时递增）和 `operation`；观察期间有变化就重试，最多 3 次，operation 非空或仍不一致时 `workspace` 为 `null`。因此 stop 等操作在两次 await 之间开始并完成时不会发布旧 ready 状态的路径。
- 健康 ready 上再次 `start` 复用同一 run，路径不变；`stop` 或失败后的下一次 `start` 生成新 runId 与 runRoot，摘要显示新路径。operation 进行中（start/stop/restart/clean/recover）、非 owner 或 foreign、未确认 listed、`wsbAvailable=false`、stopped/failed 时不发布 workspace；`recover()` 认领 ready 状态后按同一规则重新出现。
- Agent 的用法：host 在 `hostPath` 写入输入文件，guest 的 `cua_run_code` 用 Node `fs` / `child_process` 在同一目录读写并运行命令，host 再从 `hostPath` 读取结果。
- `modelSummary(snapshot)` 只读取 `snapshot.workspace` 与 `snapshot.mcp`，不自行拼路径。ready 时先输出 CUA 工具状态，再在 `workspace` 非空时输出 `Workspace host: …`、`Workspace guest: …`（MCP 为 connecting/reconnecting/failed 时也输出）；仅当 `mcp.state === 'connected'` 且 `workspace` 非空时输出含 `Node fs and child_process` 的使用提示，随后输出 connected 分支的 stop 提示。非 ready 状态不输出任何 workspace 路径。

## 生命周期

`SandboxController.begin(action)` 与后台的 `recover()` 都通过同一个 `beginOperation()` 同步占用唯一 operation slot，`tail` 覆盖到失败清理结束；并行调用会得到 `BUSY`。`shutdown()` 会等待这个已接纳的操作（包括 recover）结束，所以卸载后不会再写状态或挂载 MCP。每个生命周期操作在 `withLock()` 内执行：

1. **start**：读取并复用已有 healthy 的 `ready` 沙盒；否则停止同 UUID 的遗留环境，按需运行 `host/prepare-worker.ps1` 准备 runtime。创建 `runs\<runId>\{run,out}`，写该次运行的 token/patch/launch 脚本；`wsb start --id <uuid> --config <xml>`；等待 `wsb ip`；`wsb share` 四个目录（runtime/worker/run 只读，`out` 可写到 guest `C:\cua-worker-out`）；`wsb connect` 打开交互会话；等待 `ExistingLogin`；加 guest 防火墙端口；启动 `start-cua-worker.ps1`（显式 `-OutDir C:\cua-worker-out`）；轮询 `http://<ip>:<port>/healthz`；保存 `ready`。任一阶段失败都会停止自己刚启动的沙盒、写 `failed` 与 `error`，日志保留。
2. **stop**：拒绝非 owner；`wsb stop --id <uuid>` 并轮询 `wsb list` 直到 ID 消失；写 `stopped`（保留最后 runId）。
3. **restart**：同一个锁内先 stop 再 start，保留 UUID；若 Hyper-V 尚未释放旧环境，进入 `waiting-for-release` 并重试 start。
4. **clean**：只有本插件 UUID 不在运行列表时允许；删除 `runs\`、`current.json`、`prepare-runtime.log`，保留 `identity.json`。不会因为别的沙盒在跑而拒绝清理自己的旧日志。
5. **reconnect**：不重启沙盒。有入口时调用 `mcpManager.restart('cua_sandbox')`；否则卸载并重新注册。

`shutdown()` 会设置 `closed`、中止可取消的 start/restart/recover 等待、等当前操作退出，再执行一次受管 stop；stop 或 clean 已在运行时不会被取消，已经 clean 且之后没有新状态写入的实例在卸载时不会重新创建 `current.json`。停止未确认或失败状态无法写入时会把错误向上传给 effect 清理，而不是只记日志后报告成功。`recover()` 是同一个 operation 队列的一员，取得跨进程锁之后才重新读取 `current.json` 与 `wsb list`：无主但 healthy 的 `ready` 状态会认领并重挂 MCP；残留的已停止/失败环境的同 UUID 沙盒会被 stop；其他进程拥有的状态不做任何变更。锁内重新读状态避免了锁外旧快照覆盖新 start 的情况。

## MCP 动态接入

- Host 插件 `inject = ['tools', 'webServer', 'mcpManager']`，不需要静态 `mcp-client` 行。
- `reconcileMount()` 串行读取 `current.json` 与 token：只有 `status === 'ready'` 且 `ownerInstanceId` 是当前控制器、且控制器没有正在执行的操作时才 `ctx.mcpManager.register('cua_sandbox', { transport:'streamable-http', url, headers, toolCallTimeoutMs: 600000, startupTimeoutMs: 180000, toolLoading:'eager' })`。每次请求捕获一个 `stateGeneration`，每次 `await`（状态、token、二次状态确认）之后都重新核对 generation 与 operation；过期请求不会注册或释放新请求拥有的句柄。运行身份由 `runId|ip|port` 组成；新运行或 IP 改变会先 dispose 旧注册，再注册新 endpoint。stop/restart/clean 开始时会先撤下旧工具；start 复用健康旧 run 时保留现有 MCP 会话。
- 模型看到的工具名：`mcp__cua_sandbox__cua_get_api_reference`、`mcp__cua_sandbox__cua_run_code`、`mcp__cua_sandbox__cua_reset`。stop/failed/clean 后注册被 dispose，工具消失；不再需要 `dsh --patch`。
- `windows_sandbox` 是普通 Host 工具（`host:'independent'`），action 为 `status|start|stop|restart|clean|reconnect`。这是 **Agent 的主入口**：启动前始终可见的工具描述同时说明隔离 Windows 桌面、per-run 共享工作区，以及 connected 后通过 `cua_run_code` 的 Node `fs`/`child_process` 处理 guest 文件与 CLI 工作；当前 host/guest workspace 路径只在进程拥有 ready、running 沙盒时由 `start`/`status` 摘要给出。描述要求 Agent 在需要时自己调用 `start`，不需要用户先打开页面。`start`/`restart` 除了等待控制器操作结束，还会轮询 `mcpManager.list()` 直到 `cua_sandbox` 变为 connected（默认最多 `mcpReadyTimeoutMs = 240000`）才返回；这样下一次模型请求会同时看到并可以调用三个 MCP 工具，不会出现“工具说明说可用但调用返回 unknown tool”的窗口。等待只对 connecting/reconnecting/starting 继续，其余 terminal/unmounted 状态立即返回。页面里的同一组操作走 HTTP，只返回启动中的 snapshot，由 UI 轮询（不阻塞页面）；浏览器 reconnect 只撤下并重建注册后立即返回 202，不再让一个 HTTP 请求挂 240 秒，Agent 的 reconnect 仍可等待连接完成。
- `mcpStatus()` 读取 `ctx.mcpManager.list()` 中 `cua_sandbox` 的实时 `status`，页面用它显示“已连接 · 3 个工具 / 连接中 / 重连中 / 失败”。每次注册记录 `mountedSince`；manager 在旧实例异步 unmount 完成前可能仍把旧记录报告为 connected，只有 `connectedAt >= mountedSince` 才把 connected 当作本次注册的就绪，否则降为 starting，避免重连/重启后的工具调用落到旧连接。重连按钮出现在 Agent 工具一行的失败状态旁；只有 MCP 状态不是 connected/connecting/reconnecting/starting 时才显示。

## 浏览器接口与界面

Host 注册两条 `webServer.register({ kind:'exact', auth:'required' })` 路由：

- `GET /cua-sandbox/status` → `{ ok:true, value: snapshot }`；方法错误 405。
- `POST /cua-sandbox/action` body `{action}` → 202 `{ ok:true, value: snapshot }`；参数错误 400、忙/被其他 Host 拥有 409；响应不缓存。`auth:'required'` 让 WebServer/Connection 只接受已认证的浏览器 Peer 并应用 Host/Origin 检查。

浏览器端由 `plugin/client.js` 通过 `window.__ModuleLoader__.load` 注入，注册：

- `main` 的 `cua-sandbox` 页面（侧栏 `sidebar.panellist` 的 id/order/label 同源）；
- `conversation.composer.dock` 的紧凑状态条：状态点、状态文案、打开指示箭头；整条点击打开管理页（`ctx.layout.selectPanel`）。它不提供启动按钮，只显示状态（待命/运行中/工具连接中/处理中）。

页面保持为一张紧凑的状态卡：标题和一句“由 Agent 按需启动”的副标题、状态徽标、一句状态说明、稳定 UUID、Agent 工具状态（失败时旁边出现“重连工具”）、单行 Agent 用法提示，以及折叠的“管理操作”。旧版的运行时/日志事实行、长说明段落和“使用提示”章节已移出日常界面，保留在文档和插件详情中。阶段进度与失败信息只在需要时出现；ready 但 MCP 尚未 connected 时显示“工具连接中”，连接失败时显示“工具连接失败”。状态轮询失败时把旧快照标为“状态不可用/可能已过期”，Dock 也显示不可用，并显示实际错误信息而不是误报“DSH 未运行”。手动 Start/Stop/Restart/Clean 与本地状态路径、刷新按钮折叠在 `<details>` 的“管理操作”里（`summary` 可键盘聚焦）；Stop/Restart/Clean 的确认绑定快照（runId/updatedAt/operation/owner 变化或状态读取失败会关闭确认），危险确认按钮不会自动聚焦，说明通过 `aria-describedby` 关联。状态条按钮的 aria-label 包含当前状态。所有颜色来自主题 `--dsw-alias-*` token，使用 `color-mix` 生成浅色底；字体粗细不超过 500；布局在 720px 断点改为单列；`prefers-reduced-motion` 下关闭旋转/进度动画。页面和状态条通过 `createStatusStore()` 共享快照、错误、pending、notice、定时器和 AbortController，最后一个订阅者卸载或标签页隐藏时停止轮询并取消在途请求。

## 安全与资源

- 每个 run 生成 256-bit 随机十六进制 token，写入只读共享的 run 目录；guest 的 supergateway 以 `SUPERGATEWAY_API_KEY` 读取，HTTP `/mcp` 校验 Bearer。token 不写入 `current.json`，也不出现在 UI 状态、模型工具摘要或 README。
- `wsb share` 只映射 runtime（只读）、worker 脚本（只读）、该 run 的 run 目录（只读）与 `<runRoot>\out`（可写）；不映射宿主用户目录。整个 `out` 目录对 guest 可写，除 `workspace` 外还含 `dsh-home`、worker/supergateway 日志等；`workspace` 是约定的工作目录，不是缩小的权限范围。只把明确需要交给 guest 的文件放入共享目录。
- worker 的 env 仍为 `DSH_CUA_CONSENT=allow`、`DSH_PERMISSION_MODE=danger-full-access`；这是 guest 内部的 VM 隔离设定，不能用于宿主 CUA。`worker/cua-mcp.patch.yml` 覆盖 provider 的 `blockSystemInput:false` 并保留默认截图限制。
- `ProtectedClient` 开启，剪贴板/打印机/音频/视频重定向关闭，vGPU 关闭，Networking 开启（`network:on` 默认）。`network:firewall` 命令路径仍存在但**未实测**。
- 错误文本写入前经 `safeErrorText` 截断到 4000 字符并把 `Bearer …` 替换掉；错误摘要由 UI 以纯文本渲染，不使用 `dangerouslySetInnerHTML`。
- `workspace` 只从当前控制器校验过且观察一致的持久状态派生；host 路径不接受工具参数或模型文本输入，也不在摘要中拼接。`runId` 必须通过安全的 Windows 单段名校验（拒绝尾随点/空格、仅点/空格、非法字符与保留设备名），`runRoot` 为绝对路径且在 `runsRoot` 内匹配后才发布 `hostPath`；其他情况返回 `null` 且不改写状态，不执行 stat 或目录创建。详细条件见上文 Workspace 数据流。
- 文档、示例与测试只使用占位符（如 `<runId>`、`<hostPath>`）和系统临时目录，不记录真实用户名、UUID、IP、token、会话 ID 或私有路径。工具摘要不包含 token；workspace 路径与 Sandbox ID 来自当前运行状态。

## 依赖版本

- DSH 0.3.0-rc.3（宿主 checkout master `d87fa15ef2c744cab21b4684eb7bd3d882c36a39`）
- `@modelcontextprotocol/client` 2.2.0（MCP 协商结果 `2025-11-25`，见验证记录）
- supergateway 4.5.0，profile `cua-mcp` 内置 `@deepseek-ai/dsh-cua-windows` helper
- 插件自身零运行时 npm 依赖，仅用 Node 内建模块；`plugin/package.json` 没有执行脚本。

## 测试与语法检查

当前测试共 36 个（`npm test --prefix plugin`，不启动 Windows Sandbox）：`tests/sandbox.test.js` 29 个、`tests/host-lifecycle.test.js` 7 个。覆盖控制器的 workspace 发布条件、guest 输出根绑定、恢复/停止/失败后的路径变化、观察期间 stop 完成时的重读、Host 摘要的 connected/connecting/failed/stopped 行为，以及 DFX-02 G-01–G-12 故障注入（脱敏、状态保存/清理失败、waitFor 超时与已取消信号、非 owner、其他沙盒不被停止、运行中 clean 拒绝、不健康 ready 替换、recover、shutdown 取消在途 start、Host 缺少 worker token 的 load-failed）。语法检查逐文件执行：

```powershell
node --check plugin\index.js
node --check plugin\sandbox.js
node --check plugin\client.js
node --check spikes\bridge-smoke\dfx-smoke.mjs
```

DFX-02 C-02a 的手动真实 Windows Sandbox 冒烟不进入 `npm test`，入口为 `node spikes/bridge-smoke/dfx-smoke.mjs`（默认 `--idle-ms 60000`；`--fail-after file` 为验收用负向；`--self-test-cleanup` 为无沙盒内存自检）。命令、清理规则与 2026-12-18 主 Agent 实测记录见 [08-dfx-real-sandbox.md](08-dfx-real-sandbox.md)。

## 质量门禁与证据范围

后续步骤按 [归档的 DFX 审查与门禁](archive/plans/dfx-gate.md) 使用 [设计模板](design/template.md)；当前 DFX 结论、范围与候选见 [当前 DFX 状态摘要](07-dfx-audit.md)，逐项证据与故障模式见 [归档完整审计](archive/07-dfx-audit-full.md)。审计只采信 `plugin/`、`host/`、`worker/`、`tests/`、README、本架构文档、验证记录以及被条目直接引用的其他项目文档；`references/`、`spikes/` 与生成的 `runtime/` 不作为本插件已实现能力的证据，单次真实沙盒验收也不代表长期保证。DFX-02 C-02a 的真机实测记录见 `docs/08-dfx-real-sandbox.md`；其范围是一次受控单 controller 冒烟，不代表长期或双 Host 保证。

## 旧流程（已删除）

此前 `host/start-cua-sandbox.ps1` 与 `host/stop-cua-sandbox.ps1` 通过随机 `wsb start` ID 和生成 `mcp-cua-sandbox.patch.yml` 工作。该路径需要重启带 overlay 的 DSH，不能保证同一安装只有一个 UUID，且失败不留清晰 UI 状态。当前插件取代了它们；历史验证里出现的 `state\...`、`.ps1` 命令与 overlay 仅是当时的记录，现在不再存在。`host/prepare-worker.ps1` 是唯一保留的宿主 PowerShell 脚本，由控制器从插件里调用。
