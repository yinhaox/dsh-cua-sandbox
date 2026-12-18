# Windows Sandbox 作为 Agent 工作环境：总体目标与门禁

状态：已完成（2026-12-17）

## 总体目标

把当前“生命周期管理 + 隔离桌面 CUA”的插件演进为 Agent 能直接完成混合任务的隔离 Windows 工作环境：

1. Agent 能由自然语言任务自行启动沙盒并在需要时停止，不需要用户先打开页面。
2. Agent 能发现当前 run 的主机工作区与 guest 工作区，在 guest 中读写文件、运行命令、启动带参数的程序，然后用 CUA 验证 GUI，并把结果文件带回主机。
3. Agent 能判断何时该用 CUA、何时用 guest 内 Node API；不把 `wsb` 子命令原样堆成工具，不暴露任意宿主机共享、其他沙盒 ID 或 guest IP。
4. 每一步保持一个稳定 UUID、串行生命周期、插件卸载清理、默认最小暴露和现有精简页面；新增能力必须有自动化测试、真实 Sandbox 验证与可回退的非目标。

## 固定约束

- `wsb start/stop/list/ip/share/exec/connect` 是插件的底层执行能力，不是面向模型的产品 API。
- 保持 `windows_sandbox` 作为常驻生命周期入口；guest 内的 CUA 与文件/命令能力在就绪后使用。
- 不默认加入任意 `wsb share`、SYSTEM 命令执行、原始 `wsb` 参数或显式沙盒 ID 工具。
- 每个新工具或字段都说明：解决的场景、替代方案、失败语义、权限和测试；没有真实场景不新增表面。
- 每个步骤按固定门禁推进：**主 Agent 设计 + UML → 新 Agent 设计评审 → 新 Agent 开发 → 新 Agent 代码检视 → 主 Agent 验证并确认**。
- 文档、示例与测试输出不写本机用户名、沙盒 UUID、IP、token、会话 ID 或真实私有路径；示例只使用占位符，验证记录只保留脱敏结论。
- 代码注释保持简短并描述当前事实或不变式，不记录修改过程、旧实现、评审对话或临时推理。

软件 DFX 质量门禁的 [计划](dfx-gate.md)、[设计模板](../../design/template.md) 与 [DFX-01 当前实现审计](../07-dfx-audit-full.md) 单独记录；该门禁从 DFX-01 起适用于后续步骤，不改写 Step 01/02 的历史设计、验收与未验证声明。

## 步骤

| 步骤 | 目标 | 状态 |
|---|---|---|
| 01 | 工作区与 guest 内 Node 能力的可发现性：让 `windows_sandbox start/status` 直接说明当前 run 的 host/guest workspace | 已完成（主 Agent 验收通过） |
| 02 | 启动前可发现性：在常驻 `windows_sandbox` 描述与插件详情中说明隔离桌面、共享工作区和 guest 内 Node 文件/CLI 能力；用真实混合任务验收并决定是否需要命令入口 | 已完成（主 Agent 验收通过） |
| 03 | 若步骤 02 证明需要：设计并实现受控的 guest 命令能力（默认用户上下文、输出有界、超时可取消、无任意 host 路径） | 未触发：无证据需要 |
| 04 | 只读输入 staging 与结果交付：在真实文件流场景需要时补齐，仍不开放任意 host 目录 | 未触发：现有 shared workspace 已完成当前文件流 |
| 05 | 诊断与 SYSTEM：只有出现具体、可验证的需求才单独设计门控能力 | 未触发：无具体需求 |

每个步骤的设计稿和 UML 放在 `docs/design/`。步骤只有在主 Agent 复核设计评审、代码检视、测试和真实场景后才标记为完成。

## 当前验收结果

- Step 01：24 个自动化测试通过；真实沙盒中 `start`/`status` 摘要显示当前 run 的 host 与 guest workspace，MCP connected 时显示 Node 使用提示，`stop` 后不再显示路径。host 写入的输入文件已由 guest 的 `cua_run_code` 通过 `node:fs` 读取并用 `node:child_process` 执行命令，guest 写入的结果文件由 host 读回。实现未新增工具、action、权限或 UI。
- Step 02：24 个自动化测试通过；严格的完整工具描述与 action schema 断言通过，描述 620 字符。无本设计/前序说明提示的新会话只收到用户混合任务，自行选择 `windows_sandbox start/status/stop`，从就绪摘要取得 workspace，用 `cua_run_code` 的 Node `fs`/`child_process` 处理文件并用 CUA 在可见窗口确认内容，最终由 host 读取结果文件。未出现需要已否定命令入口的证据，Step 03–05 不进入开发。
