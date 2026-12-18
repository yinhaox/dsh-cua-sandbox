# 来源索引

访问日期：2026-12-17（Asia/Shanghai）。外部网页通过 web_fetch 读取，GitHub 仓库另做浅克隆放于 `references/repos/`。

`references/repos/` 中的浅克隆仅用于调研，已被仓库忽略、不会入库。需要复核时，请按下方表格中的 GitHub URL 与 commit 自行取得对应版本；这些克隆不是使用本插件的前置条件。

## Microsoft Learn（官方）

| 资料 | 链接 | 用途 |
|---|---|---|
| Windows Sandbox command line interface | https://learn.microsoft.com/en-us/windows/security/application-security/application-isolation/windows-sandbox/windows-sandbox-cli | `wsb start/list/exec/stop/share/connect/ip` 的参数与限制（exec 无 stdout；ExistingLogin 需活动会话） |
| Use and configure Windows Sandbox | https://learn.microsoft.com/en-us/windows/security/application-security/application-isolation/windows-sandbox/windows-sandbox-configure-using-wsb-file | `.wsb` / `--config`：Networking、MappedFolders、LogonCommand、ProtectedClient、MemoryInMB、vGPU、剪贴板/音频/视频等；默认联网使用 Hyper-V Default Switch |
| Windows Sandbox overview（搜索结果片段） | https://learn.microsoft.com/en-us/windows/security/application-security/application-isolation/windows-sandbox/ | 支持版本（Pro / Enterprise / Education）；未逐页精读 |

注：Microsoft Learn 页面内容会更新；上述摘要基于 2026-12-17 抓取。

## DSH 本机源码与文档（只读引用，未修改 DSH checkout）

DSH 版本 0.3.0-rc.3，checkout `<DSH_CHECKOUT>`，HEAD `d87fa15ef2c744cab21b4684eb7bd3d882c36a39`。

| 文件 | 关键内容 |
|---|---|
| `packages/computer-use/cua-mcp/README.md` | cua-mcp 三工具、持久 REPL、consent/workspace env、provider 配置、已知限制（含 “no client has driven a Windows desktop through this profile”） |
| `packages/computer-use/cua-mcp/src/index.ts`（及 server.ts/consent.ts） | stdio server、`StdioServerTransport`、DSH_CUA_CONSENT/WORKSPACE、连接生命周期（grep 结论） |
| `packages/mcp/mcp-client/README.md` | 传输/字段/超时（默认 60,000ms）、工具命名 `mcp__<serverName>__<tool>`、图片投影、不支持 elicitation |
| `packages/mcp/mcp-client/src/tools.ts` | MCP image content 的 base64/MIME 校验、attachment 保存、图像准入（模型需声明 image 输入） |
| `packages/mcp/mcp-client/src/transport.ts` | `StdioClientTransport` 与 `StreamableHTTPClientTransport` 构造；没显式设置协议版本 |
| `packages/mcp/mcp-client/package.json` | `@modelcontextprotocol/client` 2.2.0 |
| `packages/computer-use/cua-mcp/package.json` | `@modelcontextprotocol/server` 2.2.0 |
| `packages/computer-use/cua-windows/README.md` | Windows CUA 语义：窗口级 UIA、后台输入、useSystemInput、已知限制、helper 安装（x64 包内自带；源码 checkout 需 .NET 10 SDK） |
| `packages/computer-use/cua/README.md` | cua 对象 API、consent、cua_run_code、截图、held inputs |
| `packages/computer-use/cua/src/*` | cua_run_code 的运行时拥有者、权限与工具注册（grep 结论） |
| `docs/subsystems/computer-use.md` | Computer Use 子系统概览 |
| `docs/subsystems/sandbox.md` | Windows ACL 进程沙盒只限文件效果、partial enforcement；网络与进程可见性不在 vocabulary 里 |
| `packages/sandbox/sandbox-local/src/index.ts` | windows-acl 错误文案、write grants（本次早期失败的证据） |
| `docs/config-catalog.md` | 生成的配置目录（mcp-client / cua 等字段） |

本机 `dsh --profile cua-mcp --help`、`dsh --version`、`cua.getCapabilities()` 的输出见 `docs/05-host-environment.md`。

