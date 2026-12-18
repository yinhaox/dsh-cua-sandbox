# Step 02 设计：启动前的混合能力可发现性

状态：已完成（主 Agent 验收通过）

## 问题

Step 01 在 `start`/`status` 的就绪摘要中给出 workspace 路径和 guest Node 使用提示；Agent 只有启动沙盒后才能看到这些信息。始终对模型可见的 `windows_sandbox` 工具描述仍只把沙盒描述为 Computer Use 的桌面，插件详情也没有说明同一个沙盒还提供 per-run 共享工作区，以及 ready 且 CUA 连接后可用 `cua_run_code` 的 Node `fs`/`child_process` 完成文件和 CLI 工作。Agent 在选择能力前看不到这条路径，可能不会为涉及安装包验证、文件处理或 CLI 检查的任务选择沙盒。

## 本步目标

1. 用最终的常驻 `windows_sandbox` 描述，让 Agent 在启动前知道沙盒同时提供隔离 Windows 桌面与 per-run 共享工作区，并知道 guest 文件/CLI 工作走 `cua_run_code` 的 Node APIs。
2. 在 [plugin/docs/DETAIL.md](../../../plugin/docs/DETAIL.md) 的当前使用说明和隔离说明中补上同一能力、路径的取得条件、以及整个 run out 目录权限的边界。
3. 保持工具 schema、action 枚举、工具数量与实现行为不变。
4. 用新会话的真实混合任务验证启动前可发现性，并给出是否进入条件式 Step 03 的证据型结论。

## 非目标

- 不新增 `windows_sandbox_run`、`exec`、`share` 或其他工具/action。
- 不修改 workspace 路径计算、MCP 生命周期、页面布局/交互/状态条或权限模型；只改批准过的用户可见文案。
- 不在工具描述中写本机路径、真实 UUID 或固定 run 路径；路径仍由运行期摘要返回。
- 不记录任何修改历史；描述只陈述当前能力与使用条件。

## 最终模型文案

`windows_sandbox` 的 `description` 使用以下完整文本（620 字符，较当前 439 字符增加 41%，硬上限 620）：

```text
Use a Windows Sandbox with an isolated Windows desktop and a per-run shared workspace. When a task needs it, start the sandbox yourself with action "start" — do not ask the user. start is idempotent and waits for the sandbox CUA tools to connect. Once connected, call mcp__cua_sandbox__cua_get_api_reference, then use mcp__cua_sandbox__cua_run_code for desktop actions and for guest files or CLI work via its Node fs and child_process APIs. start/status show the current host and guest workspace paths only while this process owns a ready, running sandbox. status, stop, restart, clean, and reconnect manage the sandbox.
```

工具描述只说明条件；具体 host/guest 路径和 Node 使用提示由 Step 01 的运行期摘要提供。未运行、非本进程所有、尚未 confirmed running 或 MCP 未 connected 时，描述不承诺路径或 `cua_run_code` 当前可调用；运行期摘要按 Step 01 的 connected/connecting/failed 条件分别显示。

## 插件详情文案

在 [plugin/docs/DETAIL.md](../../../plugin/docs/DETAIL.md) 的 “Use it” 增补以下条目：

```text
- After `start`, while this process owns a ready, running sandbox, `status` reports the current run's host and guest workspace paths. Put input files in the shared workspace on the host, use `cua_run_code`'s Node `fs`/`child_process` APIs to read them and run CLI work in the guest, then read result files from the host workspace. Workspace paths can be visible while the CUA tools are still connecting or failed; `cua_run_code` is callable only after those tools are connected.
```

在 “Identity and isolation” 增补以下条目：

```text
- The guest can write to the entire run output directory, including its DSH home and logs; the workspace is the agreed handoff directory, not a smaller permission boundary. Put only files intended for guest access in shared directories.
```

## 时序图（UML Sequence）

```mermaid
sequenceDiagram
    actor User
    participant Agent
    participant Tool as windows_sandbox
    participant Guest as guest cua_run_code
    participant UI as guest desktop (CUA)

    User->>Agent: 在沙盒里处理文件、运行命令并检查界面
    Agent->>Tool: 读取常驻工具描述
    Note over Agent,Tool: 描述同时说明隔离桌面、共享工作区与 Node 文件/CLI 能力
    Agent->>Tool: start
    Tool-->>Agent: ready + workspace host/guest 路径 + CUA 就绪提示
    Agent->>Guest: node:fs / node:child_process 处理文件与 CLI
    Agent->>UI: cua_* 检查界面
    Agent->>Tool: stop
    Tool-->>Agent: stopped
```

