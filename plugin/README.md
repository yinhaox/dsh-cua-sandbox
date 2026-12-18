# @yinhaox/dsh-cua-sandbox

为 DeepSeek Harness (DSH) 提供一个由 Agent 按需管理的 Windows Sandbox，并通过 DSH 原生 CUA MCP 操作隔离桌面。沙盒生命周期、MCP 工具接入、日志与清理由插件管理，不需要手工生成 overlay 或启动第二个 DSH。

## 安装

需要 DSH `>=0.3.0-rc.3` 和 Node `^24.22.3 || >=26.13.1`。

从 npm 安装到 DSH profile：在 DSH Web UI 的 **Plugins → Add plugin** 中输入 `@yinhaox/dsh-cua-sandbox`，或运行（将 `web` 换成你的 profile）：

```powershell
dsh plugin --profile web add @yinhaox/dsh-cua-sandbox
```

## 使用

安装后直接给 Agent 一个要在 Windows Sandbox 里完成的任务，例如“在 Windows 沙盒里打开屏幕键盘，确认它出现在隔离桌面，然后告诉我结果”。无需先打开页面或手动启动沙盒。

- `windows_sandbox` 工具支持 `start`、`status`、`stop`、`restart`、`clean` 和 `reconnect`。`start` 按需准备 worker、启动具名沙盒，并在 CUA MCP 工具连接成功后返回；对健康运行中的沙盒重复调用会复用同一 run。
- 随后 `mcp__cua_sandbox__cua_get_api_reference`、`mcp__cua_sandbox__cua_run_code` 和 `mcp__cua_sandbox__cua_reset` 可用。`cua_run_code` 的 `cwd` 是 guest 的 `C:\cua-worker-out\workspace`，对应宿主 `<stateRoot>\runs\<runId>\out\workspace`。
- 左侧 **Windows 沙盒** 页面显示状态、阶段、沙盒 ID 和工具连接状态；手动操作折叠在页面底部。
- 插件卸载或 DSH 退出时会停止自己拥有的沙盒；不会接管或停止 `wsb list` 中的其他沙盒。

## 环境与限制

- 需要 Windows 11 24H2+、启用的 Windows Sandbox 功能和 CLI，以及硬件虚拟化。非 Windows 不适用。
- 首次启动会准备约 0.8 GB 的 worker runtime，并可能耗时一到两分钟；当前验证范围与未验证项见[完整限制与验证记录](https://github.com/yinhaox/dsh-cua-sandbox/blob/main/README.md#已知限制)。
- `start` 报告的 workspace 是交给 guest 的共享目录，不是更小的权限边界：guest 可写整个 run 输出目录。只放需要交给 guest 的文件，使用后清理或停止沙盒。
- 日志可能包含 guest 内路径、应用标题等信息；分享前请检查。

包内[插件详情](docs/DETAIL.md)也可在 DSH 插件页查看。架构与完整文档见[仓库文档](https://github.com/yinhaox/dsh-cua-sandbox#readme)。

## 许可

[MIT](LICENSE) © 2026 yinhaox
