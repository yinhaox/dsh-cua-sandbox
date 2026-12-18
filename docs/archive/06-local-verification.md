# 验证记录（宿主机本地桥接 + 真实 Windows Sandbox）

日期：2026-12-17（Asia/Shanghai）。环境：Windows 11 专业版 build 26300，宿主机 DSH 0.3.0-rc.3，Node v26.15.0。
探测程序 `spikes/bridge-smoke/smoke-client.mjs` 使用与 DSH `mcp-client` 相同的 `@modelcontextprotocol/client` 2.2.0 和 `versionNegotiation: { mode: 'auto' }`、`capabilities: {}`。`cua-mcp` 是该 checkout 的 `dsh --profile cua-mcp`（`@modelcontextprotocol/server` 2.2.0）。

> **当前实现说明**：第 1–6 节是早期脚本/overlay 路线的验证记录，其中提到的 `cua-sandbox.ps1`、`host\start-cua-sandbox.ps1`、`host\stop-cua-sandbox.ps1`、项目内 `state\` 与生成的 overlay 已经移除或改为 `%DSH_HOME%\cua-sandbox`。当前使用过程见 [README](../../README.md)，当前架构见 [03-architecture.md](../03-architecture.md)；第 7 节是插件化重构后的实测记录。

> **脱敏说明**：本文出现的 `<guest-ip>`、`<sandbox-id>`、`<session-id>`、`<element-id>` 等均是占位符，不是原始值。复现实验的原始 `state\`（日志、token、overlay、会话日志）、测试用 DSH_HOME 与临时文件已删除；唯一保留的截图是脱敏后的 `docs/archive/evidence/osk-sandbox.png`（内容只有屏幕键盘）。文中 `state\runs\...`、`spikes\worker-script-test` 等是当时路径，现已不存在。

## 1. 桥接与协议

启动（宿主机回环，仅用于本地试验；真实部署在 guest 内）：

```
supergateway --stdio "dsh --profile cua-mcp" --outputTransport streamableHttp --stateful \
  --sessionTimeout 604800000 --port 18123 --host 127.0.0.1 --streamableHttpPath /mcp
```

观测：

- `client.connect()` 成功；**协商的协议版本是 `2025-11-25`**（DSH client 的 auto 协商与 supergateway stateful 路径给的是 legacy 会话，不是 2026-07-28）。
- `transport.sessionId` 是 UUID，稳定；`serverVersion = {"name":"dsh_cua","version":"0.3.0-rc.3"}`；`serverCapabilities = {"tools":{"listChanged":false}}`。
- `tools/list` 返回三个：`cua_get_api_reference`、`cua_run_code`（必填 `["code","description"]`）、`cua_reset`。
- `cua_get_api_reference` 返回完整 API 说明（Windows 版约 16,564 字符）。
- 在一个会话里连续两次 HTTP `tools/call`：第一次 `globalThis.__smokeMarker = 12345; inspect("marker set")`，第二次 `inspect(globalThis.__smokeMarker)` 得到 `12345` → REPL 状态通过 stateful 桥保持。
- `await cua.listApps()` 的观察可用（返回可见 app 数量 3；未记录窗口标题）。
- 无 token 或错误 token 的 `POST /mcp` 返回 HTTP 401；`GET /healthz` 返回 200。

⚠️ 早期失败：`cua_run_code` 在默认 `DSH_PERMISSION_MODE`（workspace-write）下报

```
sandbox-local: windows-acl workspace grant failed: Win32Error: SetNamedSecurityInfoW failed (Win32 5):
grantWrite(<PROJECT_DIR>\spikes\bridge-smoke\guest-env\workspace)
```

→ 设 `DSH_PERMISSION_MODE=danger-full-access` 后同一个 `cua_run_code` 成功。这对 guest 同样适用：VM 是一次性隔离边界，worker 允许以 danger-full-access 运行程序（`worker/start-cua-worker.ps1` 已设置）。

## 2. Window systemInput 开关

- 不改 profile 时 `await cua.getCapabilities()` 的 `systemInput: false`；API reference 说 "System input is disabled by the user in Computer Use settings, so you cannot request it."（`cua-mcp` 没有 ui-cua 设置 UI，provider 默认 `blockSystemInput` = true）。
- 在 `cua-mcp` profile 的 `cordis.patch.yml` 覆盖 provider 行：

```yaml
- id: cua-mcp-provider-windows
  config:
    agentPreset: ptc
    screenshotTarget:
      longEdge: 2048
      maxBytes: 2097152
    blockSystemInput: false
