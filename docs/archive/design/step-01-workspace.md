# Step 01 设计：工作区与 guest 内 Node 能力的可发现性

状态：已完成（主 Agent 验收通过）

## 问题

真实沙盒已把 `<runRoot>\out` 映射为 guest 的 `C:\cua-worker-out`，其中 `workspace` 是 `cua_run_code` 的当前目录，host Agent 也能通过同一主机目录放入输入并读取输出。当前 `windows_sandbox start/status` 的模型摘要只报告状态、稳定 UUID、CUA 工具连接和停止提示，Agent 看不出：

- 当前 run 的 host workspace 绝对路径是什么；
- guest 内对应路径和 `cua_run_code` 的工作目录在哪里；
- 文件和 CLI 工作可以在这个 guest Node 环境中完成，不必只用鼠标键盘。

因此，文件、安装包验证、CLI 检查等场景仍然需要 Agent 猜路径或另建工具。`wsb exec` 不返回 stdout，直接按 CLI 封装不能解决这个信息缺口。

## 本步目标

1. `windows_sandbox` 的 `start` 和 `status` 在可用状态下，在现有摘要中附带当前 run 的 host 绝对路径与 guest workspace 路径。
2. 仅当 MCP 已连接时，给出简短任务提示：guest 工作区是 `cua_run_code` 的 cwd，文件/CLI 工作可使用其中的 Node `fs`/`child_process`。MCP 连接中或失败时仍可显示路径，但不声称工具当前可用。
3. 快照提供结构化的 `workspace` 字段；不新增工具、不改工具枚举、不改页面。
4. 更新文档与测试；guest 输出目录由控制器的显式启动参数传给 worker，避免摘要路径与实际工作目录漂移。

## 非目标

- 不封装原始 `wsb exec`、`wsb share`、`wsb list`、`wsb ip` 或 `wsb connect`。
- 不新增 `windows_sandbox_run`、文件 staging 工具或 SYSTEM 上下文。
- 不改变沙盒配置、共享目录集合、身份、锁、MCP 注册或 UI 布局。
- 不保证 workspace 跨 restart 保留；它是 per-run 路径。

## 数据设计

`SandboxController.inspect()` 保持现有生命周期字段不变，并按以下规则增加字段：

```json
{
  "workspace": {
    "hostPath": "<DSH_HOME>\\cua-sandbox\\runs\\<runId>\\out\\workspace",
    "guestPath": "C:\\cua-worker-out\\workspace"
  }
}
```

仅当以下条件全部成立时返回对象，否则 `workspace` 为 `null`：

- 最终 `status === 'ready'`，且 `listed === true`（`wsb list` 已确认该稳定 UUID 的沙盒在运行）；
- `operation === null`（stop/restart/clean/start/recover 进行中不发布可能失效的路径）；
- `owner.ownedByThisProcess === true`（非本进程所有、foreign 状态不发布）；
- 存在 state，`runId` 是非空单段名称，`runRoot` 是绝对路径且规范化后等于 `path.join(this.runsRoot, runId)`（Windows 下不区分大小写）。相对路径、`..`、根外路径或 `runRoot`/`runId` 不一致都视为无效。
- 不读取 `state.runRoot` 之外的路径，不从工具参数或模型文本拼接 host 路径。

host 路径由受管 `runRoot` 派生为 `join(runRoot, 'out', 'workspace')`；guest 路径来自 `sandbox.js` 的常量 `C:\cua-worker-out\workspace`。控制器用同一 guest 输出根常量生成 share 映射，并在启动 worker 时显式传 `-OutDir <guestOutDir>`；worker 在该目录下创建 `workspace`，`cua_run_code` 的 cwd 即此目录。

`workspace` 是路径事实，不执行目录创建或 stat。合法的已认领状态在 recover 完成后满足同一条件并重新出现；不满足条件的旧格式 state 只让 `workspace` 为 `null`，不改写或清除 state。

## 模型摘要

新增字段只由 `modelSummary(snapshot)` 读取，摘要不自行拼路径。输出顺序：

```text
Windows Sandbox: ready
Sandbox ID: <sandboxId>
CUA tools: connected (3). Call ... first, then ...
Workspace host: <hostPath>
Workspace guest: <guestPath>
For guest files or CLI commands, use cua_run_code with Node fs and child_process; the guest workspace is its cwd.
Call windows_sandbox action=stop when the sandbox is no longer needed.
```

- `Workspace host:` 和 `Workspace guest:` 两行在 `workspace` 非空时出现，即使 MCP 处于 connecting/reconnecting/failed。
- 带 `Node fs and child_process` 的使用提示只在 `mcp.state === 'connected'` 且 `workspace` 非空时出现。
- started/failed/stopped、operation 非空、非 owner、未确认 listed 时都不输出任何旧 workspace 路径。

## 时序图（UML Sequence）

