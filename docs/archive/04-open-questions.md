# 未解问题 / 实测清单（按优先级）

状态更新于 2026-12-17。

> 本文是早期调研阶段的清单，保留了当时的问题、命令和脚本文件名。当前实现已经改为 DSH 插件，使用说明见 [README](../../README.md)，架构见 [03-architecture.md](../03-architecture.md)，插件化后的实测见 [06-local-verification.md](06-local-verification.md) 第 7 节；文中 `host\start-cua-sandbox.ps1` 等脚本已删除。

**已解决（宿主机本地循环验证，详见 `06-local-verification.md`）**

- ✅ 协议：同样的 DSH `mcp-client` SDK 配置（client 2.2.0、`versionNegotiation.auto`）经 supergateway stateful 协商到 **2025-11-25**，有稳定 `Mcp-Session-Id`，不是 2026-07-28。
- ✅ REPL 状态跨多次 HTTP `cua_run_code` 调用保持（`globalThis.__smokeMarker=12345` → 后续 `inspect(...)` 得 12345）。
- ✅ `cua_get_api_reference`、三个工具、401 鉴权、`/healthz` 200 正常；自包含 runtime（node 26.15 + dsh 0.3.0-rc.3 + supergateway 4.5.0）与 `worker\start-cua-worker.ps1` 在宿主机模拟路径下跑通。
- ✅ `DSH_PERMISSION_MODE=danger-full-access` 绕过宿主上的 windows-acl workspace grant 失败（默认 workspace-write 会失败）。
- ✅ `blockSystemInput:false` 的 `cua-mcp-provider-windows` overlay 使 capabilities 的 `systemInput` 从 false 变为 true。
- ✅ 宿主 mcp-client overlay 需要用 `- insert:` 包裹；`dsh --profile web --patch … --dump-config` 验证组合成功。
- ⏳ 6 分钟空闲状态检查（结果见 06 末尾）；Windows Sandbox 内实际启动仍未验证。

**2026-12-17 01:09–01:24 真实 Windows Sandbox 端到端（已通过，详见 06 第 6 节）**

- ✅ `host\start-cua-sandbox.ps1` 完整跑通：`wsb start --config`（8192 MB、network on）→ ip <guest-ip> → share → connect → firewall → ExistingLogin 启动 worker → health → overlay；01:09:41 开始，01:10:03 ready。
- ✅ guest 内 MCP：协议 2025-11-25，三工具，capabilities `systemInput:true`、`sessionLocked:false`，system input guidance 存在。
- ✅ guest 内实际操作：wsb exec 启动 `osk.exe`（Session 1）→ `cua.listApps()` 看到 osk/explorer → `getWindows()` 窗口 197378「屏幕键盘」→ `getAccessibilityTree` 120 行 → `win.invoke('<element-id>')` → `{dispatched:true}` → `getScreenshot()` image/png 1611x458（约 47 KB base64），图片已查看。
- ✅ 宿主鼠标位置 1242,1279 在 guest UIA invoke / 背景 click / move 前后不变；宿主前台窗口在 guest invoke 前后同一 HWND。
- ✅ `app.launch()` 对 osk 有效（launch 后 1 个窗口、screenshot 成功）；charmap/Explorer 的 app.launch 未出窗口（兼容性问题）。
- ✅ `host\stop-cua-sandbox.ps1` 成功，`wsb list --raw` 清空，state → `last-stopped.json`。
- ❗ `app.activate()` 在 guest 返回 `FOREGROUND_DENIED` → `useSystemInput:true`、typeText/paste/scroll 等需要前台确认的路线未验证（需要用户聚焦 Sandbox 目标窗口）；UIA 与窗口消息路线可用。
- ❗ 宿主 DSH `mcp-client` 插件在真实模型对话中调用 `mcp__cua__cua_run_code` 尚未实跑（SDK 客户端实测已过、overlay `--dump-config` 通过）。

## P0 — 可能决定方案是否成立

1. **协议与会话状态跨调用、跨回合是否保持**
   - DSH `mcp-client` 用 `@modelcontextprotocol/client` 2.2.0，cua-mcp 用 server 2.2.0；两者都可能协商 2026-07-28。
   - supergateway 4.5.0 的现代协议路径（`modernHttp`）默认按请求用子进程/continuation 保留（最多 5 分钟空闲、64 个 retained 状态，README）；stateful 模式主要保留 legacy 会话。
   - 要验证：在同一次 host DSH 会话中，第一次 `cua_run_code` 设 `globalThis.marker = 42`，第二次 `inspect(globalThis.marker)` 应为 42；等 6 分钟、31 分钟、一个新回合后再试；窗口对象也要能跨调用保留。
   - 若失败：查是否可以强制客户端/服务端协商 legacy（2025-06-18）从而走 supergateway 的 stateful legacy session；或换 mcp-proxy（Python SDK 1.30.x）；或自写一个 session→单子进程的 Streamable HTTP 桥。
2. **`dsh --profile cua-mcp` 在 Windows Sandbox 里第一次能否启动**
   - guest 里要能创建 DSH_HOME、加载 profile patch、准备 win-x64 helper；cua-mcp 的 README 说未有人在 Windows 桌面通过它驱动过真实客户端。
   - 确认 helper 是 npm 包自带的 exe（不需要 .NET 10 SDK），guest 有 .NET Framework 4.8。
   - guest 内的 DSH `windows-acl` 程序沙盒会不会也遇到 `grantWrite` 失败（宿主本机曾因工作区 ACL 失败）；备选 `DSH_PERMISSION_MODE`/sandbox-policy 在一次性 VM 内放宽。
