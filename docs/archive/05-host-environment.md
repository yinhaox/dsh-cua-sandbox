# 本机环境检查（2026-12-17）

用途：判断能否在这台机器上做 Windows Sandbox 的 CUA worker 原型。

> 本文是早期环境调研记录；其中“HypervisorPresent False”等是当时快照，后来环境已满足 Windows Sandbox 条件。当前安装与使用方式见 [README](../../README.md)。

## 基本系统

| 项 | 观测 |
|---|---|
| OS | Microsoft Windows NT 10.0.26300.0；注册表 Caption `Microsoft Windows 11 专业版`，Version 10.0.26300，BuildNumber 26300 |
| 机型 | <machine model> |
| 用户 | `<HOST>\<user>`；`IsInRole(Administrator)` = **False** |
| HypervisorPresent | **False** |
| systeminfo | `Virtualization-based security: Status: Not enabled`；`Hyper-V Requirements: VM Monitor Mode Extensions: Yes`，**`Virtualization Enabled In Firmware: No`** |

## Windows Sandbox 状态

| 检查 | 结果 |
|---|---|
| `Get-Command wsb` | 不存在 |
| `wsb --help` / `wsb list` | 术语无法识别 |
| `Test-Path C:\Windows\System32\WindowsSandbox.exe` | **False** |
| `Get-StartApps` 名字含 Sandbox/沙盒 | 无 |
| `Get-WindowsOptionalFeature -Online -FeatureName Containers-DisposableClientVM` | 需要提升（未测状态） |
| `Get-AppxPackage -AllUsers *Sandbox*` | 拒绝访问（未测） |
| `HKLM:\...\Component Based Servicing\Features\Containers-DisposableClientVM` | 不存在（未启用） |
| `C:\Windows\servicing\Packages` 中 `*DisposableClientVM*` | 存在多个包（例如 `Containers-DisposableClientVM-merged-Package~31bf3856ad364e35~amd64~~10.0.26100.9818.mum` 等） |

判断：**版本满足 24H2+，但 Windows Sandbox 可选功能未启用；且固件虚拟化关闭，即使启用功能也无法启动沙盒。**

### 需要用户/管理员做的步骤

1. 重启时进 BIOS/UEFI，打开 Intel VT-x / AMD-V（<OEM> 的参数名可能叫 Virtualization Technology / SVM）。
2. 管理员 PowerShell：`Enable-WindowsOptionalFeature -Online -FeatureName Containers-DisposableClientVM -All`，然后重启。
3. 从开始菜单打开一次 Windows Sandbox、关闭（让 Store 版 Sandbox 更新，装出 `wsb` CLI）。`wsb` 可能需要重新打开终端 / 检查 PATH。
4. 用 `wsb --help`、`wsb list --raw` 确认。

## DSH 与 Node

| 项 | 值 |
|---|---|
| node | v26.15.0 |
| pnpm | 11.28.5 |
| dsh | 在 `%USERPROFILE%\scoop\apps\nodejs-lts\current\bin\dsh`，`dsh --version` → 0.3.0-rc.3 |
| DSH checkout | `<DSH_CHECKOUT>`，branch master，HEAD `d87fa15ef2c744cab21b4684eb7bd3d882c36a39` |
| DSH_HOME | `%USERPROFILE%\.dsh` |
| DSH_PROFILE | `web` |
| 已有 profiles | `cua-mcp`, `fish`, `web` |
| `dsh --profile cua-mcp --help` | 正常，显示 stdio MCP server 用法（cua_get_api_reference/cua_run_code/cua_reset；`DSH_CUA_CONSENT=allow`、`DSH_CUA_WORKSPACE`） |

## 本机 CUA 实测

当前会话文件策略已被改成 danger-full-access（approval 关闭）。执行 `const caps = await cua.getCapabilities(); inspect(caps)` 返回：

```json
{
  "platform": "windows",
  "permissions": { "accessibility": true, "screenRecording": true },
  "appLevelAccessibility": false,
  "systemInput": true,
  "keyboard": ["window"],
  "sessionLocked": false,
  "methods": ["getCapabilities", "listApps", "findApps", "getApp", "launchApp", "activate", "show", "listWindows", "getState", "listActions", "getActionSchema", "performAction", "invoke", "mouseMove", "toggleMouse", "click", "setValue", "selectText", "typeText", "paste", "pressKey", "sendKeyEvent", "scroll", "drag", "screenshot"],
  "coordinateSpace": "screenshot-pixels",
  "browser": false
}
```

备注：之前 workspace-write 下 `cua_run_code`/`pwsh` 曾因 `sandbox-local: windows-acl workspace grant failed: SetNamedSecurityInfoW failed (Win32 5)` 无法启动；改成 danger-full-access 后 CUA 查询成功、pwsh 也可用了（本目录即为此模式下创建）。这个失败是宿主 DSH windows-acl 沙盒的工作区授权问题，与 guest 内的 CUA 无关，但提示 guest 内也可能遇到同类 ACL 问题（见 04 #2）。

## 2026-12-17 01:03 后的环境变化（Windows Sandbox 已可用）

- `Win32_ComputerSystem.HypervisorPresent` 从 False 变为 **True**；`systeminfo` 显示 `Virtualization-based security: Status: Running`、`A hypervisor has been detected`；`Win32_DeviceGuard.VirtualizationBasedSecurityStatus=2`，`SecurityServicesRunning={0}`。
- `Win32_OptionalFeature Containers-DisposableClientVM` 的 `InstallState=1`（Enabled）。
- `C:\Windows\System32\WindowsSandbox.exe` 与 `WindowsSandboxClient.exe` 出现（FileVersion `10.0.26100.9949`）；`Get-StartApps` 有 `Windows Sandbox`（AppID `Microsoft.Windows.Containers.Sandbox`）。
- 应用包：`C:\Program Files\WindowsApps\MicrosoftWindows.WindowsSandbox_0.8.114.0_x64__cw5n1h2txyewy\`（含 wsb.exe、wsb.dll、WindowsSandboxServer.exe、WindowsSandboxRemoteSession.exe 等）。
- 启动过一次 Windows Sandbox 客户端后，`%LOCALAPPDATA%\Microsoft\WindowsApps\wsb.exe` 出现；`wsb --help` 列出 start/list/exec/share/stop/connect/ip；`wsb list --raw` → `{ "WindowsSandboxEnvironments": [] }`（当时没有运行中的沙盒）。
- 之前“固件虚拟化关闭、无 wsb、可选功能未启用”的阻塞已解除；我们随后用 `host\start-cua-sandbox.ps1` 真实启动成功（见 `docs/archive/06-local-verification.md` 第 6 节）。

备注：本地 smoke 时 `supergateway --host 0.0.0.0` 在宿主机 00:59 触发了 Windows Defender 防火墙询问（PickerHost / “Windows 安全中心”窗口）；在 01:21 关闭了该提示，没有点“允许”。后续宿主机本地 smoke 应绑定 `127.0.0.1`。guest 内由 `wsb exec -r System` 预加防火墙规则，没有出现该提示。
