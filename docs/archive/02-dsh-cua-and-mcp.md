# DSH CUA 与 MCP 侧资料摘要

来源：本机 DSH checkout `<DSH_CHECKOUT>`（0.3.0-rc.3，HEAD `d87fa15ef2c744cab21b4684eb7bd3d882c36a39`，master）里的 README 与源码，以及本机实跑结果。访问/实测日期 2026-12-17。

## `dsh --profile cua-mcp`

README：`<DSH_CHECKOUT>\packages\computer-use\cua-mcp\README.md`。本机 `dsh --profile cua-mcp --help` 正常，profile 目录 `%USERPROFILE%\.dsh\profiles\cua-mcp` 已存在。

- 它是一个**仅 stdio** 的 MCP server，供外部 MCP 客户端使用；不运行模型回合。
- 三个工具：
  - `cua_get_api_reference`：返回当前提供方注册的 `cua` API 说明（约 13,000 字符），不碰桌面、不运行程序。
  - `cua_run_code`：在连接持有的 Agent 的**持久 Node REPL 环境**里执行 TypeScript；全局 `cua` 对象可用；`inspect(...)` 输出文本或截图。参数沿用 DSH 的 `cua_run_code`（`code`, `description`, `timeoutMs`）；`sandbox_permissions`/`justification` 被拒绝。
  - `cua_reset`：取消当前程序、结束 REPL 进程（变量与对象句柄丢弃），保留 Agent 的原生连接、会话授权与保存的授权。
- 一个连接拥有一个 Agent：连接在 workspace 创建时建立 Agent；stdin 关闭后 Agent 释放并退出进程。多个程序**按到达顺序逐个执行**。`cua_run_code` 的环境变量与窗口对象只存在内存里。
- 启动环境变量（bundle patch 映射）：
  - `DSH_CUA_CONSENT`：`allow` 或 `elicit`（默认）。
  - `DSH_CUA_WORKSPACE`：必须是绝对目录；按 `workspace-write` 根处理。缺省是 `DSH_HOME/cua-mcp/workspace`。
  - `DSH_HOME`：profile/会话存储位置。
- 提供方由 profile patch 挂载：原生 Windows 行 `cua-mcp-provider-windows` 带 `agentPreset: ptc`、`screenshotTarget: { longEdge: 2048, maxBytes: 2097152 }`；macOS 行是 `cua-mcp-provider`。Windows ARM64 需在 profile patch 里指定 ARM64 `helperPath`（本机是 x64）。
- 已知限制（README）：
  - **“no client has driven a Windows desktop through this profile”** —— 还没人用真实 MCP 客户端通过该 profile 驱动过 Windows 桌面。
  - `elicit` 用 2025 MCP 请求模型；协商到 2026-07-28 的客户端会收到授权请求错误，应该用 `DSH_CUA_CONSENT=allow`。
  - `cua_run_code` 程序进程的启动期文件沙盒由 `DSH_PERMISSION_MODE` 决定（profile 的 sandbox-policy / workspace-write），不能通过工具参数提权。
  - 服务端不限结果文本，只受程序运行时 64 MiB 输出上限和客户端限制。
  - 工具描述还带着旧提权指引（会被拒绝）。
- 工具 `cua_run_code` 的截图会作为 MCP inline image 返回（`projection.ts` 用 provider 的 screenshotTarget）。

## `@deepseek-ai/dsh-mcp-client`

本机：`packages/mcp/mcp-client`，依赖 `@modelcontextprotocol/client` 2.2.0。

- 支持 `transport: stdio | streamable-http`；streamable-http 配置 `url` + `headers`。
- 工具注册名：`mcp__<serverName>__<tool>`。例如 `serverName: cua` → `mcp__cua__cua_run_code`、`mcp__cua__cua_get_api_reference`、`mcp__cua__cua_reset`。
- `serverName` 约束 `[A-Za-z0-9_-]{1,32}`，同一注册域唯一。
- `toolCallTimeoutMs` 默认 **60,000** ms（每次 tools/call 或 resource 请求）。README 也建议 CUA 程序通过 600s 超时。
- `toolLoading`: `eager`（默认）或 `on-demand`；如按需，模型需先 `mcp__<serverName>__load_tools`。
- 启动：`startupTimeoutMs`、`failOnStartupError`（默认 false）、`reconnect.{enabled,initialDelayMs,maxDelayMs,maxAttempts}`。README 提到断线/404 会重建会话；重连后的会话状态可能丢（原文：不保证旧会话状态）。
- 工具调用结果转为普通文本和图片：源码 `src/tools.ts` 处理 MCP `image` content block，验证 base64、MIME 后写入 durable attachment；前提是**当前模型路由声明图片输入**（`inputModalities` 含 `image`），否则该图片块变诊断文本。图片批量中任一张非法会让整批变文本诊断。
- MCP server 的 `instructions` 作为字面文本加入 system prompt；prompt 模板不支持。
- **不支持 elicitation**：源码/README 中没有 elicitation 处理；cua-mcp 因此需在 guest 设 `DSH_CUA_CONSENT=allow`。
- 配置格式参考 README 第 34–53 行；完整字段在 `<DSH_CHECKOUT>/docs/config-catalog.md` 的 mcp-client 段。

## 桥接候选

### supergateway（首选，Node）