## 外部 GitHub 项目（已浅克隆）

`git clone --depth 1`（supergateway、mcp-proxy 用 `--filter=blob:none --sparse`，只保留 src/README/清单）。克隆时的 commit：

| 本地路径 | 项目 | 版本 | Commit | 许可 | 备注 |
|---|---|---|---|---|---|
| `references/repos/sandbox-mcp` | https://github.com/shanselman/sandbox-mcp | 1.2.0 线 | `57db757610cc9bd937786c8db608868a92d09d68` (2026-11-15) | MIT | Windows Sandbox 自动化的先例：`sbx` CLI + MCP；读到 README、`src/core.js`（wsb 调用、IP 解析、share、connect、防火墙、ExistingLogin 启动） |
| `references/repos/supergateway` | https://github.com/supercorp-ai/supergateway | 4.5.0 | `dbaabab4c0f3c29932baad43df695824d0073d48` (2026-12-16) | MIT | README、package.json、src/cli.ts、src/cliOptions.ts、src/gateways/stdioToStatefulStreamableHttp.ts、stdioToStatelessStreamableHttp.ts、src/lib/modernHttp.ts 等 |
| `references/repos/mcp-proxy` | https://github.com/sparfenyuk/mcp-proxy | 0.15.2 | `b669f07818d45166004a62f4dd0854ca44d945c5` (2026-12-01) | MIT | README、pyproject.toml；Python 桥备份 |

### 关键代码位置（sandbox-mcp）

- `src/core.js:121-127`：`listSandboxes()`、`getIp()`，解析 `wsb ... --raw` 输出。
- `src/core.js:300-401`：`startSandbox()`：单实例检查、`wsb start --config`、等待 IP、share 三个目录、`wsb connect`、轮询 ExistingLogin、加防火墙规则、启动 guest agent、等待 desktop ready。
- `src/core.js:349-354`：需要交互会话，`wsb connect`。
- `src/core.js:356-371`：TCP 防火墙规则与 guest 内启动进程的命令行样例。
- `src/core.js:121-137`：`configXml()` 默认禁用剪贴板/打印机/音频/视频、启用 ProtectedClient、可选 MemoryInMB。

### 关键代码位置（supergateway）

- `src/cli.ts:8-10`：`defaultSessionTimeout = 30 * 60 * 1000`。
- `src/cliOptions.ts:125-153`：`--apiKey`、`--stateful`、`--sessionTimeout`、`--protocolVersion` 说明。
- `src/gateways/stdioToStatelessStreamableHttp.ts:137-155`：stateless 每个请求新建 transport/server 的注释；`modernRelayFor` 分支。
- `src/gateways/stdioToStatefulStreamableHttp.ts:142`：stateful 也优先 `modern?.handle(req,res)`。
- `src/lib/modernHttp.ts:195-238`：modern continuation / retained child 逻辑。
- `src/lib/retainedChildren.ts`：`CONTINUATION_TIMEOUT`、`RETAINED_CHILD_LIMIT`（README 说 5 分钟/64 个状态）。

## 其他网页

| 资料 | 链接 | 备注 |
|---|---|---|
| supergateway README（网页） | https://github.com/supercorp-ai/supergateway | 与本地 clone 的 README 相同；网页内容 4.5.0 时代 |
| mcp-proxy README（网页） | https://github.com/sparfenyuk/mcp-proxy | 与本地 clone 的 README 相同 |
| Windows Sandbox 版本/授权问答（搜索片段） | https://learn.microsoft.com/en-us/answers/questions/3881428/i-have-a-problem-with-optional-features-of-windows | 支持版本列表；仅参考 |

## 已抓取但未单独保存的搜索

- 搜索 “Windows Sandbox wsb CLI Microsoft Learn start ip exec” → 官方 CLI 页
- 搜索 “Windows Sandbox networking host access guest port” → Microsoft Q&A 关于 default internal networking、Windows Sandbox 内默认 NAT；sandbox-mcp 的 TCP 实测更有说服力
- 搜索 “supergateway stdio streamable http port mcp” → supergateway 仓库