```mermaid
sequenceDiagram
    actor Agent as Agent (host)
    participant Tool as windows_sandbox
    participant Ctrl as SandboxController
    participant State as current.json
    participant Wsb as wsb list
    participant Out as Host workspace
    participant Guest as guest cua_run_code (Node)

    Agent->>Tool: start / status
    Tool->>Ctrl: inspect()
    Ctrl->>State: readState()
    State-->>Ctrl: state {status, runRoot, runId, ownerInstanceId}
    Ctrl->>Wsb: listRunning()
    Wsb-->>Ctrl: running IDs
    Ctrl->>Ctrl: resolve final status, listed, owner, operation
    alt ready + listed + operation null + owned + runRoot validated
        Ctrl->>Ctrl: workspace = {hostPath, guestPath}
    else otherwise
        Ctrl->>Ctrl: workspace = null
    end
    Ctrl-->>Tool: snapshot {status, workspace, mcp, ...}
    Tool-->>Agent: status + CUA state + workspace lines
    opt workspace non-null and MCP connected
        Agent->>Out: write input file on host
        Agent->>Guest: cua_run_code: node:fs / node:child_process
        Guest->>Out: same workspace via shared out directory
        Guest-->>Agent: inspect command output / file result
        Agent->>Out: read output on host
    end
    Note over Tool,Agent: operation active / foreign / stopped => workspace null
```

## 类型关系（UML Class，概念类型）

图中的类型是快照中的普通数据对象和模块函数，不是新增 JavaScript 类。

```mermaid
classDiagram
    class WorkspaceView {
      <<data>>
      +string hostPath
      +string guestPath
    }
    class SandboxSnapshot {
      <<data>>
      +string status
      +string sandboxId
      +any operation
      +any owner
      +WorkspaceView? workspace
      +any paths
      +any mcp
    }
    class SandboxController {
      +inspect() Promise
    }
    class modelSummary {
      <<function>>
      +modelSummary(snapshot) string
    }
    SandboxController ..> SandboxSnapshot : builds
    SandboxSnapshot "1" --> "0..1" WorkspaceView : workspace
    modelSummary ..> SandboxSnapshot : reads
```

## 实现边界

- [plugin/sandbox.js](../../../plugin/sandbox.js)：定义 guest 输出根/workspace 常量，在 share 映射与 worker 启动参数中使用；在 `inspect()` 校验并构建 `workspace` 字段。
- [plugin/index.js](../../../plugin/index.js)：`modelSummary()` 只读取 `snapshot.workspace` 与 `snapshot.mcp`；没有新工具、action 或自动启动行为。
- [tests/sandbox.test.js](../../../tests/sandbox.test.js)：覆盖 valid ready、stopped/failed、有 operation、foreign、unlisted、缺失/相对/根外 runRoot、runRoot/runId 不匹配、recover 认领前后。
- [tests/host-lifecycle.test.js](../../../tests/host-lifecycle.test.js)：通过 `windows_sandbox` 摘要确认 ready+connected 含路径和提示，ready+connecting/failed 含路径但不含使用提示，stopped 不含旧路径。若实现将纯摘要函数导出，可直接单测该函数，但仍需保留一条工具级验证。
- [README.md](../../../README.md) 与 [docs/03-architecture.md](../../03-architecture.md)：记录 workspace 数据流、用法、既有 out 权限与安全提示；更新测试计数，并把语法检查写成逐文件 `node --check`。

## 验收标准

1. 真实 `windows_sandbox start` 返回当前 run 的 host 和 guest workspace，`status` 同样可见；路径匹配实际 state。
2. 真实场景：host 把一个小文本输入写入该 host workspace；guest 的 `cua_run_code` 通过 Node `fs` 读到相同内容，用 Node `child_process` 执行只读命令，写结果文件；host 读到结果，随后 `stop`。
3. `operation !== null`（stop/restart/clean/start/recover 运行中）、未 confirmed listed、`wsbAvailable=false`、非 owner 状态都不返回 workspace；健康 ready 上 `start` 复用同一 run 与路径；`stop/failed` 后重新启动得到新 run 时显示新路径。
4. 不新增工具注册、action 枚举或权限范围；现有页面和生命周期测试不回退。
5. `npm test --prefix plugin` 通过，`node --check plugin\index.js`、`node --check plugin\sandbox.js`、`node --check plugin\client.js` 分别通过；文档与代码的路径、测试计数一致。

## 风险与取舍

- **安全与数据流**：既有 `wsb share` 的整个 `out` 目录仍可由 guest 写入，其中包含 `dsh-home` 与日志；本步只是引导使用 `out\workspace`，不表示权限被缩小到该子目录，也不改变任何共享范围。文档提醒只把明确需要交给 guest 的文件放入共享目录，不提供任意 host path。
- **路径过期**：workspace 来自 per-run 快照，不写入工具说明或设置页；operation 期间和状态不满足条件时不发布。
- **路径可信边界**：持久 state 是磁盘输入，展示为可写 host 路径前必须校验 runId 单段、绝对路径以及 runRoot 属于当前 runsRoot。
- **提示长度**：只在 workspace 有效时增加两行路径；使用提示仅随已连接状态出现，不进入其他状态摘要。
- **未来扩展**：本步用现有 guest Node API 验证，不为未观察到的需要新增 `wsb exec` 工具。若步骤 02 的真实轨迹暴露摩擦，再在步骤 03 设计高层工具。

## 设计评审记录

- 评审 Agent：`step01-design-reviewer`
- 当前状态：APPROVE，无剩余阻断项