```

  重启该连接后：`getCapabilities().systemInput: true`，API reference 变成 "You can request system input." / system-input 说明。其它字段：`platform: windows`、`permissions: {accessibility: true, screenRecording: true}`、`appLevelAccessibility: false`、`keyboard: ['window']`、`sessionLocked: false`、`coordinateSpace: screenshot-pixels`、`browser: false`。
- DSH `cua-mcp` README 指出 profile 有 `cua-mcp-provider-windows` / `cua-mcp-provider` 行可覆盖（覆盖会替换整行 config，所以上面重述了 bundle 默认值）。`worker/cua-mcp.patch.yml` 就是这个覆盖；正式启动使用 `--patch` 叠加，不需要改 guest 生成的 profile 文件。
- 说明：此次只在 capabilities/guidance 层面验证 `systemInput: true`，未实际对宿主机窗口执行系统级鼠标键盘动作（避免干扰用户桌面）。

## 3. 自包含 worker runtime + guest 启动脚本（在宿主机模拟）

- 运行 `host\prepare-worker.ps1`：复制宿主 node.exe，`npm install` 安装 `@deepseek-ai/dsh@0.3.0-rc.3` + `supergateway@4.5.0` 到 `runtime/`。结果：`node v26.15.0`，`dsh 0.3.0-rc.3`，`supergateway 4.5.0`，`@deepseek-ai/dsh-cua-windows/native/bin/win-x64/dsh-cua-windows.exe` 存在。npm 打印 4 个未覆盖的 install scripts 警告（koffi/node-pty 等可选依赖）；本次 cua-mcp/Windows 路径启动正常，未验证 TUI/pty 相关功能。
- 用 `worker\start-cua-worker.ps1 -RuntimeDir runtime -RunDir <spikes/worker-script-test/run> -OutDir <spikes/worker-script-test/out> -Port 18125` 在宿主机模拟执行（参数覆盖了 guest 固定路径）。`run/launch-cua-mcp.cmd` 调用 runtime 里的 `node.exe ... dsh/lib/bin.js --profile cua-mcp --patch .../cua-mcp.patch.yml`。
- 结果：`worker.log` 记录启动与 pid，`supergateway.out.log` 显示 stateful、health endpoint、port 18125；`GET /healthz` 200；`smoke-client.mjs` 再次得到与第 1、2 节相同的工具/能力（**systemInput: true、sessionLocked: false**）并验证 marker 与 listApps。
- 以上先证明了脚本逻辑和 runtime 在宿主机非沙盒环境能跑通。真实 Windows Sandbox 的结果见第 6 节。

## 4. 宿主 DSH 的 mcp-client overlay 格式

- `dsh --profile web --patch <overlay> --dump-config` 用于静态组合检查。
- 初版 overlay 用 `- id: mcp-cua-sandbox / name: ... / config: ...` 直接被拒：`patch: entry "mcp-cua-sandbox" not found`。DSH 的 `--patch` 顶层是 loader patch 数组：新插件行要写在 `- insert:` 下（与官方 MCP 文档一致：`<DSH_CHECKOUT>/docs/user/guide/mcp-memory.md` 的 "Bring another MCP server"）。
- 正确形式（已通过 `--dump-config` 并在输出中出现 `mcp-cua-sandbox` 行）：

```yaml
- insert:
    - id: mcp-cua-sandbox
      name: '@deepseek-ai/dsh-mcp-client'
      config:
        serverName: cua
        transport: streamable-http
        url: http://127.0.0.1:18125/mcp
        headers:
          Authorization: 'Bearer <token>'
        toolCallTimeoutMs: 600000
```

`host\start-cua-sandbox.ps1` 生成的 `mcp-cua-sandbox.patch.yml` 已按这个形式写。工具名会是 `mcp__cua__cua_get_api_reference` / `mcp__cua__cua_run_code` / `mcp__cua__cua_reset`。

## 5. 6 分钟空闲后状态检查（通过）

`idle-test.mjs` 在同一个 MCP client/session 里：

- 16:56:18Z connected，协议 `2025-11-25`，sessionId `<session-id>`（stateful 桥接端口 18123，`--sessionTimeout 604800000`）。
- set：`globalThis.__idleMarker = "marker-idle6m"` → `set`。
- sleep 360 秒后（17:02:18Z）同一 session 再 `inspect(globalThis.__idleMarker)` → `marker-idle6m`，`passed: true`；顺带 `cua.getCapabilities().sessionLocked` = false。
- 结论：超过 supergateway 现代协议 continuation 的 5 分钟阈值后，legacy stateful 会话的 REPL 状态仍在。没有测试超过源码默认 30 分钟空闲（脚本已经设 7 天）或断线重连后的情况。

## 6. 真实 Windows Sandbox 端到端验证（已通过，2026-12-17 01:09–01:24）

### 6.1 环境变化与启动

- 01:03 左右复查：`HypervisorPresent=True`，VBS `Status: Running`，`Win32_OptionalFeature Controllable=1`（`Containers-DisposableClientVM` 已启用）；`WindowsSandbox.exe` / `WindowsSandboxClient.exe` 出现（build 26100.9949），Start 菜单有 `Microsoft.Windows.Containers.Sandbox`。启动一次 Sandbox 客户端后，`%LOCALAPPDATA%\Microsoft\WindowsApps\wsb.exe` 出现；`wsb --help` 列出 start/list/exec/share/stop/connect/ip。应用包：`MicrosoftWindows.WindowsSandbox_0.8.114.0_x64__cw5n1h2txyewy`（内部有 wsb.exe/wsb.dll）。
- 用 `host\start-cua-sandbox.ps1`（默认 `-MemoryMB 8192 -Network on`）直接跑通。console：
  - `Sandbox id: <sandbox-id>`
  - `Sandbox IP: <guest-ip>`
  - `CUA worker ready: http://<guest-ip>:8123/mcp`