仓库浅克隆：`references/repos/supergateway`（4.5.0，commit 见 INDEX）。README 在仓库根目录。

- 用法：`supergateway --stdio "<command>" --outputTransport streamableHttp ...`，默认 path `/mcp`，`--port` 默认 8000，`--host` 默认所有接口。
- 常用 flags：
  - `--stateful`：仅 stdio→StreamableHTTP；保留 legacy 会话。`--sessionTimeout` 默认 **30 分钟空闲**（源码 `src/cli.ts` 的 `defaultSessionTimeout` = 30*60*1000；README 的可读文本可能滞后写成 60000，以源码为准）。
  - `--apiKey` 或 `SUPERGATEWAY_API_KEY`：要求 `Authorization: Bearer <key>` 或 `X-API-Key`。
  - `--streamableHttpPath` 默认 `/mcp`；`--healthEndpoint` 可加健康检查。
  - `--logLevel`、`--logFormat`。
- 协议支持：README 说 stdio→Streamable HTTP 支持 legacy 和 2026-07-28（能协商时）。
- **stateful 的必要性**：`src/gateways/stdioToStatelessStreamableHttp.ts` 注释明确 stateless 模式（legacy）每个请求创建 transport+server 新实例，“to ensure complete isolation”；那会丢 cua-mcp 的 REPL 状态。stateful 模式才按 `Mcp-Session-Id` 保持一个子进程。
- **现代协议注意点**：stateless/stateful 两条路径都会把带现代协议头的请求交给 `modernRelayFor`（`src/lib/modernHttp.ts`）。该 relay 默认按请求建立子进程，用 continuation handle 在最多 5 分钟内保留（`CONTINUATION_TIMEOUT`/`RETAINED_CHILD_LIMIT` 在 `retainedChildren.ts`）。若 DSH client 与 cua-mcp 协商到 2026-07-28，长时间空闲后的下一回合是否还能保留 `cua_run_code` 的状态，必须实测。
- 安全：README 说明默认监听所有接口且无鉴权；远程访问必须 `--host` + `--apiKey`，或前置代理。我们的访客监听给宿主机访问，用随机 `--apiKey`（最好走环境变量）。

### mcp-proxy（备选，Python）

浅克隆：`references/repos/mcp-proxy`（0.15.2，commit 见 INDEX）。MIT。

- 支持“stdio to SSE/StreamableHTTP”与反向；stdio server 模式命令形如 `mcp-proxy --port 8080 -- <stdio command...>`；可配 `--host`、`--allowed-host`、`MCP_PROXY_AUTH_TOKEN`（Bearer 鉴权）、`--stateless`（默认 stateful）。
- 依赖 Python >= 3.10 及 `mcp>=1.30,<2` 等。Windows Sandbox 现成环境没有 Python；要额外带入 Python 运行时，比 supergateway 麻烦。
- 可作为 supergateway 协议/状态不满足时的对照方案。

### 自写桥（兜底）

用 `@modelcontextprotocol/server` + `@modelcontextprotocol/node` 的 Streamable HTTP 传输，写一个固定 session→单个 `dsh --profile cua-mcp` 子进程的小型 Node 桥。可控性最高，但需要自维护；只在两个现成桥都不满足状态要求时考虑。

## 本机 CUA 实测（宿主机，非沙盒）

把会话权限改为 danger-full-access 后，`await cua.getCapabilities()` 返回：

- `platform: 'windows'`, `permissions: { accessibility: true, screenRecording: true }`
- `appLevelAccessibility: false`, `systemInput: true`, `keyboard: ['window']`, `sessionLocked: false`
- `coordinateSpace: 'screenshot-pixels'`, `browser: false`
- `methods`：`getCapabilities, listApps, findApps, getApp, launchApp, activate, show, listWindows, getState, listActions, getActionSchema, performAction, invoke, mouseMove, toggleMouse, click, setValue, selectText, typeText, paste, pressKey, sendKeyEvent, scroll, drag, screenshot`

这是当前 CUA 在宿主机上可用的证据；与 Windows Sandbox 内 worker 的可用性无关（后者未验证）。

## 经 MCP 桥的本地实测补充（2026-12-17，详见 docs/archive/06-local-verification.md）

- 用与 DSH mcp-client 相同的 SDK 配置（client 2.2.0，ersionNegotiation: auto）连接 supergateway stateful → 协商结果是 **2025-11-25**，有 Mcp-Session-Id；不是上面担心的 2026-07-28。连续调用与 6 分钟空闲后 cua_run_code 状态都保持（结果见 06）。
- cua-mcp 默认（没有 ui-cua 设置 UI）把 lockSystemInput 当 true：getCapabilities().systemInput 是 false，API reference 说 system input 被禁用。用 worker\cua-mcp.patch.yml 覆盖 cua-mcp-provider-windows 并设 lockSystemInput: false（同时重述 agentPreset/screenshotTarget）后 → systemInput: true，guidance 也改为可以请求系统输入。
- 默认 DSH_PERMISSION_MODE（workspace-write）下 cua_run_code 在本机触发 windows-acl workspace grant 失败；设 danger-full-access 后成功。guest worker 脚本已经设 danger-full-access。
- supergateway 的 --healthEndpoint /healthz 200；无 token POST /mcp 401；--sessionTimeout 604800000。