## 实现边界

- [plugin/index.js](../../../plugin/index.js)：仅将 `windows_sandbox` 注册的 `description` 替换为上面的完整文本；不改变 `parameters`、`output`、`execute` 或注册生命周期。
- [plugin/docs/DETAIL.md](../../../plugin/docs/DETAIL.md)：追加上述两条文案到对应小节。
- [tests/host-lifecycle.test.js](../../../tests/host-lifecycle.test.js)：扩展现有 Host 测试，对注册工具的完整 `description` 做严格相等断言，并断言 `parameters` 仍为同一个 action schema；不新增测试条目，测试总数保持 24。
- [docs/03-architecture.md](../../03-architecture.md)：在 `windows_sandbox` 当前行为段记录启动前描述同时覆盖桌面、共享工作区和 Node 文件/CLI。
- [README.md](../../../README.md) 与测试计数无需修改；若实现新增/删除测试条目则同步该计数并说明。

## 验收标准

1. 未运行沙盒前读取 `windows_sandbox` 描述，即可看到隔离 Windows 桌面、per-run 共享工作区、`cua_run_code` 的 Node `fs`/`child_process` 文件/CLI 用途，仍要求 Agent 自行 `start`、先读 API reference。
2. 描述精确等于设计文本且长度不超过 620；工具 schema（action 枚举、required、additionalProperties）与注册生命周期不变；新增严格文本断言通过。
3. 可执行的可发现性验证：创建一个**全新的、只收到用户任务的会话**，不向它提供本设计、Step 01 说明或使用提示。用户任务描述混合目标，例如：在 Windows 沙盒里读取一份输入文件、运行一条命令记录输出、用界面确认结果，并把结果文件交回。记录该会话是否：
   - 未询问用户如何启动就主动选择 `windows_sandbox` 并调用 `start`；
   - 从 `start`/`status` 摘要取得 workspace 路径，且不要求不存在的命令工具；
   - 用现有 `cua_run_code` 的 Node `fs`/`child_process` 与 CUA 完成任务并取回文件。
4. 真实验收同时复验路径条件：stopped 时不显示 workspace；本进程拥有且 ready/running、无 operation 时显示；MCP connecting 只显示路径不显示 Node 使用提示；connected 后可调用 `cua_run_code`；非 owner 状态不显示路径。
5. 脱敏与文案：描述、详情和新测试不写本机用户名、真实 UUID、IP、token、会话 ID 或私有绝对路径；注释简短，只写当前事实。
6. Step 03 判定规则：如果新会话能按当前描述自行发现并完成混合任务，则记录“当前无证据需要 Step 03，不进入”，不实现命令工具；如果失败源于描述/选择，则返回 Step 02 修改文案；只有已正确发现并启动后，因现有 Node/CLI 接口反复失败或无法完成，才以该会话的脱敏轨迹进入 Step 03 设计评审。

## 风险与取舍

- **描述长度**：占用模型可见上下文 620 字符；该文本以完整固定字符串评审并测试，不能随实现自由扩写。
- **权限表述**：DETAIL 明说整个 run out 目录对 guest 可写；workspace 只是约定的交接目录，不是隔离被缩小的边界，只放确实要交给 guest 的文件。
- **条件准确性**：路径只在 ready/running/owned/no-operation 时出现；`cua_run_code` 只在 connected 后可用；描述与运行期摘要不能将这两组条件混写为“ready 即全部可用”。
- **评估偏差**：新会话评估必须无内部提示词，且由主 Agent 读取并记录最终轨迹；若工具面不支持真正独立会话，必须明确标注评估未完成，不能把按描述人工复测当作“启动前可发现性”通过。

## 设计评审记录

- 评审 Agent：`step02-design-reviewer`
- 当前状态：APPROVE，无剩余阻断项

## 验收结果

- 独立代码检视：PASS。完整描述（620 字符）与 action schema 严格断言通过，24 个测试通过。
- 新会话无提示验收：一个新会话只收到用户混合任务，自行调用 `windows_sandbox start/status/stop`，通过摘要取得 workspace，并用 `cua_run_code` 的 Node `fs`/`child_process` 处理输入、用 CUA 在可见窗口确认内容，最后由 host 读回结果。未见对不存在的命令工具的需求；Step 03 不进入。