- 状态文件：`state\runs\<run-id-1>\`；`startedAt 01:09:41`、`readyAt 01:10:03`（约 22 秒）；host overlay：`state\runs\<run-id-1>\mcp-cua-sandbox.patch.yml`。
- guest worker 日志（`...\out\worker.log`）：`user=<GUEST_MACHINE>\WDAGUtilityAccount`；`supergateway pid=4060`；stdout/stderr 日志文件 0 字节（未拿到输出，可能启动前/重定向缓冲；worker.log 有启动记录）。`qwinsta` 写到 out：session `<guest-session-name>`，WDAGUtilityAccount，ID 1，Active；`tasklist` 显示 node.exe 多个、dsh-cua-windows.exe、explorer.exe、dwm.exe 都在 Session 1。

### 6.2 MCP / CUA 实测（guest）

用 `spikes\bridge-smoke\smoke-client.mjs`，URL `http://<guest-ip>:8123/mcp`、token 取 `state\runs\<run-id-1>\run\token.txt`（注意 state 的 `runDir` 是 run 根目录，token 在 `run\` 子目录）：

- connected：协议 `2025-11-25`，server `dsh_cua` 0.3.0-rc.3；工具三个；`cua_get_api_reference` 成功（约 17,723 字符的向导版本）。
- `cua_run_code` 里 `inspect(await cua.getCapabilities())`：`platform:'windows'`、`permissions:{accessibility:true,screenRecording:true}`、`appLevelAccessibility:false`、**`systemInput:true`**、`keyboard:['window']`、`sessionLocked:false`、`coordinateSpace:'screenshot-pixels'`、`browser:false`。
- 在 guest 内连续 `cua_run_code` 的 marker `12345` 保持；`cua.listApps()` 初始是 `[]`（没有任何可见顶层窗口；explorer 壳在跑）。

### 6.3 在 guest 里真正操作窗口

`listApps` 为空时，用 wsb CLI 在 guest 内启动 OSK：

```
wsb exec --id <id> -r ExistingLogin -c 'cmd /c start "" C:\Windows\System32\osk.exe'
```

（`wsb exec` 只有退出码；用 `tasklist /v /fo csv > C:\cua-worker-out\tasklist.csv` 再读 out 共享确认 `osk.exe` PID 8436、Session 1、Window Title 屏幕键盘。）

之后：

