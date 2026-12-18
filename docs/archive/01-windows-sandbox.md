# Windows Sandbox 资料摘要

来源：Microsoft Learn 的 [Windows Sandbox CLI](https://learn.microsoft.com/en-us/windows/security/application-security/application-isolation/windows-sandbox/windows-sandbox-cli) 与 [Use and configure Windows Sandbox](https://learn.microsoft.com/en-us/windows/security/application-security/application-isolation/windows-sandbox/windows-sandbox-configure-using-wsb-file)，以及 sandbox-mcp 源码（commit 见 `references/INDEX.md`）。访问日期 2026-12-17。

## 版本与授权

- 需要 Windows Pro / Enterprise / Education；Home 不支持。
- `wsb` CLI 从 Windows 11 24H2 开始提供。
- 默认配置：联网（Hyper-V Default Switch）、vGPU 开启（非 Arm64）、音频输入开启、视频输入关闭、Protected Client 关闭、打印机重定向关闭、剪贴板重定向开启、最大内存 4GB。
- 每次启动是全新实例，关闭后虚拟机内文件、注册表、安装的软件全部丢弃。

## wsb CLI

| 命令 | 要点 |
|---|---|
| `wsb start [--config "<Configuration>…"]` | 创建并启动沙盒，返回 sandbox ID（`--raw` 为 JSON，ID 在 `Id` 字段） |
| `wsb list` | 列出当前用户的沙盒（raw JSON 是 `WindowsSandboxEnvironments[]`，取 `.Id`） |
| `wsb ip --id <id>` | 取沙盒 IP；raw JSON 的 `Networks[].IpV4Address` 是候选地址（sandbox-mcp 源码 `getIp`） |
| `wsb exec --id <id> -c <command> -r <ExistingLogin\|System> [-d <dir>]` | 在访客里执行命令；**只返回退出码，不支持获取进程 stdout/stderr** |
| `wsb share --id <id> -f <host-path> -s <sandbox-path> [--allow-write]` | 给运行中的沙盒共享一个宿主机目录（默认只读） |
| `wsb connect --id <id>` | 打开一个远程桌面窗口，之后才有交互桌面用户会话 |
| `wsb stop --id <id>` | 停止并释放 |

`wsb exec -r ExistingLogin` 需要存在活动用户会话；官方文档明确说先要建立远程桌面连接（`wsb connect`）。`-r System` 可以在没有登录会话时用。

## .wsb 配置要点（可选；也可以是 `wsb start --config` 的字符串）

- `<Networking>Enable|Disable</Networking>`：默认 Enable（创建虚拟交换机接入虚拟网卡）。禁用后宿主机无法通过 TCP 访问访客，只能用共享文件夹。
- `<MappedFolders>`：在 LogonCommand **之前**映射；`HostFolder` 必须存在；`ReadOnly` 默认 false；Win11 23H2 起路径可用环境变量。
- `<LogonCommand><Command>…</Command></LogonCommand>`：登录后执行一条命令；复杂逻辑放进映射进来的脚本。
- `<ProtectedClient>Enable</ProtectedClient>`：额外的 AppContainer 隔离，可能限制剪贴板。
- `<MemoryInMB>`、`<vGPU>`、`<ClipboardRedirection>`、`<AudioInput>`、`<VideoInput>`、`<PrinterRedirection>` 均可在配置里关掉。

## sandbox-mcp 中已验证的启动顺序（可作为自动化脚本参考）

源码位置：`references/repos/sandbox-mcp/src/core.js`。

1. `wsb start --config <XML>` → 拿 `Id`。
2. 轮询 `wsb ip --id <id> --raw` 直到拿到 IPv4。
3. `wsb share` 三个目录：agent 只读、in 只读、out 可写（`--allow-write`）。
4. `spawn('wsb.exe', ['connect','--id',id])` 打开一个独立窗口；轮询 `wsb exec -r ExistingLogin -c "cmd /c exit 0"`，直到返回 0（表示登录会话可用）。
5. 需要联网控制时，用 `wsb exec -r System` 执行：
   `netsh advfirewall firewall add rule name=sbx-agent dir=in action=allow protocol=TCP localport=<port>`
   （它的 `firewall` 模式还会 `netsh advfirewall set allprofiles firewallpolicy blockinbound,blockoutbound`，只留下该入站规则。可选。）
6. 用 `wsb exec -r ExistingLogin -c "cmd /c start /min powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File <guest>\agent.ps1 <args>"` 在交互会话里拉起访客内脚本。
7. 宿主机直接通过 TCP 连 `http://<guest-ip>:<port>` 调访客里的 agent。
8. `wsb stop --id <id>` 销毁。

要点与限制（sandbox-mcp 源码/README 的观察，不是 Microsoft 文档）：

- 已经有一定数量沙盒存在时，再 `wsb start` 会失败；该项目直接报 "Windows allows only one"。
- `wsb start` 后立即 `wsb stop` 有时会留下问题；sandbox-mcp 会等待并重试一次 start。
- 访客内没有 winget、Microsoft Store、记事本、终端等；有 Windows PowerShell 5.1 与 .NET Framework 4.8。
- `wsb connect` 打开的远程桌面窗口如果被聚焦，宿主机键鼠会送进访客 —— CUA 执行期间不要点进去。
- 在 Windows Sandbox 内部运行的程序以 `WDAGUtilityAccount` 身份、管理员权限工作。

## 网络

- 默认 `Networking` 为 Enable：访客通过 Hyper-V Default Switch 拿到私有 NAT 地址，宿主机可访问（sandbox-mcp 的 `on`/`firewall` 模式都走 TCP）。
- 访客防火墙默认可能拒绝入站连接；上面第 5 步的入站规则是 sandbox-mcp 的做法。
- `wsb exec` 不能取 stdout，所以控制通道必须用网络（或共享文件夹轮询，如 sandbox-mcp 的离线 mailbox 模式，约 100ms 一次往返）。