3. **宿主 → guest 的 TCP 路径**
   - `wsb start` 联网模式、`wsb ip` 的地址、访客防火墙入站规则、supergateway `--host 0.0.0.0` 监听。
   - 先手工测试 `Test-NetConnection <guest-ip> -Port 8123` 或 HTTP 请求；失败时试 firewall 模式或检查 profile 网络。
   - 不要忘记 token；不要把 8123 暴露到公网。
4. **真正的 Windows Sandbox 是否可在宿主机启用**
   - 本机目前固件虚拟化关闭、可选功能未启用、非管理员；见 `05-host-environment.md`。
   - 需 BIOS 开 VT-x/AMD-V、管理员启用 `Containers-DisposableClientVM`、重启、启动一次 Windows Sandbox 获取 `wsb` CLI。
   - 开启后再确认 `wsb --help`、`wsb list --raw` 的实际字段与本资料引用的 sandbox-mcp 观察一致（不同 Windows 版本输出可能不同）。

## P1 — 功能正确性

5. **截图能回到宿主模型**
   - `inspect(await win.getScreenshot())` 的 MCP image block 要被 DSH mcp-client 接受并持久化，且宿主模型路由 `inputModalities` 包含 `image`。
   - 检查模型是否真的看到图，而不是 “[image unavailable: …]” 诊断文本。
6. **超时**
   - 宿主 DSH 的 `mcp-client.toolCallTimeoutMs` 默认 60s，必须调大（如 600000）。
   - supergateway 默认 `--sessionTimeout` 30 分钟（stateful legacy）；跨回合空闲用 `--sessionTimeout` 调大（例如 7 天）。
   - cua-mcp 的 `cua_run_code` 自身 `timeoutMs` 与宿主工具超时要匹配。
7. **授权**
   - `DSH_CUA_CONSENT=allow` 只在 guest 内设置；宿主 `mcp-client` 不声明 elicitation。确认每次新启动 guest 不会弹无处可答的申请。
   - guest 默认应用授权是否可持久化（DSH_HOME 若在 guest 临时盘，关闭即丢，这可以接受）。
8. **多轮/多连接行为**
   - 同一连接的程序串行执行（cua-mcp README）；不需要宿主并发调用。
   - 重连或重新 initialize 会否替换 session、丢程序变量；换会话后是否要重建窗口对象。
   - 沙盒重新启动后的旧连接状态与 mcp-client 自动重连会不会串到新 guest。
9. **图片/坐标一致性**
   - screenshotTarget 是 `{ longEdge: 2048, maxBytes: 2097152 }`，截图缩放后的像素坐标与窗口坐标一致（cua 文档要求 inspect 的图就是程序观察的版本）。确认经 MCP 图片块往返后坐标仍一致。
10. **CUA 在 guest 的桌面状态**
    - `wsb connect` 建立的 RDP 会话要保持在 Default input desktop、非锁屏/非 UAC 安全桌面；CUA helper 的 `getCapabilities().sessionLocked` 应为 false。
    - 不要点击 guest 窗口；宿主键鼠不进 guest 就行。
    - CUA Windows 的 input-gap 策略在 guest 可能检测 `USER_ACTIVE`（只受 guest 输入影响，宿主输入应不算）。

## P2 — 产品化 / 运维

11. **IP 每次变化**：宿主 mcp-client 的 URL 是静态配置。方案：
    - 启动沙盒后解析 `wsb ip`，改 profile patch / 重载插件（需要知道 DSH 的 plugin 重载方式）；
    - 或宿主机上一个固定 TCP 端口的小 relay（Node `net.createServer`/已有工具），转给当前 guest IP:8123；
    - 或在 guest 内跑固定名称/静态 IP（未发现 Windows Sandbox 支持的配置项，不要依赖）。
12. **`wsb exec` 没有 stdout**：启动脚本要自己写日志到共享目录（例如 `C:\worker\logs`），宿主用 `wsb share` + 读取文件收集错误。退出码只能间接判断启动成功。
13. **一次性环境**：Node、DSH（含依赖）、supergateway 需要在宿主机预铺并只读共享；或首次启动时在 guest 内联网下载（会慢/可能被网络防火墙挡）。DSH_HOME 与 workspace 的位置要明确。
14. **资源**：Windows Sandbox 默认内存 4GB，DSH+Node+Chromium 类应用可能不够；候选 `MemoryInMB` 8192、vGPU Disable（稳定性）。
15. **恢复/清理**：宿主退出后 guest 是否仍运行；需要 stop 或等待沙盒自行关闭；避免遗留 8123 端口开放。
16. **与沙盒里 mcp-client 的进程边界**：宿主 DSH 只通过 HTTP 调用，不向 guest 注入代码；任何后续工具都应走该 MCP 通道。
17. **可选 fallback**：若 DSH CUA worker 不可行，可直接用 sandbox-mcp 的 `sandbox_*` MCP 工具（不同 API）；或自写 mcp→guest 的桥。`mcp-proxy` 是另一种 stdio→HTTP 桥。

## 记录实验结果的建议格式

对每个实验记录：

- 日期、宿主机 DSH 版本/commit、guest DSH 版本、supergateway/mcp-proxy 版本
- Windows build、`wsb` 版本（如 `wsb --help` 输出首行）
- 使用的 wsb 配置、启动脚本关键行、日志路径
- 实际 MCP initialize 的 negotiated protocolVersion、Mcp-Session-Id 是否稳定
- 工具列表与调用参数/耗时/结果摘要
- 宿主鼠标/焦点是否变化（人工确认）
- 失败时的原始错误文本（不要只写"不行"）