- `cua.listApps()` 返回 `osk.exe` 与 `explorer.exe` 两项。`cua.getApp(info.id)`（id `C:\Windows\System32\osk.exe`）成功；`app.getWindows()` → `[{windowId:'197378', title:'屏幕键盘'}]`。
- `await win.getAccessibilityTree({maxElements:80,maxDepth:6})`：拿到 120 行树（Button Tab/Enter/空格/字母键等，带 elementId 如 `<element-id>` + automationId + patterns）。注意 `app.getWindow(windowId)` **需要 await**（返回 Promise<CuaWindow>），否则报 `win.getAccessibilityTree is not a function`。
- `await win.invoke('<element-id>')`（Button "7"）→ `{dispatched:true}`；随后重新 `getAccessibilityTree` 调小参数也成功（31 行）。
- `await win.getScreenshot()` 返回 image/png 块，1611x458，约 47–49 KB base64；`call-cua.mjs` 当时存到 `state\runs\<run-id-1>\shots\`（已删除）。脱敏保存的副本是 [`docs/archive/evidence/osk-sandbox.png`](evidence/osk-sandbox.png)；用 `read_image` 查看确认是 OSK 画面（字符键盘 UI）。
- `app.launch()`：先 `taskkill /im osk.exe /f` 停掉 OSK；`cua.getApp('{1AC14E77-…}\osk.exe').launch()` 返回 `{dispatched:true}`，8.9 秒的调用结束时 `app.getWindows()` 有 1 个窗口 `263084`（屏幕键盘），`getScreenshot` 成功 → app.launch 对 OSK 有效。
  - 但 `charmap`：`cua.findApps('charmap')` 找到 id `{1AC…}\charmap.exe`，`getApp().launch()` 返回 `{dispatched:true}` 后 15s 内 `getWindows()` 始终 `[]`；用 `wsb exec -r ExistingLogin -c 'cmd /c start "" C:\Windows\System32\charmap.exe'` 也不行（tasklist 里没有 charmap），可能该程序在 Windows Sandbox 内很快退出（charmap.exe 文件存在）。
  - Explorer：`cua.findApps('资源管理器').getApp().launch()` 也返回 dispatched:true 但 20s 内无窗口。说明 `app.launch` 的 AppID 兼容性不一致。

### 6.4 宿主鼠标/焦点不受影响

- 在宿主 PowerShell 用 `System.Windows.Forms.Cursor.Position` 读位置：guest 内执行 UIA invoke 的整个 `node call-cua.mjs` 调用前后，宿主 cursor 都是 `1242,1279`（unchanged true）。
- 另一次 guest 内 `win.click([50,250])`（默认 window-message 路线）→ `{dispatched:true, foregroundChanged:null}`；`win.mouseMove([60,250])` → `{dispatched:true, hoverRoute:'window-message', systemPointerMoved:false}`；宿主 cursor 前后仍 1242,1279。
- 用 `user32.GetForegroundWindow` 记录的宿主前台 HWND 在 guest UIA invoke 前后一致（同 263932，当时是 Windows Security 防火墙提示窗——它来自 00:59 本机本地 smoke 时 `supergateway --host 0.0.0.0` 触发的 Windows Defender 防火墙询问，已在 01:21 手动关闭该 PickerHost，无允许规则被点选）。
- 结论：**guest 内的后台窗口消息/UIA 操作不会改变宿主鼠标或前台窗口**——“不抢鼠标”的核心目标在真实 WSB 上验证通过。

### 6.5 前台激活/系统输入限制（重要）

- `app.activate()` 在 guest 中两次都抛 `ToolCallError: FOREGROUND_DENIED: Windows refused foreground access; ask the user to focus the target window`（一次在 OSK 由 wsb exec 启动，一次在 CUA `app.launch()` 启动之后）。这说明在 Sandbox 的 RDP 会话里、未由真实用户聚焦目标窗口时，CUA 的 SetForegroundWindow 路线被 Windows 拒绝。
- 影响：`useSystemInput:true` 的鼠标路径、`typeText`/`paste`/`scroll`（README：Windows 上这些始终系统输入）需要前景确认，当前在无人聚焦 Sandbox 窗口时不可用；UIA `invoke`/`getAccessibilityTree`/`getScreenshot`、窗口消息 `click`/`mouseMove`（系统指针不移动）实测可用。
- 如要使用系统输入路线，需要你在 Windows Sandbox 窗口内实际聚焦目标应用（这会把宿主键鼠送进 guest）；或只用 UIA（invoke/setValue 等）+ 窗口消息完成操作。

### 6.6 停止

`host\stop-cua-sandbox.ps1` 执行成功：`Stopped sandbox <sandbox-id>`；之后 `wsb list --raw` 返回 `[]`；state 归档 `state\last-stopped.json`，旧的 overlay 不再有效。运行结束（01:24）无正在运行的 sandbox。

### 6.7 真实宿主 DSH mcp-client 插件加载（连接级通过）

- 为了验证不是只有“手写 SDK 客户端”能连，用独立 DSH_HOME（`spikes\host-web\home`）启动了另一个宿主进程：
  `dsh --profile web --patch <run2 overlay> --no-open --port 3099`（先试 `dsh web --no-open --port 3099 --patch <overlay>`，DSH 报 `unknown option '--patch'` → 必须用 `--profile web --patch` 形式把全局选项放在 app 参数之前）。
- 新宿主起来后 `GET http://127.0.0.1:3099/` 返回 401 connect 页面（正常，需要 UI 配对）；其进程 pid 12156。`Get-NetTCPConnection -RemotePort 8123 -State Established` 显示两条来自 pid 12156 → `<guest-ip>:8123` 的 Established 连接（本机源地址 `<host-vnic-ip>`），说明 **DSH 的 mcp-client 插件确实连接了 guest 的 supergateway worker**。
- 该宿主没有 UI 配对、没发模型消息，所以尚未验证：模型实际看到 `mcp__cua__*` 工具、调用 `cua_run_code`、图像回传宿主模型。该宿主测试进程在验证后已停止（3099 端口关闭），run2 沙盒也已用 stop 脚本停止，`wsb list --raw` 为空；state 归档 `last-stopped.json`。

### 6.8 后续 launcher 优化验证（01:48–01:50，已通过）

- `.\cua-sandbox.ps1 start` 再次启动成功 → `.\cua-sandbox.ps1 verify` 输出 `connected: protocol=2025-11-25`、三工具、`capabilities: platform=windows sessionLocked=false systemInput=true accessibility=true screenRecording=true`、`verify: PASS`（exit 0）。
- `.\cua-sandbox.ps1 restart` 先 stop 再 start：得到新的 sandbox id / `<guest-ip>`，verify 再次 PASS；`status` 的 `worker health: HTTP 200`。
- `.\cua-sandbox.ps1 stop` → `.\cua-sandbox.ps1 clean`：`Removed state\ ...`，之后 `state` 目录不存在、`wsb list --raw` 为空。
- 这些操作的日志/state/token 已随 clean 删除；新增的 `verify-worker.mjs` 只打印协议、工具名和能力字段，不打印 token/IP。

## 当时仍待验证（部分已在第 7 节解决）

- 真实宿主 DSH `mcp-client` 插件里通过 model 调用 `mcp__cua__cua_run_code` 的整条对话链（插件连接已在 6.7 节实测；同 SDK/配置的 MCP 客户端已实测工具调用；还没在带 overlay 的宿主对话里发模型消息）。
- 超过 30 分钟空闲、跨 7 天/新回合、DSH Host 重启、桥接断线重连后的状态。
- `useSystemInput:true` 路线与 `typeText`/`paste`/`scroll`（被 FOREGROUND_DENIED 挡住，需用户先聚焦 guest 目标窗再测）。
- 多会话并发、长任务、沙盒重启后的旧 IP/overlay 失效处理。
- `-Network firewall` 模式（当前只实跑 `-Network on`）；guest 的 Smart App Control 关闭命令未跑。
- `app.launch()` 对 charmap/Explorer 的 AppID 兼容性问题。
- 宿主 DSH 的 mcp-client 图像 admission 到模型请求的最终展示（MCP 层已验证收到 image block 并保存；DSH mcp-client 源码 image admission 逻辑未通过真实模型跑；需要图片输入能力的模型）。

## 7. 插件化重构验证（2026-12-17，当前实现）

### 7.1 安装与加载

- `plugin_manager install_bundle` 用本地目录 `plugin` 安装 `@local/dsh-cua-sandbox`。首次加载失败的原因是 Node 的 `existsSync` 对 App Execution Alias `wsb.exe` 返回 false；改为默认通过 PATH 启动 `wsb.exe`、配置可覆盖 `wsbPath` 后，`set_plugin` 目标 `include:cua-sandbox` 返回 `application: applied`，插件行 `fiberPhase: active`。
- 页面注册了 `main` 的 `cua-sandbox` 页面、`sidebar.panellist` 的“Windows 沙盒”入口和 `conversation.composer.dock` 紧凑状态条。页面、状态条与 Agent 工具共用 `SandboxController` 和相同的状态来源。
- Host 插件运行时注册 `mcpManager` 条目 `cua_sandbox`；`cordis_inspect Tool.listTools` 可见 `windows_sandbox`，在 ready + 连接成功后可见三个 `mcp__cua_sandbox__*` 工具。

### 7.2 真实 Windows Sandbox：插件 UI 启动、停止、再次启动

- 在当前 DSH Web 窗口点击侧栏“Windows 沙盒”打开管理页，截图检查了 stopped → starting（阶段“正在创建 Windows 沙盒”）→ ready（连接中 MCP）→ 已连接 3 个工具的页面状态；停止过程中显示“正在停止”和阶段条，完成后显示已停止。
- 页面点击“启动沙盒”实际通过 `POST /cua-sandbox/action` 启动成功：`SandboxController` 完成 runtime 检查（已有）、UUID 命名 `wsb start`、IP、共享、会话、防火墙、worker 启动与 `/healthz`，`current.json` 为 ready；约 20–30 秒。
- 通过插件自动注册的 MCP 连接调用 `mcp__cua_sandbox__cua_run_code` 成功：guest `cua.getCapabilities()` 返回 `platform: windows`、`permissions.accessibility: true`、`permissions.screenRecording: true`、`systemInput: true`、`keyboard: ['window']`、`sessionLocked: false`；`cua.listApps()` 返回空数组（无可见顶层窗口）。
- 用独立 `verify-worker.mjs` 对同一 run 的 worker 验证：协议 `2025-11-25`、server `dsh_cua 0.3.0-rc.3`、3 个工具、abilities 同上、`verify: PASS`。在首次 MCP 会话冷启动尚未完成时，该脚本的连接也让工具同步成功，说明 worker 本身正常。
- 页面“停止沙盒”实际停止成功（wsb list 为空），随后 MCP 工具按预期从工具列表消失。再点“启动沙盒”得到**同一个 sandbox ID**、新的 `runId`，并再次连接三个工具。

### 7.3 唯一身份、幂等启动与 restart 修复

- `identity.json` 保存稳定 UUID，`wsb list --raw` 中只出现这个 ID 的一个环境。`start` 在已经 ready 时直接复用：调用前后 `runId` 相同，`wsb list` 仍是 1 个环境；不会新建第二个沙盒。
- 在页面测试“重启沙盒”时，内联确认的“取消”不会启动操作；“确认重启”会进入 restarting。首次实测发现 `wsb stop` 后立刻 `wsb start --id <same-id>` 会返回 `0x8037010F`（具有指定标识符的容器或虚拟机已经存在），即使 `wsb list` 已不再列出它。已加入针对该错误的 `waiting-for-release` 重试（等待 Hyper-V 回收，最长 60 秒，不更换 UUID）。
- 修复后再次 `windows_sandbox restart`：stop → 自动等待 → start 成功，返回 ready；ID 保持稳定、`runId` 改变。`windows_sandbox start` 在 ready 时仍幂等。
- 旧实现没有使用 `wsb start --id`，每次随机 ID；新的控制器在 `startNamedSandbox` 中固定传 `--id <identity UUID>`，并用跨进程 `operation.lock` 和 owner PID 防止两个 Host 同时管理。其他 `wsb list` 中的沙盒只以 `otherSandboxes` 返回，不停止、不接管。

### 7.4 页面交互状态与可见性（首轮手动操作版；主流程随后在 7.6 改为 Agent-first）

- 实测页面：运行为绿色徽标、已停止为中性色徽标（已将过浅的 idle token 改为 `label-secondary`）；启动/停止阶段操作条、失败信息、内联重启确认、内联清理确认均出现；取消重启不产生副作用。清理只在 stopped 时显示，确认后 `runs\` 与 `current.json` 删除、UUID 仍保留。
- 状态条在会话页面显示“Windows 沙盒 · 运行中/已停止”并可打开管理页；所有 UI 文本中英文。
- 由 `POST /cua-sandbox/action` 返回 202 并立即刷新；模型 `windows_sandbox start/restart` 等待完成再返回。`status` 响应为 `{ok:true,value}` 且无 token；操作过程中 `getStatus()` 还返回 `operation`。
- 权限检查：路由使用 `auth: 'required'`（需要已认证浏览器 peer），未添加无鉴权公开入口；状态字段不包含 token。

### 7.5 本轮未验证与注意事项

- 未实测两个 DSH Host 进程同时竞争生命周期操作的完整 UI 现场（锁和 foreign-owner 分支已实现）；用 Chrome 缩放触发 `<720px` 单列断点后检查了单列顶部布局（页头的块级堆叠、单列卡片），但未逐一验证到 390 CSS px，也未实拍真实深色主题（已检查全部颜色均通过 `--dsw-alias-*` token）。
- 未实测 `network: firewall`；未重新测试 `useSystemInput:true`、`typeText`/`paste`/`scroll` 以及 `app.activate()` 的 `FOREGROUND_DENIED` 限制（沿用第 6.5 节结论）。
- 首次启动时，若 DSH 宿主的目标 MCP 连接在 guest 冷启动完成前超时，manager 会自动重试；插件状态会显示 connecting/reconnecting，最多 180 秒的首连预算。页面在 Agent 工具失败状态旁提供“重连工具”，Agent 也可以调用 `windows_sandbox {action:'reconnect'}`。
- 交付前已通过插件 `stop` → `clean`：`wsb list --raw` 为空，`%DSH_HOME%\cua-sandbox` 仅剩 `identity.json`（稳定 UUID），无 `current.json`、`runs\` 或 token 文件；公开文档不写入真实 UUID、IP、token 或截图。

### 7.6 按用户反馈改为 Agent-first（2026-12-17 08:25–08:40）

- 用户反馈：不应该让用户自己启动/关闭，应该给 Agent 提供工具，由 Agent 启动。据此把主流程从“先点页面启动”改成“给 Agent 任务 → Agent 自己调用 `windows_sandbox {action:'start'}` → 使用 MCP 工具”。
- **工具调用等待 MCP 就绪**：`windows_sandbox start`/`restart`（以及 `reconnect`）在沙盒 ready 后会轮询 `mcpManager.list()`，直到 `cua_sandbox` 的状态是 `connected` 才返回（`mcpReadyTimeoutMs` 默认 240000）；这样返回后的下一次模型请求可以立刻调用 `mcp__cua_sandbox__*`，不会在连接尚未完成时读到 “Use these tools” 却调用到 unknown tool。`status` 保持立即返回。
- **Agent 入口始终存在**：`windows_sandbox` 是普通 Host 工具，沙盒未启动时也会出现在工具列表；新描述明确要求 Agent 在需要隔离 Windows 桌面时自己调用 `start`，不要请用户去点按钮。工具返回后下一模型步骤能看到三个 `mcp__cua_sandbox__*` 工具。
- **页面降级为状态与诊断**：删除页面主卡片里的启动/停止主按钮；顶部改为“交给 Agent”说明，主卡片加入“由 Agent 按需启动”的 callout、示例任务和 Agent 工具列表；所有手动 Start/Stop/Restart/Clean 折叠进 `<details>` 的“管理操作”。消息编辑器下方的状态条删除了快速启动按钮，只保留状态和打开指示箭头。
- **状态更准确**：`describe()` 在沙盒 ready 但 MCP 仍在 `connecting/reconnecting/starting` 时显示“工具连接中”，连接失败时显示“工具连接失败”，不再仅凭 `status === ready` 声称工具就绪；“starting” MCP 状态映射为连接中而不是 Unknown。重连按钮从折叠管理区移到 Agent 工具失败状态旁。
- **维护操作一致性**：Stop 也加入内联确认（停止同样丢弃 guest 状态）；确认出现时隐藏相邻操作行并把焦点移到确认按钮；`wsbAvailable === false` 时禁用 Start/Clean；管理区默认折叠。
- **实测（Agent 自己启动）**：先 `windows_sandbox clean` 并重载插件，让状态回到只有 `identity.json` 的待命状态；由本会话的 Agent 直接调用 `windows_sandbox {action:'start'}`。工具**等到**返回 `MCP tools: connected, 3 tools` 后才返回；紧接着下一步直接调用 `mcp__cua_sandbox__cua_run_code` 成功返回 `platform=windows, sessionLocked=false, systemInput=true`，无 unknown tool。这是一次完整的 Agent 启动、Agent 连接、Agent 操作链路。
- **UI 复测**：重新加载 DSH 页面，确认待命和运行中都显示 Agent callout 和折叠的“管理操作”；展开后是 Start/Stop/Restart/Clean；`确认停止` 用内联确认执行成功，状态回到“待命”。页面文案把“模型”改为“Agent”，工具标识移到 Agent 工具事实行。
- **最终状态**：本轮测试后再次 `stop → clean`，`wsb list --raw` 为空，状态目录只剩 `identity.json`，无 token、无 `current.json`、无 `runs\`。`stop/clean` 由模型工具还是页面 HTTP 发起走同一控制器。
- **仍未验证**：多个 DSH 进程同时竞争的实际现场；深色主题和真正 390px 宽度截图；`network: firewall`；系统输入/前台激活仍沿用 6.5 限制。

### 7.7 第二轮打磨：界面精简与 Agent 结果精简（2026-12-17）

- 用户要求“站在 Agent 使用角度考虑，设置界面精简一下”。据此把主页面从多卡片说明页压缩为**一张状态卡**：标题与一句副标题、状态徽标与状态说明、稳定沙盒 ID、Agent 工具状态（失败时带“重连工具”）、单行“交给 Agent 即可”的提示，以及折叠的“管理操作”。原“运行时/其他沙盒/日志路径”事实表、长说明章节、底部刷新按钮从日常界面移除；日志路径与刷新移入折叠的管理区，其他说明保留在 README 与插件详情中。
- Agent 工具结果也做了精简：`windows_sandbox status` 在待命时返回状态、ID 和一句下一步提示；`start` 返回 `ready`、ID、`CUA tools: connected (3)` 与“先调用 `cua_get_api_reference`，再调用 `cua_run_code`”，不再重复列出运行时/control-actions 等噪声字段。工具描述缩短并明确“需要时由 Agent 自己 start，不要请用户启动”。
- 移除未使用的 29 个中英文字典项；页面主组件不再构建旧 facts/sections 节点；`mcpBad` 重连按钮仍在 Agent 工具行失败状态旁。
- 实测：重载插件后，待命页面显示为精简卡片；展开“管理操作”看到 Start/Clean、状态路径和刷新，按钮与确认行正常。再次由 Agent 调用 `windows_sandbox start`，返回已连接的 3 个工具与精简摘要；`windows_sandbox status` 返回精简待命摘要。
- 本轮结束时再次通过工具 `stop → clean`，无运行中沙盒，状态目录只剩 `identity.json`。

### 8. 生命周期与一致性优化（2026-12-17 20:45–21:00）

- 新增 `tests/sandbox.test.js` 与 `tests/host-lifecycle.test.js`，使用 Node 内置 `node:test`，不启动 Windows Sandbox。`npm test --prefix plugin` 通过 14 个测试，覆盖：同进程两个 controller 的命名管道互斥和遗留坏锁文件、recover 锁内重读不覆盖新 ready、start 在旧沙盒停止后失败仍持久化 failed、清理未确认时保留 owner 与 `cleanupError`、损坏状态可 inspect 且可 clean、clean 后 shutdown 不重建 state、shutdown 等待 recover、`runProcess` 超时等子进程退出、孙进程持有 stdout 时超时仍能按时结算、运行时 manifest 版本及 BOM、Host 在 reconnect 与 stop 交错时不发布旧注册、卸载等待在途 token 读取、重复 reconnect 返回 BUSY、重连不接受旧 connected generation。`node --check plugin\index.js plugin\sandbox.js plugin\client.js` 通过。
- **锁**：互斥从 `operation.lock` 的“读 JSON + rename 回收”改为状态目录对应的 Windows 命名管道监听；`operation.lock` 只保留诊断 JSON。命名管道由操作系统在本进程退出时释放。
- **恢复与卸载**：`recover()` 也占用唯一 operation slot，持锁后重新读取 state 和运行列表。插件 dispose 时先置 disposed，再等待 `controller.shutdown()`、后台 actions 与 `reconcileTail`。新增测试用门控确认 shutdown 会等已接纳的 recover。
- **失败清理**：start 在停止旧环境前先写入带新 runId 的 starting 状态；统一的 try/catch 覆盖 runtime 准备和 run 文件创建。失败清理不确认时不清 owner，写 `cleanupError` 并抛出 `START_CLEANUP_FAILED`；失败状态写入错误也会单独报告。readState 损坏时 inspect 返回 `stateError`+failed，clean 无需成功解析 state。
- **进程与运行时**：`runProcess` 超时/取消对仍存活的主进程调用 `taskkill /T /F` 终止进程树；正常退出后在 `exit` 上留 1 秒排空窗口，超时/取消时用 5 秒兜底并销毁 stdout/stderr 管道，避免被孤儿孙进程持有的管道无限挂住 operation 与锁。wsb 调用传递 abort signal；`wsb connect` 有 spawn/error/exit 监听并在 stop 时等待/清理。`worker-runtime.json` 增加 schemaVersion 且校验 Node/DSH/supergateway 版本；PowerShell 5.1 写 JSON 带 BOM，Node 读取时去掉 BOM。首次真实 start 暴露了 BOM 导致 `runtimeReady()` 误判失败的问题；修正后 runtimeReady=true，start 正常，未重复下载。
- **Host MCP**：`requestReconcile()` 通过 `reconcileTail` 串行化并捕获 stateGeneration；每次 await 后校验 generation、operation 与最新 state。每次注册记录 `mountedSince`，`mcpStatus()` 只有看到 `connectedAt >= mountedSince` 的新 connected 才报告就绪；manager 旧 record 尚未异步 unmount 时显示的旧 connected 会被降为 starting。stop/restart/clean 开始时立即撤旧注册，start 复用旧 run 时保留原连接。浏览器 reconnect 只发起重建并返回 202，页面靠轮询；Agent reconnect 仍等待 connected。
- **页面**：页面与 Dock 共用一个 status store、一个 timer 和一个 AbortController；隐藏页面暂停轮询。轮询失败会把旧快照覆盖为“状态不可用/可能已过期”，显示真实错误，不再保留绿色运行中。确认框随 runId/updatedAt/operation/owner 变化关闭，确认按钮同样受 can* 约束；取消获得初始焦点，说明用 aria-describedby 关联。Dock aria-label 包含当前可见状态；reduced-motion 关闭动画。`actionError.value` 中携带的新快照现在会被客户端采用。
- **真实链路验证**：修正 BOM 后调用 `windows_sandbox start` 返回 ready、同一稳定 UUID、`CUA tools: connected (3)`；随后 `mcp__cua_sandbox__cua_get_api_reference` 与 `cua_run_code` 返回 `platform: windows`。调用 `stop` 后状态为 stopped、MCP 工具消失；再次 `start` 复用同一 UUID 并到 connected(3)，再次调用 guest capability 成功。界面刷新后显示“运行中”和“已连接 · 3 个工具”，展开管理区看到 Stop/Restart；点 Stop 后确认框出现，可访问性树显示焦点在“取消”，确认停止按钮的说明文本与按钮存在；取消后确认框消失。
- **损坏状态恢复**：沙盒已停止且状态文件删除后，临时把 `current.json` 写成无效 JSON。页面约 5 秒轮询后显示“需要处理”和实际 STATE_CORRUPT 错误，管理区只提供“清理本地数据”；点击确认清理后恢复待命，状态目录只剩 `identity.json`，`wsb list --raw` 为空。该测试数据是本次验证写入的，已清理。
- **仍有限制**：本轮没有用两个真实 DSH Host 进程同时操作，互斥由同进程双 controller 单测和命名管道语义验证；`current.json.ownerPid` 的进程存活判断仍基于 PID，极端 PID 复用可能让遗留 owner 被误判为活着的其他 Host（操作锁本身已由 OS 管道负责）。真实深色主题、精确 390px 宽度、firewall 模式、系统输入/前台激活、长时间空闲仍未复测。上一节 7.7 描述的是优化前的轮询和界面实现。
